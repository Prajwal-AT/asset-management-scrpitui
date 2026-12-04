import { Component, computed, inject, signal } from '@angular/core';
import { TABLE_DEFS, TABLE_DEF_MAP, isStepVisible } from '../../schema/table-defs';
import { CustomerContext, TableDef, TableKey } from '../../schema/types';
import { Issue, validateContextValue } from '../../services/script-generator';
import { CustomerCheckResult, LookupService, errorMessage } from '../../services/lookup.service';
import { ScriptGeneratorService } from '../../services/script-generator.service';
import { WizardStateService } from '../../services/wizard-state.service';
import { ScriptPreview } from '../script-preview/script-preview';
import { TableForm } from '../table-form/table-form';

type StepKey = 'context' | TableKey | 'review';

interface Step {
  key: StepKey;
  title: string;
  def?: TableDef;
  visible: boolean;
  optional: boolean;
  rows: number;
  issues: number;
}

interface ContextField {
  key: keyof CustomerContext;
  label: string;
  help: string;
}

const STEP_STORAGE_KEY = 'integration-script-generator.step';

@Component({
  selector: 'app-wizard',
  imports: [TableForm, ScriptPreview],
  templateUrl: './wizard.html',
  styleUrl: './wizard.css',
})
export class Wizard {
  protected readonly state = inject(WizardStateService);
  protected readonly lookups = inject(LookupService);
  protected readonly generator = inject(ScriptGeneratorService);

  readonly contextFields: ContextField[] = [
    { key: 'customerid', label: 'Customer ID', help: 'customerid used in every table' },
    { key: 'tenantid', label: 'Tenant ID', help: 'tenantid, e.g. prdsuzlonb (max 20)' },
    { key: 'customername', label: 'Customer name', help: 'customername (max 225)' },
    { key: 'userid', label: 'Created / updated by', help: 'User id written to createdby and updatedby' },
  ];

  readonly current = signal<StepKey>(this.loadStep());
  readonly showPreview = signal(true);
  readonly checkResult = signal<CustomerCheckResult | null>(null);
  readonly checkError = signal('');
  readonly checking = signal(false);

  readonly steps = computed<Step[]>(() => {
    const data = this.state.data();
    const result = this.generator.result();
    return [
      { key: 'context', title: 'Customer', visible: true, optional: false, rows: 0, issues: this.generator.issuesFor('context').length },
      ...TABLE_DEFS.map((def) => ({
        key: def.key,
        title: def.title,
        def,
        visible: isStepVisible(def, data),
        optional: !!def.optional,
        rows: data.tables[def.key].length,
        issues: this.generator.issuesFor(def.key).length,
      })),
      { key: 'review', title: 'Review & Export', visible: true, optional: false, rows: 0, issues: result.issues.length },
    ];
  });

  readonly visibleSteps = computed(() => this.steps().filter((s) => s.visible));
  readonly currentStep = computed(() => this.steps().find((s) => s.key === this.current()) ?? this.steps()[0]);
  readonly currentIndex = computed(() => this.visibleSteps().findIndex((s) => s.key === this.current()));
  readonly currentDefs = computed(() => {
    const def = this.currentStep().def;
    return def && this.currentStep().visible ? [def] : [];
  });

  readonly groupedIssues = computed(() => {
    const groups: { key: StepKey; title: string; issues: Issue[] }[] = [];
    const context = this.generator.issuesFor('context');
    if (context.length) groups.push({ key: 'context', title: 'Customer', issues: context });
    for (const def of TABLE_DEFS) {
      const issues = this.generator.issuesFor(def.key);
      if (issues.length) groups.push({ key: def.key, title: def.title, issues });
    }
    return groups;
  });

  readonly rowSummary = computed(() =>
    TABLE_DEFS.filter((d) => this.generator.result().rowCounts[d.key]).map((d) => ({
      title: d.title,
      table: d.table,
      count: this.generator.result().rowCounts[d.key]!,
    })),
  );

  readonly progress = computed(() => {
    const steps = this.visibleSteps();
    return steps.length > 1 ? Math.round((Math.max(0, this.currentIndex()) / (steps.length - 1)) * 100) : 0;
  });

  readonly totals = computed(() => {
    const result = this.generator.result();
    const counts = Object.values(result.rowCounts);
    return { tables: counts.length, rows: counts.reduce((a, b) => a + (b ?? 0), 0), issues: result.issues.length };
  });

  stepStatus(step: Step): 'error' | 'done' | 'todo' {
    if (step.key === 'review') return step.issues ? 'todo' : 'done';
    if (step.issues) return 'error';
    if (step.key === 'context' || step.rows) return 'done';
    return 'todo';
  }

  go(key: StepKey): void {
    this.current.set(key);
    try {
      localStorage.setItem(STEP_STORAGE_KEY, key);
    } catch {
      // Ignore storage errors; the step just is not remembered.
    }
  }

  next(): void {
    const steps = this.visibleSteps();
    const index = this.currentIndex();
    if (index < steps.length - 1) this.go(steps[index + 1].key);
  }

  back(): void {
    const index = this.currentIndex();
    if (index > 0) this.go(this.visibleSteps()[index - 1].key);
  }

  contextError(key: keyof CustomerContext): string | null {
    return validateContextValue(key, this.state.data().context[key]);
  }

  async checkExisting(): Promise<void> {
    const { customerid, tenantid } = this.state.data().context;
    this.checking.set(true);
    this.checkError.set('');
    this.checkResult.set(null);
    try {
      this.checkResult.set(await this.lookups.checkCustomer(customerid.trim(), tenantid.trim()));
    } catch (err) {
      this.checkError.set(errorMessage(err));
    } finally {
      this.checking.set(false);
    }
  }

  issueLocation(issue: Issue): string {
    if (issue.rowIndex === undefined) return '';
    return `Row ${issue.rowIndex + 1}${issue.column ? ` / ${issue.column}` : ''}: `;
  }

  stepTitle(key: StepKey): string {
    if (key === 'context') return 'Customer';
    if (key === 'review') return 'Review & Export';
    return TABLE_DEF_MAP[key].title;
  }

  exportDraft(): void {
    const blob = new Blob([this.state.exportDraft()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `draft_${this.state.data().context.tenantid.trim() || 'customer'}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async importDraft(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;
    try {
      this.state.importDraft(await file.text());
      this.go('context');
    } catch (err) {
      alert(`Could not load draft: ${errorMessage(err)}`);
    }
  }

  reset(): void {
    if (confirm('Start over? All entered data will be cleared.')) {
      this.state.reset();
      this.checkResult.set(null);
      this.go('context');
    }
  }

  private loadStep(): StepKey {
    try {
      const stored = localStorage.getItem(STEP_STORAGE_KEY);
      const known = stored === 'review' || (!!stored && stored in TABLE_DEF_MAP);
      return known ? (stored as StepKey) : 'context';
    } catch {
      return 'context';
    }
  }
}
