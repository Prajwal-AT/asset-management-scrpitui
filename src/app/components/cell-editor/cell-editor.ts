import { Component, computed, inject, input, signal } from '@angular/core';
import { TABLE_DEF_MAP } from '../../schema/table-defs';
import { ColumnDef, LookupItem, Row, TableDef } from '../../schema/types';
import { validateCell } from '../../services/script-generator';
import { LookupService } from '../../services/lookup.service';
import { WizardStateService } from '../../services/wizard-state.service';

export const EXISTING_ID = '__existing';

export function datalistId(def: TableDef, col: ColumnDef): string {
  return `dl-${def.key}-${col.name}`;
}

export function autofillValues(col: ColumnDef, item: LookupItem | undefined): Record<string, string> {
  const values: Record<string, string> = {};
  if (!item || !col.autofill) return values;
  for (const [column, field] of Object.entries(col.autofill)) {
    const value = item[field];
    values[column] = value === null || value === undefined ? '' : String(value);
  }
  return values;
}

type EditorKind = 'ref' | 'select' | 'lookup-select' | 'textarea' | 'input';

/** Masters up to this size render as a dropdown; larger ones use a type-ahead datalist. */
const LOOKUP_SELECT_LIMIT = 40;

@Component({
  selector: 'app-cell-editor',
  templateUrl: './cell-editor.html',
  styleUrl: './cell-editor.css',
})
export class CellEditor {
  readonly def = input.required<TableDef>();
  readonly col = input.required<ColumnDef>();
  readonly row = input.required<Row>();
  readonly compact = input(false);

  private readonly state = inject(WizardStateService);
  private readonly lookups = inject(LookupService);

  private readonly existingToggled = signal(false);

  readonly value = computed(() => this.row().values[this.col().name] ?? '');
  readonly error = computed(() => validateCell(this.col(), this.row(), this.state.data()));

  /** Lookup items for this row; `scoped` is true when another column narrowed the list (e.g. the chosen endpoint). */
  private readonly scopedItems = computed(() => {
    const col = this.col();
    const all = col.lookup ? this.lookups.items(col.lookup) : [];
    const scope = col.lookupScope?.(this.row(), this.state.data());
    return scope ? { items: all.filter(scope), scoped: true } : { items: all, scoped: false };
  });

  readonly kind = computed<EditorKind>(() => {
    const col = this.col();
    if (col.ref) return 'ref';
    if (col.options) return 'select';
    const { items, scoped } = this.scopedItems();
    if (col.lookup && (scoped || items.length <= LOOKUP_SELECT_LIMIT)) return 'lookup-select';
    if (col.type === 'json' || (col.type === 'text' && !col.suggestions)) return 'textarea';
    return 'input';
  });

  readonly listId = computed(() => {
    const col = this.col();
    return col.lookup || col.suggestions ? datalistId(this.def(), col) : null;
  });

  readonly refOptions = computed(() => {
    const target = this.col().ref;
    if (!target) return [];
    const data = this.state.data();
    const targetDef = TABLE_DEF_MAP[target];
    return data.tables[target].map((row, index) => ({
      value: `@${row.id}`,
      label: targetDef.rowLabel?.(row, index, data) ?? `${targetDef.title} #${index + 1}`,
    }));
  });

  readonly refSelectValue = computed(() => {
    const value = this.value();
    if (value.startsWith('@')) return value;
    return value || this.existingToggled() ? EXISTING_ID : '';
  });

  readonly refTargetTitle = computed(() => {
    const target = this.col().ref;
    return target ? TABLE_DEF_MAP[target].title : '';
  });

  readonly lookupOptions = computed(() => {
    const col = this.col();
    if (!col.lookup) return [];
    const field = col.lookupValueField ?? 'id';
    const { items, scoped } = this.scopedItems();
    const options = items.map((item) => {
      const value = String(item[field] ?? '');
      const detail = item['masterfieldlabel'];
      return { value, label: col.lookupValueField ? (detail ? `${value} - ${detail}` : value) : `${item.id} - ${item.label}` };
    });
    const value = this.value().trim();
    if (value && !options.some((o) => o.value === value)) options.unshift({ value, label: `${value} (${scoped ? 'not in this endpoint\'s master' : 'not in master'})` });
    return options;
  });

  readonly lookupHint = computed(() => {
    if (this.kind() === 'lookup-select') return '';
    const col = this.col();
    if (!col.lookup) return '';
    const item = this.lookups.find(col.lookup, this.value(), col.lookupValueField ?? 'id');
    if (!item) return '';
    return col.lookupValueField ? String(item['masterfieldlabel'] ?? item.label) : item.label;
  });

  readonly textareaRows = computed(() => {
    if (this.compact()) return 1;
    return Math.min(14, Math.max(3, this.value().split('\n').length + 1));
  });

  readonly EXISTING_ID = EXISTING_ID;

  onRefSelect(selected: string): void {
    if (selected === EXISTING_ID) {
      this.existingToggled.set(true);
      if (this.value().startsWith('@')) this.set('');
      return;
    }
    this.existingToggled.set(false);
    this.set(selected);
  }

  set(value: string): void {
    const col = this.col();
    const extra = col.lookup ? autofillValues(col, this.lookups.find(col.lookup, value.trim(), col.lookupValueField ?? 'id')) : {};
    this.state.updateRow(this.def().key, this.row().id, { [col.name]: value, ...extra });
  }

  applyPreset(value: string): void {
    this.set(value);
  }

  formatJson(): void {
    try {
      this.set(JSON.stringify(JSON.parse(this.value()), null, 2));
    } catch {
      // Invalid JSON is already reported by validation.
    }
  }
}
