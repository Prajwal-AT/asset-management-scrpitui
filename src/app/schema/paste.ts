import { TABLE_DEF_MAP } from './table-defs';
import { TableKey, WizardData } from './types';

/** Parses tab-, semicolon- or comma-separated text (Excel paste, CSV file), honouring double-quoted fields. */
export function parseDelimited(text: string): string[][] {
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const semicolons = firstLine.split(';').length;
  const commas = firstLine.split(',').length;
  const delimiter = firstLine.includes('\t') ? '\t' : semicolons > commas ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/**
 * Converts a pasted value for a link column into a stored value:
 * `#3` = third row of the target step, an exact row label or refMatch column value = that row,
 * otherwise the value is kept as an existing database id.
 */
export function resolvePastedRef(target: TableKey, raw: string, data: WizardData): string {
  const value = raw.trim();
  if (!value) return '';
  const def = TABLE_DEF_MAP[target];
  const rows = data.tables[target];

  const position = /^#(\d+)$/.exec(value);
  if (position) {
    const row = rows[Number(position[1]) - 1];
    return row ? `@${row.id}` : value;
  }
  const byLabel = rows.find((r, i) => def.rowLabel?.(r, i, data) === value);
  if (byLabel) return `@${byLabel.id}`;
  for (const column of def.refMatch ?? []) {
    const match = rows.find((r) => (r.values[column] ?? '').trim() === value);
    if (match) return `@${match.id}`;
  }
  return value;
}
