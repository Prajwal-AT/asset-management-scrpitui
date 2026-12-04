import { Injectable, effect, signal } from '@angular/core';
import { TABLE_DEFS, TABLE_DEF_MAP, newRowValues } from '../schema/table-defs';
import { ContextKey, CustomerContext, Row, TableKey, WizardData } from '../schema/types';

const STORAGE_KEY = 'integration-script-generator.draft.v1';

let idCounter = 0;
export function newRowId(): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyData(): WizardData {
  const tables = {} as Record<TableKey, Row[]>;
  for (const def of TABLE_DEFS) {
    tables[def.key] = def.single || def.key === 'companies' ? [{ id: newRowId(), values: newRowValues(def) }] : [];
  }
  return {
    context: { customerid: '', tenantid: '', customername: '', userid: '1' },
    tables,
  };
}

/** Fills in anything missing from an older or hand-edited draft. */
export function normalizeData(raw: unknown): WizardData {
  const base = emptyData();
  if (!raw || typeof raw !== 'object') return base;
  const input = raw as Partial<WizardData>;
  const context = { ...base.context };
  for (const key of Object.keys(context) as ContextKey[]) {
    const value = input.context?.[key];
    if (value !== undefined && value !== null) context[key] = String(value);
  }
  const tables = { ...base.tables };
  for (const def of TABLE_DEFS) {
    const rows = input.tables?.[def.key];
    if (!Array.isArray(rows)) continue;
    const cleaned: Row[] = rows
      .filter((r): r is Row => !!r && typeof r === 'object')
      .map((r) => ({
        id: typeof r.id === 'string' && r.id ? r.id : newRowId(),
        values: Object.fromEntries(Object.entries(r.values ?? {}).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)])),
      }));
    tables[def.key] = def.single ? (cleaned.length ? cleaned.slice(0, 1) : base.tables[def.key]) : cleaned;
  }
  return { context, tables };
}

@Injectable({ providedIn: 'root' })
export class WizardStateService {
  readonly data = signal<WizardData>(this.loadDraft());
  readonly lastSaved = signal<Date | null>(null);

  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      const snapshot = this.data();
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
          this.lastSaved.set(new Date());
        } catch {
          // Storage can be full or unavailable; the draft simply is not persisted.
        }
      }, 400);
    });
  }

  setContext(key: keyof CustomerContext, value: string): void {
    this.data.update((d) => ({ ...d, context: { ...d.context, [key]: value } }));
  }

  addRows(table: TableKey, valuesList: Record<string, string>[]): void {
    const def = TABLE_DEF_MAP[table];
    if (def.single) return;
    const rows = valuesList.map((values) => ({ id: newRowId(), values: { ...newRowValues(def), ...values } }));
    this.setRows(table, [...this.data().tables[table], ...rows]);
  }

  addRow(table: TableKey, values: Record<string, string> = {}): void {
    this.addRows(table, [values]);
  }

  duplicateRow(table: TableKey, rowId: string): void {
    const rows = this.data().tables[table];
    const index = rows.findIndex((r) => r.id === rowId);
    if (index < 0 || TABLE_DEF_MAP[table].single) return;
    const copy: Row = { id: newRowId(), values: { ...rows[index].values } };
    this.setRows(table, [...rows.slice(0, index + 1), copy, ...rows.slice(index + 1)]);
  }

  removeRow(table: TableKey, rowId: string): void {
    if (TABLE_DEF_MAP[table].single) return;
    this.setRows(table, this.data().tables[table].filter((r) => r.id !== rowId));
  }

  moveRow(table: TableKey, rowId: string, delta: number): void {
    const rows = [...this.data().tables[table]];
    const index = rows.findIndex((r) => r.id === rowId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= rows.length) return;
    [rows[index], rows[target]] = [rows[target], rows[index]];
    this.setRows(table, rows);
  }

  clearTable(table: TableKey): void {
    const def = TABLE_DEF_MAP[table];
    this.setRows(table, def.single ? [{ id: newRowId(), values: newRowValues(def) }] : []);
  }

  updateCell(table: TableKey, rowId: string, column: string, value: string): void {
    this.updateRow(table, rowId, { [column]: value });
  }

  updateRow(table: TableKey, rowId: string, values: Record<string, string>): void {
    this.setRows(
      table,
      this.data().tables[table].map((r) => (r.id === rowId ? { ...r, values: { ...r.values, ...values } } : r)),
    );
  }

  reset(): void {
    this.data.set(emptyData());
  }

  exportDraft(): string {
    return JSON.stringify(this.data(), null, 2);
  }

  importDraft(json: string): void {
    this.data.set(normalizeData(JSON.parse(json)));
  }

  private setRows(table: TableKey, rows: Row[]): void {
    this.data.update((d) => ({ ...d, tables: { ...d.tables, [table]: rows } }));
  }

  private loadDraft(): WizardData {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? normalizeData(JSON.parse(stored)) : emptyData();
    } catch {
      return emptyData();
    }
  }
}
