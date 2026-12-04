export type PgType = 'integer' | 'varchar' | 'char' | 'text' | 'json' | 'boolean' | 'time' | 'timestamptz';

export type ContextKey = 'customerid' | 'tenantid' | 'customername' | 'userid';

export type LookupName =
  | 'applications'
  | 'transactiontypes'
  | 'creationtriggers'
  | 'identifiers'
  | 'configurations'
  | 'masterdatafields'
  | 'auditabbreviations';

export type TableKey =
  | 'customerapps'
  | 'integrations'
  | 'companies'
  | 'ftppaths'
  | 'selectedtxns'
  | 'endpoints'
  | 'customerfields'
  | 'fieldmappings'
  | 'masterfieldmappings'
  | 'configurations'
  | 'authconfigs'
  | 'excludedassetclasses'
  | 'schedules'
  | 'assetcategories'
  | 'identifiers';

export interface LookupItem {
  id: number | string;
  label: string;
  [extra: string]: unknown;
}

export interface Option {
  value: string;
  label: string;
}

export interface Preset {
  label: string;
  value: string;
}

export interface ColumnDef {
  name: string;
  type: PgType;
  /** Max length for varchar/char columns. */
  length?: number;
  /** Column is NOT NULL. */
  notNull?: boolean;
  /** Column has a DB default, so a blank value is simply omitted from the INSERT. */
  hasDefault?: boolean;
  label?: string;
  help?: string;
  /** Value comes from the shared customer context and is not editable per row. */
  context?: ContextKey;
  /** Foreign key to a row created earlier in the wizard (or an existing DB id). */
  ref?: TableKey;
  /** Value picked from a lookup table served by the API. */
  lookup?: LookupName;
  /** Which lookup field to store as the value (defaults to `id`). */
  lookupValueField?: string;
  /** Narrows the lookup for one row: returns a predicate, or null to show every item. */
  lookupScope?: (row: Row, data: WizardData) => ((item: LookupItem) => boolean) | null;
  /** When a lookup item is picked, copy lookup fields into other columns: { column: lookupField }. */
  autofill?: Record<string, string>;
  /** Restricts the value to a fixed list. */
  options?: Option[];
  /** Free-text suggestions (datalist). */
  suggestions?: string[];
  /** Insertable presets for json/text columns. */
  presets?: Preset[];
  /** Initial value for new rows. */
  initial?: string;
  /** Render across the full width in card layouts. */
  wide?: boolean;
}

export interface Row {
  id: string;
  values: Record<string, string>;
}

export interface CustomerContext {
  customerid: string;
  tenantid: string;
  customername: string;
  userid: string;
}

export interface WizardData {
  context: CustomerContext;
  tables: Record<TableKey, Row[]>;
}

export interface BulkLookupHelper {
  /** Column whose lookup items can be multi-selected to create one row each. */
  column: string;
  label: string;
}

export interface BulkFromRefHelper {
  /** Column that references the source table; one row is created per source row. */
  column: string;
  label: string;
  /** Extra values derived from the source row. */
  fill?: (source: Row, lookup: (name: LookupName, id: string) => LookupItem | undefined) => Record<string, string>;
}

export interface TableDef {
  key: TableKey;
  table: string;
  pk: string;
  title: string;
  description: string;
  /** Only one row allowed (and always present). */
  single?: boolean;
  /** Step may be left empty. */
  optional?: boolean;
  layout: 'cards' | 'grid';
  /** Short prefix used for PL/pgSQL variable names. */
  alias: string;
  columns: ColumnDef[];
  /** Columns matched against pasted values when a pasted cell links to this table. */
  refMatch?: string[];
  /** Label used when this table's rows are offered in a foreign-key dropdown. */
  rowLabel?: (row: Row, index: number, data: WizardData) => string;
  /** Whether the step applies at all for the current data. */
  visible?: (data: WizardData) => boolean;
  /** Offers "Upload file" (CSV / TSV) to add many rows at once. */
  fileUpload?: boolean;
  bulkLookup?: BulkLookupHelper;
  bulkFromRef?: BulkFromRefHelper;
}
