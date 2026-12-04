import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { INTEGRATION_TYPE_OPTIONS, TABLE_DEF_MAP, columnLabel, newRowValues } from '../../schema/table-defs';
import { parseDelimited, resolvePastedRef } from '../../schema/paste';
import { ColumnDef, LookupItem, Row, TableDef } from '../../schema/types';
import { Issue, isAutoRef } from '../../services/script-generator';
import { LookupService } from '../../services/lookup.service';
import { ScriptGeneratorService } from '../../services/script-generator.service';
import { WizardStateService } from '../../services/wizard-state.service';
import { CellEditor, autofillValues, datalistId } from '../cell-editor/cell-editor';

interface Datalist {
  id: string;
  options: { value: string; label: string }[];
}

const PAGE_SIZE = 50;

@Component({
  selector: 'app-table-form',
  imports: [CellEditor],
  templateUrl: './table-form.html',
  styleUrl: './table-form.css',
})
export class TableForm {
  readonly def = input.required<TableDef>();

  private readonly state = inject(WizardStateService);
  protected readonly lookups = inject(LookupService);
  private readonly generator = inject(ScriptGeneratorService);

  readonly rows = computed(() => this.state.data().tables[this.def().key]);

  readonly columns = computed(() => this.def().columns.filter((c) => !c.context && !isAutoRef(c)));

  readonly autoColumns = computed(() =>
    this.def()
      .columns.filter((c) => c.context || isAutoRef(c))
      .map((c) => c.name),
  );

  readonly datalists = computed<Datalist[]>(() =>
    this.columns()
      .filter((c) => c.lookup || c.suggestions)
      .map((col) => ({
        id: datalistId(this.def(), col),
        options: col.lookup
          ? this.lookups.items(col.lookup).map((item) => ({ value: String(item[col.lookupValueField ?? 'id'] ?? ''), label: item.label }))
          : (col.suggestions ?? []).map((s) => ({ value: s, label: '' })),
      })),
  );

  readonly issues = computed(() => this.generator.issuesFor(this.def().key));
  readonly tableIssues = computed(() => this.issues().filter((i) => !i.rowId));
  readonly rowIssueCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const issue of this.issues()) {
      if (issue.rowId) counts.set(issue.rowId, (counts.get(issue.rowId) ?? 0) + 1);
    }
    return counts;
  });
  readonly firstIssues = computed<Issue[]>(() => this.issues().filter((i) => i.rowId).slice(0, 8));

  // Paging (grid layout only)
  readonly page = signal(0);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.rows().length / PAGE_SIZE)));
  readonly visibleRows = computed(() => {
    if (this.def().layout === 'cards') return this.rows();
    const page = Math.min(this.page(), this.pageCount() - 1);
    return this.rows().slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  });
  readonly pageOffset = computed(() => (this.def().layout === 'cards' ? 0 : Math.min(this.page(), this.pageCount() - 1) * PAGE_SIZE));

  // Bulk add from lookup
  readonly bulkOpen = signal(false);
  readonly bulkFilter = signal('');
  readonly bulkSelected = signal<ReadonlySet<string>>(new Set());
  readonly bulkColumn = computed(() => {
    const helper = this.def().bulkLookup;
    return helper ? this.def().columns.find((c) => c.name === helper.column) : undefined;
  });
  /** integrationtypeid of the customer application, used to narrow lookups that carry one. */
  readonly appIntegrationType = computed(() => this.state.data().tables.customerapps[0]?.values['integrationtypeid'] ?? '');
  readonly bulkTypeOnly = signal(true);
  readonly bulkHasType = computed(() => {
    const col = this.bulkColumn();
    return !!col?.lookup && this.lookups.items(col.lookup).some((item) => item['integrationtypeid'] != null);
  });
  readonly bulkItems = computed(() => {
    const col = this.bulkColumn();
    if (!col?.lookup) return [];
    const filter = this.bulkFilter().trim().toLowerCase();
    const type = this.bulkHasType() && this.bulkTypeOnly() ? this.appIntegrationType() : '';
    return this.lookups
      .items(col.lookup)
      .filter((item) => !type || String(item['integrationtypeid'] ?? '') === type)
      .filter((item) => !filter || `${item.id} ${item.label} ${String(item['tcode'] ?? '')}`.toLowerCase().includes(filter));
  });

  integrationTypeLabel(id: unknown): string {
    return INTEGRATION_TYPE_OPTIONS.find((o) => o.value === String(id ?? ''))?.label ?? '';
  }

  // Paste rows
  readonly pasteOpen = signal(false);
  readonly pasteText = signal('');
  readonly pasteExample = computed(() =>
    this.columns()
      .slice(0, 4)
      .map((c) => columnLabel(c))
      .join('  [tab]  '),
  );
  readonly message = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);

  constructor() {
    effect(() => {
      this.def();
      untracked(() => {
        this.page.set(0);
        this.bulkOpen.set(false);
        this.pasteOpen.set(false);
        this.message.set(null);
      });
    });
  }

  label(col: ColumnDef): string {
    return columnLabel(col);
  }

  typeLabel(col: ColumnDef): string {
    return col.length ? `${col.type}(${col.length})` : col.type;
  }

  isRequired(col: ColumnDef): boolean {
    return !!col.notNull && !col.hasDefault;
  }

  rowTitle(row: Row, index: number): string {
    const def = this.def();
    return def.rowLabel?.(row, index, this.state.data()) ?? `Row ${index + 1}`;
  }

  issueColumnLabel(issue: Issue): string {
    return `Row ${(issue.rowIndex ?? 0) + 1}${issue.column ? ` / ${issue.column}` : ''}`;
  }

  addRow(): void {
    this.state.addRow(this.def().key);
    if (this.def().layout === 'grid') this.page.set(this.pageCount() - 1);
  }

  duplicate(row: Row): void {
    this.state.duplicateRow(this.def().key, row.id);
  }

  remove(row: Row): void {
    this.state.removeRow(this.def().key, row.id);
  }

  move(row: Row, delta: number): void {
    this.state.moveRow(this.def().key, row.id, delta);
  }

  clearAll(): void {
    const count = this.rows().length;
    if (!count || confirm(`Remove all ${count} row(s) from ${this.def().title}?`)) {
      this.state.clearTable(this.def().key);
    }
  }

  setPage(page: number): void {
    this.page.set(Math.max(0, Math.min(page, this.pageCount() - 1)));
  }

  toggleBulk(): void {
    this.bulkOpen.update((v) => !v);
    this.pasteOpen.set(false);
    this.bulkSelected.set(new Set());
  }

  toggleBulkItem(item: LookupItem): void {
    const key = this.bulkValue(item);
    this.bulkSelected.update((set) => {
      const next = new Set(set);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  bulkValue(item: LookupItem): string {
    return String(item[this.bulkColumn()?.lookupValueField ?? 'id'] ?? '');
  }

  addBulkSelection(): void {
    const col = this.bulkColumn();
    if (!col) return;
    const selected = this.bulkItems().filter((item) => this.bulkSelected().has(this.bulkValue(item)));
    const template = this.linkTemplate();
    this.state.addRows(
      this.def().key,
      selected.map((item) => ({ ...template, [col.name]: this.bulkValue(item), ...autofillValues(col, item) })),
    );
    this.message.set({ kind: 'ok', text: `Added ${selected.length} row(s).` });
    this.bulkSelected.set(new Set());
    this.bulkOpen.set(false);
  }

  addFromRef(): void {
    const helper = this.def().bulkFromRef;
    if (!helper) return;
    const col = this.def().columns.find((c) => c.name === helper.column);
    if (!col?.ref) return;
    const existing = new Set(this.rows().map((r) => r.values[helper.column]));
    const sources = this.state.data().tables[col.ref].filter((r) => !existing.has(`@${r.id}`));
    const lookup = (name: Parameters<LookupService['find']>[0], id: string) => this.lookups.find(name, id);
    this.state.addRows(
      this.def().key,
      sources.map((source) => ({ [helper.column]: `@${source.id}`, ...helper.fill?.(source, lookup) })),
    );
    this.message.set({
      kind: 'ok',
      text: sources.length
        ? `Added ${sources.length} row(s). Review endpoint codes and URLs below.`
        : `Every ${TABLE_DEF_MAP[col.ref].title} row already has a matching row here.`,
    });
  }

  togglePaste(): void {
    this.pasteOpen.update((v) => !v);
    this.bulkOpen.set(false);
  }

  importPaste(): void {
    if (this.importGrid(parseDelimited(this.pasteText()), 'pasted data', false)) {
      this.pasteText.set('');
      this.pasteOpen.set(false);
    }
  }

  async uploadFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      this.message.set({ kind: 'error', text: 'Excel files are not read directly. In Excel use File > Save As > CSV, then upload the .csv file.' });
      return;
    }
    this.pasteOpen.set(false);
    this.bulkOpen.set(false);
    this.importGrid(parseDelimited(await file.text()), file.name, true);
  }

  /** Downloads a header-only CSV listing the columns that can be uploaded. */
  downloadTemplate(): void {
    const header = this.def()
      .columns.filter((c) => !c.context && !isAutoRef(c))
      .map((c) => c.name)
      .join(',');
    const url = URL.createObjectURL(new Blob([`${header}\r\n`], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${this.def().table.split('.').pop()}_template.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  /** Adds one row per data line. The first line holds column names; `NULL` cells count as blank for file uploads. */
  private importGrid(grid: string[][], source: string, fromFile: boolean): boolean {
    if (grid.length < 2) {
      this.message.set({ kind: 'error', text: `${source}: needs a header row with column names followed by at least one data row.` });
      return false;
    }
    const def = this.def();
    const contextColumns = new Set(def.columns.filter((c) => c.context).map((c) => c.name.toLowerCase()));
    const pastable = new Map(def.columns.filter((c) => !c.context).map((c) => [c.name.toLowerCase(), c]));
    const header = grid[0].map((h) => h.trim().toLowerCase());
    const unknown = header.filter((h) => h && !pastable.has(h) && !contextColumns.has(h));
    if (unknown.length) {
      this.message.set({ kind: 'error', text: `${source}: unknown column(s) ${unknown.join(', ')}. Valid columns: ${[...pastable.keys()].join(', ')}.` });
      return false;
    }
    const data = this.state.data();
    const template = this.linkTemplate();
    const rows = grid.slice(1).map((cells) => {
      const values: Record<string, string> = { ...newRowValues(def), ...template };
      header.forEach((name, i) => {
        const col = pastable.get(name);
        if (!col) return;
        let raw = cells[i] ?? '';
        if (fromFile && raw.trim() === 'NULL') raw = '';
        values[col.name] = col.ref ? resolvePastedRef(col.ref, raw, data) : raw.trim();
      });
      return values;
    });
    this.state.addRows(def.key, rows);
    this.message.set({ kind: 'ok', text: `Added ${rows.length} row(s) from ${source}. Customer id, tenant id and user columns are filled in automatically.` });
    this.setPage(this.pageCount() - 1);
    return true;
  }

  /** Link columns of the last row, reused for bulk-added rows so they land under the same parent. */
  private linkTemplate(): Record<string, string> {
    const last = this.rows().at(-1);
    if (!last) return {};
    const values: Record<string, string> = {};
    for (const col of this.def().columns) {
      if (col.ref && last.values[col.name]) values[col.name] = last.values[col.name];
    }
    return values;
  }
}
