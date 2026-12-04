import { REFERENCED_TABLES, TABLE_DEF_MAP, TABLE_DEFS, UNIQUE_COLUMNS, isStepVisible } from '../schema/table-defs';
import { ColumnDef, ContextKey, CustomerContext, Row, TableDef, TableKey, WizardData } from '../schema/types';

export interface Issue {
  table?: TableKey;
  rowId?: string;
  rowIndex?: number;
  column?: string;
  message: string;
}

export interface GenerateResult {
  sql: string;
  issues: Issue[];
  rowCounts: Partial<Record<TableKey, number>>;
}

export interface GenerateOptions {
  now?: Date;
}

const CONTEXT_RULES: Record<ContextKey, { label: string; type: 'integer' | 'text'; maxLength?: number }> = {
  customerid: { label: 'Customer ID', type: 'integer' },
  tenantid: { label: 'Tenant ID', type: 'text', maxLength: 20 },
  customername: { label: 'Customer name', type: 'text', maxLength: 225 },
  userid: { label: 'Created / updated by (user id)', type: 'integer' },
};

const INTEGER_RE = /^-?\d+$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

export function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function variableName(def: TableDef, index: number): string {
  return def.single ? `v_${def.alias}` : `v_${def.alias}_${index + 1}`;
}

export function validateContext(context: CustomerContext): Issue[] {
  const issues: Issue[] = [];
  for (const [key, rule] of Object.entries(CONTEXT_RULES) as [ContextKey, (typeof CONTEXT_RULES)[ContextKey]][]) {
    const message = validateContextValue(key, context[key] ?? '');
    if (message) issues.push({ column: key, message: `${rule.label}: ${message}` });
  }
  return issues;
}

export function validateContextValue(key: ContextKey, raw: string): string | null {
  const rule = CONTEXT_RULES[key];
  const value = raw.trim();
  if (!value) return 'Required';
  if (rule.type === 'integer' && !INTEGER_RE.test(value)) return 'Must be a whole number';
  if (rule.maxLength && value.length > rule.maxLength) return `Max ${rule.maxLength} characters`;
  return null;
}

function includedTables(data: WizardData): Set<TableKey> {
  return new Set(TABLE_DEFS.filter((d) => isStepVisible(d, data)).map((d) => d.key));
}

/** Foreign-key columns pointing at a single-row table are filled in automatically. */
export function isAutoRef(col: ColumnDef): boolean {
  return !!col.ref && !!TABLE_DEF_MAP[col.ref].single;
}

type RefResolution = { kind: 'var'; name: string } | { kind: 'id'; value: string } | { kind: 'empty' } | { kind: 'error'; message: string };

function resolveRef(col: ColumnDef, raw: string, data: WizardData, included: Set<TableKey>): RefResolution {
  const target = TABLE_DEF_MAP[col.ref!];
  const value = raw.trim();
  if (!value) {
    if (target.single && included.has(target.key) && data.tables[target.key].length) {
      return { kind: 'var', name: variableName(target, 0) };
    }
    return { kind: 'empty' };
  }
  if (value.startsWith('@')) {
    const index = data.tables[target.key].findIndex((r) => `@${r.id}` === value);
    if (index < 0) return { kind: 'error', message: `Linked ${target.title} row no longer exists` };
    if (!included.has(target.key)) return { kind: 'error', message: `Linked ${target.title} step does not apply to this integration` };
    return { kind: 'var', name: variableName(target, index) };
  }
  if (!INTEGER_RE.test(value)) return { kind: 'error', message: 'Pick a row from this wizard or enter an existing numeric ID' };
  return { kind: 'id', value: String(Number.parseInt(value, 10)) };
}

function validatePlain(col: ColumnDef, raw: string): string | null {
  const value = col.type === 'text' || col.type === 'json' ? raw : raw.trim();
  if (!value.trim()) return col.notNull && !col.hasDefault ? 'Required' : null;
  switch (col.type) {
    case 'integer':
      if (!INTEGER_RE.test(value)) return 'Must be a whole number';
      break;
    case 'boolean':
      if (value !== 'true' && value !== 'false') return 'Must be true or false';
      break;
    case 'json':
      try {
        JSON.parse(value);
      } catch {
        return 'Invalid JSON';
      }
      break;
    case 'time':
      if (!TIME_RE.test(value)) return 'Use HH:MM or HH:MM:SS';
      break;
    case 'timestamptz':
      if (Number.isNaN(Date.parse(value))) return 'Invalid date/time';
      break;
  }
  if (col.length && value.length > col.length) return `Max ${col.length} characters (has ${value.length})`;
  if (col.options && !col.options.some((o) => o.value === value)) return `Must be one of ${col.options.map((o) => o.value).join(', ')}`;
  return null;
}

/** Returns an error message for one editable cell, or null when the value is valid. */
export function validateCell(col: ColumnDef, row: Row, data: WizardData): string | null {
  if (col.context) return null;
  const raw = row.values[col.name] ?? '';
  if (col.ref) {
    const resolved = resolveRef(col, raw, data, includedTables(data));
    if (resolved.kind === 'error') return resolved.message;
    if (resolved.kind === 'empty' && col.notNull) return 'Required';
    return null;
  }
  return validatePlain(col, raw);
}

function sqlLiteral(col: ColumnDef, raw: string): string {
  const value = col.type === 'text' || col.type === 'json' ? raw : raw.trim();
  switch (col.type) {
    case 'integer':
      return String(Number.parseInt(value, 10));
    case 'boolean':
      return value;
    case 'json':
      return `${quote(value)}::json`;
    case 'time':
      return `${quote(value)}::time`;
    case 'timestamptz':
      return `${quote(value)}::timestamptz`;
    default:
      return quote(value);
  }
}

interface BuiltRow {
  columns: string[];
  values: string[];
}

function buildRow(def: TableDef, row: Row, index: number, data: WizardData, included: Set<TableKey>, issues: Issue[]): BuiltRow {
  const columns: string[] = [];
  const values: string[] = [];
  const report = (col: ColumnDef, message: string) => issues.push({ table: def.key, rowId: row.id, rowIndex: index, column: col.name, message });

  for (const col of def.columns) {
    if (col.context) {
      const raw = (data.context[col.context] ?? '').trim();
      columns.push(col.name);
      values.push(raw ? sqlLiteral(col, raw) : `NULL /* missing ${col.context} */`);
      continue;
    }
    const raw = row.values[col.name] ?? '';
    if (col.ref) {
      const resolved = resolveRef(col, raw, data, included);
      if (resolved.kind === 'var' || resolved.kind === 'id') {
        columns.push(col.name);
        values.push(resolved.kind === 'var' ? resolved.name : resolved.value);
      } else if (resolved.kind === 'error') {
        report(col, resolved.message);
        columns.push(col.name);
        values.push('NULL /* invalid link */');
      } else if (col.notNull) {
        report(col, 'Required');
        columns.push(col.name);
        values.push('NULL /* required */');
      }
      continue;
    }
    const error = validatePlain(col, raw);
    if (error) {
      report(col, error);
      columns.push(col.name);
      values.push(`NULL /* ${error.replace(/\*\//g, '')} */`);
      continue;
    }
    const isBlank = !(col.type === 'text' || col.type === 'json' ? raw : raw.trim()).trim();
    if (isBlank) continue;
    columns.push(col.name);
    values.push(sqlLiteral(col, raw));
  }
  return { columns, values };
}

function checkUnique(def: TableDef, rows: Row[], issues: Issue[]): void {
  for (const column of UNIQUE_COLUMNS[def.key] ?? []) {
    const seen = new Map<string, number>();
    rows.forEach((row, index) => {
      const value = (row.values[column] ?? '').trim();
      if (!value) return;
      if (seen.has(value)) {
        issues.push({ table: def.key, rowId: row.id, rowIndex: index, column, message: `Duplicate ${column} '${value}' (also in row ${seen.get(value)! + 1})` });
      } else {
        seen.set(value, index);
      }
    });
  }
}

function indent(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => (line ? pad + line : line))
    .join('\n');
}

function insertStatement(def: TableDef, built: BuiltRow[], returningInto?: string): string {
  const header = `INSERT INTO ${def.table} (${built[0].columns.join(', ')})`;
  const valueLines = built.map((b) => `(${b.values.join(', ')})`);
  let sql = `${header}\nVALUES ${valueLines.join(',\n       ')}`;
  if (returningInto) sql += `\nRETURNING ${def.pk} INTO ${returningInto}`;
  return `${sql};`;
}

const SEQUENCE_CHECK_DECLARATIONS = ['r_seqcheck record;', 'v_seqcheck_name text;', 'v_seqcheck_max bigint;', 'v_seqcheck_last bigint;'];

/**
 * Moves each target table's sequence past its current MAX(pk), so rows inserted earlier with explicit ids cannot
 * collide with the ids this script draws. The sequence is read from the pk column default, which keeps the
 * check independent of sequence naming and search_path. setval is not transactional: a later failure leaves the
 * adjusted sequences in place, which is harmless.
 */
function sequenceCheck(defs: TableDef[]): string {
  const targets = defs.map((d) => `  (${quote(d.table)}, ${quote(d.pk)})`).join(',\n');
  return `-- Sequence check: run before any insert
FOR r_seqcheck IN SELECT * FROM (VALUES
${targets}
) AS t(tbl, pk) LOOP
  SELECT substring(pg_get_expr(d.adbin, d.adrelid) FROM 'nextval\\(''([^'']+)''') INTO v_seqcheck_name
  FROM pg_attrdef d
  JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
  WHERE d.adrelid = r_seqcheck.tbl::regclass AND a.attname = r_seqcheck.pk;
  IF v_seqcheck_name IS NULL THEN
    RAISE NOTICE 'sequence check: %.% has no sequence default', r_seqcheck.tbl, r_seqcheck.pk;
    CONTINUE;
  END IF;
  EXECUTE format('SELECT COALESCE(MAX(%I), 0) FROM %s', r_seqcheck.pk, r_seqcheck.tbl::regclass) INTO v_seqcheck_max;
  EXECUTE format('SELECT last_value FROM %s', v_seqcheck_name::regclass) INTO v_seqcheck_last;
  IF v_seqcheck_max >= v_seqcheck_last THEN
    PERFORM setval(v_seqcheck_name::regclass, v_seqcheck_max);
    RAISE NOTICE 'sequence check: % was at %, moved to % (max %.%)', v_seqcheck_name, v_seqcheck_last, v_seqcheck_max, r_seqcheck.tbl, r_seqcheck.pk;
  ELSE
    RAISE NOTICE 'sequence check: % ok (last % > max % of %)', v_seqcheck_name, v_seqcheck_last, v_seqcheck_max, r_seqcheck.tbl;
  END IF;
END LOOP;`;
}

function pickDollarTag(body: string): string {
  let tag = '$script$';
  for (let n = 1; body.includes(tag); n++) tag = `$script${n}$`;
  return tag;
}

export function generateScript(data: WizardData, options: GenerateOptions = {}): GenerateResult {
  const issues: Issue[] = validateContext(data.context);
  const included = includedTables(data);
  const rowCounts: Partial<Record<TableKey, number>> = {};
  const declarations: string[] = [];
  const sections: string[] = [];
  const notices: string[] = [];
  const insertedDefs: TableDef[] = [];

  for (const def of TABLE_DEFS) {
    const rows = data.tables[def.key] ?? [];
    const shortName = def.table.split('.').pop();
    if (!included.has(def.key)) {
      if (rows.length) sections.push(`-- ${shortName}: skipped, step does not apply (${rows.length} row(s) ignored)`);
      continue;
    }
    if (!rows.length) {
      if (!def.optional) issues.push({ table: def.key, message: `${def.title}: at least one row is required` });
      continue;
    }
    rowCounts[def.key] = rows.length;
    insertedDefs.push(def);
    checkUnique(def, rows, issues);

    const built = rows.map((row, index) => buildRow(def, row, index, data, included, issues));
    const statements: string[] = [];

    if (REFERENCED_TABLES.has(def.key)) {
      built.forEach((b, index) => {
        const name = variableName(def, index);
        declarations.push(`${name} integer;`);
        statements.push(insertStatement(def, [b], name));
      });
      if (def.single) notices.push(`RAISE NOTICE '${def.pk} = %', ${variableName(def, 0)};`);
      else notices.push(`RAISE NOTICE '${shortName}: ${rows.length} row(s), ${def.pk} % .. %', ${variableName(def, 0)}, ${variableName(def, rows.length - 1)};`);
    } else {
      // Consecutive rows with the same column list share one multi-row INSERT.
      let group: BuiltRow[] = [];
      const flush = () => {
        if (group.length) statements.push(insertStatement(def, group));
        group = [];
      };
      for (const b of built) {
        if (group.length && group[0].columns.join(',') !== b.columns.join(',')) flush();
        group.push(b);
      }
      flush();
      notices.push(`RAISE NOTICE '${shortName}: ${rows.length} row(s) inserted';`);
    }

    sections.push(`-- ${shortName} (${rows.length} row${rows.length === 1 ? '' : 's'})\n${statements.join('\n\n')}`);
  }

  const ctx = data.context;
  const now = options.now ?? new Date();
  const header = [
    '-- Integration onboarding script',
    `-- Customer : ${ctx.customername || '?'} (customerid ${ctx.customerid || '?'}, tenantid ${ctx.tenantid || '?'})`,
    `-- Generated: ${now.toISOString()}`,
    '-- Primary keys are assigned by the database sequences; child rows are linked through PL/pgSQL variables.',
    '-- Before inserting, each target sequence is checked and moved past MAX(id) if it is behind (see NOTICE output).',
    '-- The DO block is atomic: any error rolls back every insert. Run it with auto-commit on.',
    '-- If your session reports "current transaction is aborted", run ROLLBACK; first.',
  ];
  if (issues.length) header.push(`-- WARNING: ${issues.length} validation problem(s) - fix them in the wizard before running this script.`);

  if (insertedDefs.length) declarations.unshift(...SEQUENCE_CHECK_DECLARATIONS);
  const body = [
    declarations.length ? `DECLARE\n${indent(declarations.join('\n'), 2)}` : '',
    'BEGIN',
    insertedDefs.length ? `${sequenceCheck(insertedDefs)}\n` : '',
    // Statements are not indented: multi-line string literals must reach the DB byte for byte.
    sections.join('\n\n'),
    notices.length ? `\n${indent(notices.join('\n'), 2)}` : '',
    'END',
  ]
    .filter((part) => part !== '')
    .join('\n');
  const tag = pickDollarTag(body);

  // No explicit BEGIN/COMMIT: a failed DO inside BEGIN would leave the session in an aborted transaction.
  const sql = `${header.join('\n')}\n\nDO ${tag}\n${body}\n${tag};\n`;
  return { sql, issues, rowCounts };
}
