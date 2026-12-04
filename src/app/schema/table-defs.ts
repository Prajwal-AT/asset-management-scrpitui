import { MASTER_DATA } from './master-data';
import { ColumnDef, ContextKey, LookupItem, Preset, Row, TableDef, TableKey, WizardData } from './types';

const SCHEMA = 'integration';

function ctx(name: string, key: ContextKey, type: ColumnDef['type'] = 'integer', length?: number): ColumnDef {
  return { name, type, length, notNull: true, context: key };
}

const CUSTOMER_ID = ctx('customerid', 'customerid');
const TENANT_ID = ctx('tenantid', 'tenantid', 'varchar', 20);
const AUDIT_COLUMNS: ColumnDef[] = [ctx('createdby', 'userid'), ctx('updatedby', 'userid')];

const YES_NO = ['Y', 'N'];
const ENDPOINT_TYPE_OPTIONS = [
  { value: 'I', label: 'I - Inbound' },
  { value: 'O', label: 'O - Outbound' },
  { value: 'M', label: 'M - Master' },
];
export const INTEGRATION_TYPE_OPTIONS = [
  { value: '1', label: '1 - ERP' },
  { value: '2', label: '2 - ITSM' },
  { value: '3', label: '3 - HRMS' },
];

function integrationTypeId(notNull = true): ColumnDef {
  return { name: 'integrationtypeid', type: 'integer', notNull, initial: '1', options: INTEGRATION_TYPE_OPTIONS };
}

const BOOLEAN_OPTIONS = [
  { value: 'true', label: 'true' },
  { value: 'false', label: 'false' },
];

const ASSETCUES_URLS = {
  login: 'https://service.assetcues.com/AccessPanelAPI/v1/Login/IntegrationLogin',
  importAsset: 'https://service.assetcues.com/AssetsAPI/V1/AssetsInBound/importasset',
  fileUpload: 'https://service.assetcues.com/AssetsAPI/V1/FileUpload/Upload',
  outbound: 'https://service.assetcues.com/AssetsAPI/V1/OutboundStaging/outbounddata',
  updateStatus: 'https://service.assetcues.com/AssetsAPI/V1/OutboundStaging/UpdateStatus',
  assetClass: 'https://service.assetcues.com/MasterAPI/V1/AssetClasses/Import',
  profitCenter: 'https://service.assetcues.com/MasterAPI/V1/Group/Profitcenter/Import',
  costCenter: 'https://service.assetcues.com/MasterAPI/V1/Group/Profitcenter/Costcenter/Import',
  segment: 'https://service.assetcues.com/MasterAPI/V1/Group/Segment/Import',
  location: 'https://service.assetcues.com/MasterAPI/V1/Locations/Import',
  subLocation: 'https://service.assetcues.com/MasterAPI/V1/Locations/SubLocations/Import',
};

export const OUTBOUND_PAYLOAD = `{
  "integrationtypeid": "$integrationtypeid$",
  "applicationid": "$applicationid$",
  "moduletransactioncode": "$moduletransactioncode$",
  "companycode": "$companycode$",
  "fromdate": null,
  "todate": null
}`;

function masterPayload(scope: string, withCompanyCode: boolean, withLanguage = true): string {
  const lines = [`  "Scope": "${scope}"`];
  if (withCompanyCode) lines.push('  "CompanyCode": "$CompanyCode$"');
  if (withLanguage) lines.push('  "Language": "E"');
  return `{\n${lines.join(',\n')}\n}`;
}

const PAYLOAD_PRESETS: Preset[] = [
  { label: 'Outbound staging', value: OUTBOUND_PAYLOAD },
  { label: 'Master: AssetClass', value: masterPayload('AssetClass', false) },
  { label: 'Master: PlantData', value: masterPayload('PlantData', true) },
  { label: 'Master: CostCenter', value: masterPayload('CostCenter', true) },
  { label: 'Master: ProfitCenter', value: masterPayload('ProfitCenter', false) },
  { label: 'Master: Segment', value: masterPayload('Segment', false) },
  { label: 'Master: StorageLocation', value: masterPayload('StorageLocation', false, false) },
];

const v = (row: Row, column: string) => row.values[column] ?? '';

function companyLabel(data: WizardData, ref: string): string {
  if (!ref.startsWith('@')) return ref ? `company ${ref}` : '';
  const company = data.tables.companies.find((r) => `@${r.id}` === ref);
  return company ? v(company, 'companycode') : '';
}

function integrationType(data: WizardData): string {
  return v(data.tables.integrations[0] ?? { id: '', values: {} }, 'integrationtype').toUpperCase();
}

/** Endpoint codes whose master is stored under a different name in in_masterdatafields. */
const ENDPOINT_MASTER_ALIASES: Record<string, string> = { plantdata: 'location', sublocation: 'storagelocation' };

/**
 * Master field mapping: once an endpoint such as CostCenter is chosen, only the fields of that master are offered.
 * Employee endpoints use the API or FTP variant of the employee master. Unknown endpoint codes leave the list unfiltered.
 */
function masterFieldScope(row: Row, data: WizardData): ((item: LookupItem) => boolean) | null {
  const ref = v(row, 'endpointid');
  if (!ref.startsWith('@')) return null;
  const endpoint = data.tables.endpoints.find((r) => `@${r.id}` === ref);
  const code = endpoint ? v(endpoint, 'endpointcode').trim().toLowerCase() : '';
  if (!code) return null;
  const target = code.startsWith('employee')
    ? `employeemaster${integrationType(data) === 'FTP' ? 'ftp' : 'api'}`
    : (ENDPOINT_MASTER_ALIASES[code] ?? code);
  const matches = (item: LookupItem) => String(item['mastername'] ?? '').toLowerCase() === target;
  return MASTER_DATA.masterdatafields.some(matches) ? matches : null;
}

/** Shows the transaction name of a selected transaction type, falling back to its tcode. */
function transactionLabel(row: Row): string {
  const id = v(row, 'transactiontypeid').trim();
  const name = MASTER_DATA.transactiontypes.find((t) => String(t.id) === id)?.label;
  return name || v(row, 'tcode') || (id ? `type ${id}` : '');
}

export const TABLE_DEFS: TableDef[] = [
  {
    key: 'customerapps',
    table: `${SCHEMA}.in_integrationcustomerapplications`,
    pk: 'customerapplicationsid',
    alias: 'app',
    title: 'Customer Application',
    description: 'Registers the integration type and application enabled for this customer.',
    single: true,
    layout: 'cards',
    columns: [
      CUSTOMER_ID,
      TENANT_ID,
      ctx('customername', 'customername', 'varchar', 255),
      { name: 'applicationid', type: 'integer', notNull: true, initial: '1', lookup: 'applications', autofill: { integrationtypeid: 'integrationtypeid' }, help: 'Picking an application sets its integration type' },
      integrationTypeId(),
      { name: 'isenabled', type: 'boolean', notNull: true, hasDefault: true, initial: 'true', options: BOOLEAN_OPTIONS },
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'integrations',
    table: `${SCHEMA}.in_customerintegrations`,
    pk: 'customerintid',
    alias: 'int',
    title: 'Customer Integration',
    description: 'Credentials, ERP token settings and FTP/SFTP connection for the integration.',
    single: true,
    layout: 'cards',
    columns: [
      CUSTOMER_ID,
      ctx('customername', 'customername', 'varchar', 225),
      TENANT_ID,
      { name: 'integrationtype', type: 'varchar', length: 10, notNull: true, initial: 'API', options: [{ value: 'API', label: 'API' }, { value: 'FTP', label: 'FTP' }] },
      { name: 'applicationid', type: 'integer', notNull: true, initial: '1', lookup: 'applications' },
      { name: 'mode', type: 'varchar', length: 1, initial: 'S', suggestions: ['S', 'I'] },
      { name: 'accessapproach', type: 'varchar', length: 1, initial: 'U', suggestions: ['U'] },
      { name: 'fiscalyear', type: 'varchar', length: 10 },
      { name: 'wdvyear', type: 'varchar', length: 10 },
      { name: 'wdvperiod', type: 'varchar', length: 10 },
      { name: 'clientsecret', type: 'varchar', length: 225, notNull: true },
      { name: 'clientapikey', type: 'varchar', length: 225, notNull: true },
      { name: 'clientendpoint', type: 'varchar', length: 500, notNull: true, initial: ASSETCUES_URLS.login, wide: true },
      { name: 'clientpayload', type: 'json', notNull: true, initial: '{"customerID": "$CustomerID$"}', wide: true },
      { name: 'erpclientid', type: 'varchar', length: 225 },
      { name: 'erpclientsecret', type: 'varchar', length: 225 },
      { name: 'erptokenurl', type: 'varchar', length: 500, wide: true },
      { name: 'ftpsftphost', type: 'varchar', length: 255 },
      { name: 'ftpsftpport', type: 'integer', suggestions: ['22', '21'] },
      { name: 'ftpsftpprotocol', type: 'varchar', length: 10, suggestions: ['SFTP', 'FTP'] },
      { name: 'ftpusername', type: 'varchar', length: 255 },
      { name: 'ftpencryptedpassword', type: 'varchar', length: 512 },
      { name: 'ftppassphrase', type: 'varchar', length: 512 },
      { name: 'ftpprivatekey', type: 'text', wide: true },
      { name: 'customerapplicationsid', type: 'integer', ref: 'customerapps' },
      { name: 'selectedtransactionid', type: 'integer' },
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'companies',
    table: `${SCHEMA}.in_customerintcompanies`,
    pk: 'customerintcompanyid',
    alias: 'comp',
    title: 'Companies',
    description: 'Company codes covered by this integration, with their file format settings.',
    layout: 'grid',
    refMatch: ['companycode', 'companyid'],
    rowLabel: (row) => `${v(row, 'companycode') || '(no code)'} / ${v(row, 'companyid')}`,
    columns: [
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      { name: 'companyid', type: 'integer', notNull: true },
      { name: 'companycode', type: 'varchar', length: 50, notNull: true },
      { name: 'fileextension', type: 'varchar', length: 10, notNull: true, initial: '.csv', suggestions: ['.csv', '.xlsx', '.txt'] },
      { name: 'isintegrationactive', type: 'char', length: 1, initial: 'A', suggestions: ['A', 'I'] },
      { name: 'delimeter', type: 'varchar', length: 10, initial: '~', suggestions: ['~', ',', '|'] },
      { name: 'qualifier', type: 'varchar', length: 10, initial: '"', suggestions: ['"', 'Default'] },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'ftppaths',
    table: `${SCHEMA}.in_ftpserverpaths`,
    pk: 'pathid',
    alias: 'path',
    title: 'FTP Server Paths',
    description: 'Directories on the FTP/SFTP server. Shown only for FTP integrations.',
    optional: true,
    layout: 'grid',
    visible: (data) => integrationType(data) === 'FTP',
    refMatch: ['pathcode'],
    rowLabel: (row) => `${v(row, 'pathcode') || '(no code)'} ${v(row, 'directorypath')}`,
    columns: [
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      { name: 'pathcode', type: 'varchar', length: 30, notNull: true, suggestions: ['MASTER', 'MASTER_INBOUND', 'ASSET_INBOUND', 'ASSET_OUTBOUND'] },
      { name: 'directorypath', type: 'varchar', length: 255, notNull: true },
      { name: 'archievedirectorypath', type: 'varchar', length: 255 },
      { name: 'companycode', type: 'varchar', length: 50, notNull: true },
      { name: 'description', type: 'text' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'selectedtxns',
    table: `${SCHEMA}.in_selectedtransactiontypes`,
    pk: 'selectedtransactionid',
    alias: 'txn',
    title: 'Selected Transaction Types',
    description: 'Transaction types enabled per company. Picking a transaction type fills in tcode and integrationtypeid.',
    layout: 'grid',
    bulkLookup: { column: 'transactiontypeid', label: 'Add transaction types' },
    refMatch: ['tcode'],
    rowLabel: (row, _i, data) => {
      const company = companyLabel(data, v(row, 'customerintcompanyid'));
      return `${transactionLabel(row) || '(no transaction)'}${company ? ` [${company}]` : ''}`;
    },
    columns: [
      { name: 'transactiontypeid', type: 'integer', notNull: true, lookup: 'transactiontypes', autofill: { tcode: 'tcode', integrationtypeid: 'integrationtypeid' } },
      { name: 'tcode', type: 'varchar', length: 20 },
      integrationTypeId(),
      { name: 'customerintcompanyid', type: 'integer', ref: 'companies' },
      { name: 'creationtriggerid', type: 'integer', lookup: 'creationtriggers' },
      { name: 'isenabled', type: 'boolean', hasDefault: true, initial: 'true', options: BOOLEAN_OPTIONS },
      { name: 'customerapplicationsid', type: 'integer', notNull: true, ref: 'customerapps' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'endpoints',
    table: `${SCHEMA}.in_customerendpoints`,
    pk: 'endpointid',
    alias: 'ep',
    title: 'Customer Endpoints',
    description: 'One endpoint per selected transaction: client URL, AssetCues URL, payload and file settings.',
    layout: 'cards',
    bulkFromRef: {
      column: 'selectedtransactionid',
      label: 'Add one endpoint per selected transaction',
      fill: (source, lookup) => {
        const values: Record<string, string> = {
          customerintcompanyid: v(source, 'customerintcompanyid'),
          integrationtypeid: v(source, 'integrationtypeid'),
        };
        const mode = String(lookup('transactiontypes', v(source, 'transactiontypeid'))?.['transactionmode'] ?? '');
        if (mode) values['endpointtype'] = mode;
        if (mode === 'O') {
          values['payload'] = OUTBOUND_PAYLOAD;
          values['assetcuesendpoint'] = ASSETCUES_URLS.outbound;
          values['description'] = ASSETCUES_URLS.updateStatus;
        } else if (mode === 'I') {
          values['assetcuesendpoint'] = ASSETCUES_URLS.importAsset;
        }
        return values;
      },
    },
    refMatch: ['endpointcode'],
    rowLabel: (row, i) => `#${i + 1} ${v(row, 'endpointcode') || '(no code)'} (${v(row, 'endpointtype') || '?'})`,
    columns: [
      { name: 'endpointcode', type: 'varchar', length: 30, suggestions: ['AssetswithValue', 'Edit', 'Tagging', 'Audit', 'Transfer', 'Transfer_Phy', 'Transfer_Receive', 'Retire', 'Split', 'Allocation', 'AssetClass', 'ProfitCenter', 'CostCenter', 'PlantData', 'Segment', 'StorageLocation', 'SubLocation'] },
      { name: 'endpointtype', type: 'char', length: 1, options: ENDPOINT_TYPE_OPTIONS },
      { name: 'selectedtransactionid', type: 'integer', ref: 'selectedtxns' },
      { name: 'customerintcompanyid', type: 'integer', notNull: true, ref: 'companies' },
      { name: 'pathid', type: 'integer', ref: 'ftppaths' },
      integrationTypeId(false),
      { name: 'endpoint', type: 'varchar', length: 1000, wide: true, help: 'Client (ERP / ITSM) URL' },
      { name: 'assetcuesendpoint', type: 'varchar', length: 500, wide: true, suggestions: Object.values(ASSETCUES_URLS) },
      { name: 'description', type: 'text', wide: true, suggestions: [ASSETCUES_URLS.updateStatus], help: 'Outbound endpoints store the UpdateStatus URL here' },
      { name: 'payload', type: 'json', wide: true, presets: PAYLOAD_PRESETS },
      { name: 'authenticationtype', type: 'varchar', length: 20, initial: 'oauth2.0', suggestions: ['oauth2.0', 'Basic', 'basic', 'apikey'] },
      { name: 'authheaderformat', type: 'varchar', length: 50, help: 'Existing inbound rows store the batch size here (e.g. 5000)' },
      { name: 'apikey', type: 'varchar', length: 225 },
      { name: 'clientsecret', type: 'varchar', length: 225 },
      { name: 'assetcuesapikey', type: 'varchar', length: 225 },
      { name: 'assetcuesclientsecret', type: 'varchar', length: 225 },
      { name: 'moduleid', type: 'integer' },
      { name: 'moduletransactionid', type: 'integer' },
      { name: 'fileextension', type: 'varchar', length: 10, initial: '.csv', suggestions: ['.csv', '.xlsx', '.txt'] },
      { name: 'delimeter', type: 'varchar', length: 10, initial: '~', suggestions: ['~', ',', '|'] },
      { name: 'qualifier', type: 'varchar', length: 10, initial: '"', suggestions: ['"', 'Default'] },
      { name: 'payloadstructure', type: 'json', wide: true },
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'customerfields',
    table: `${SCHEMA}.in_customerfields`,
    pk: 'customerfieldid',
    alias: 'cf',
    title: 'Customer Fields',
    description: 'Application fields enabled for the customer and the transactions they apply to.',
    optional: true,
    layout: 'grid',
    refMatch: ['applicationfieldid'],
    rowLabel: (row, i) => `#${i + 1} field ${v(row, 'applicationfieldid')} (${v(row, 'applicablefor')})`,
    columns: [
      { name: 'applicationfieldid', type: 'integer', notNull: true },
      { name: 'applicablefor', type: 'char', length: 1, notNull: true, initial: 'B', suggestions: ['I', 'O', 'B'] },
      { name: 'foredit', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'fortagging', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'foraudit', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'fortransfer', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'forretire', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'forallocation', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'forsplit', type: 'char', length: 1, suggestions: YES_NO },
      { name: 'customerintcompanyid', type: 'integer', notNull: true, ref: 'companies' },
      { name: 'selectedtransactionid', type: 'integer', ref: 'selectedtxns' },
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'fieldmappings',
    table: `${SCHEMA}.in_customerfieldmapping`,
    pk: 'fieldmappingid',
    alias: 'fm',
    title: 'Customer Field Mapping',
    description: 'Maps customer file / payload fields to AssetCues columns per endpoint.',
    optional: true,
    fileUpload: true,
    layout: 'grid',
    columns: [
      { name: 'endpointid', type: 'integer', notNull: true, ref: 'endpoints' },
      { name: 'fieldcode', type: 'varchar', length: 50, notNull: true },
      { name: 'standardfieldid', type: 'integer' },
      { name: 'dbcolumn', type: 'varchar', length: 50 },
      { name: 'sequence', type: 'integer', notNull: true, initial: '0' },
      { name: 'hardcodedfields', type: 'varchar', length: 50 },
      { name: 'customerfieldid', type: 'integer', notNull: true, ref: 'customerfields' },
      { name: 'customerintcompanyid', type: 'integer', notNull: true, ref: 'companies' },
      { name: 'selectedtransactionid', type: 'integer', ref: 'selectedtxns' },
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'masterfieldmappings',
    table: `${SCHEMA}.in_customerwisemasterfieldsmapping`,
    pk: 'mastermappingid',
    alias: 'mfm',
    title: 'Master Field Mapping',
    description: 'Maps source (ERP) master fields to AssetCues master fields per endpoint.',
    optional: true,
    layout: 'grid',
    columns: [
      { name: 'endpointid', type: 'integer', notNull: true, ref: 'endpoints' },
      { name: 'selectedtransactionid', type: 'integer', notNull: true, ref: 'selectedtxns' },
      { name: 'sourcemasterfield', type: 'varchar', length: 50, notNull: true, lookup: 'masterdatafields', lookupValueField: 'masterfield', lookupScope: masterFieldScope },
      { name: 'targetmasterfield', type: 'varchar', length: 50, notNull: true, lookup: 'masterdatafields', lookupValueField: 'masterfield', lookupScope: masterFieldScope },
      integrationTypeId(),
      { name: 'isactive', type: 'char', length: 1, notNull: true, hasDefault: true, initial: 'Y', options: [{ value: 'Y', label: 'Y' }, { value: 'N', label: 'N' }] },
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'configurations',
    table: `${SCHEMA}.in_customerwise_configurations`,
    pk: 'customerconfigid',
    alias: 'cfg',
    title: 'Customer Configurations',
    description: 'Values for the integration configuration flags (unique per configid).',
    optional: true,
    layout: 'grid',
    bulkLookup: { column: 'configid', label: 'Add configurations' },
    columns: [
      { name: 'configid', type: 'integer', notNull: true, lookup: 'configurations' },
      { name: 'configvalue', type: 'varchar', length: 255, suggestions: ['true', 'false'] },
      { name: 'customerintcompanyid', type: 'integer', ref: 'companies' },
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'authconfigs',
    table: `${SCHEMA}.in_customerint_authconfigs`,
    pk: 'authconfigid',
    alias: 'auth',
    title: 'Auth Configurations',
    description: 'Additional authentication configurations (unique per name).',
    optional: true,
    layout: 'cards',
    columns: [
      { name: 'authconfigname', type: 'varchar', length: 100 },
      { name: 'transactiontype', type: 'varchar', length: 1, suggestions: ['I', 'O', 'M'] },
      { name: 'authconfigorder', type: 'integer', hasDefault: true, initial: '1' },
      { name: 'authtype', type: 'varchar', length: 20, suggestions: ['oauth2.0', 'basic', 'apikey'] },
      { name: 'granttype', type: 'varchar', length: 200, suggestions: ['client_credentials', 'password', 'urn:ietf:params:oauth:grant-type:saml2-bearer'] },
      { name: 'clientid', type: 'varchar', length: 225 },
      { name: 'clientsecret', type: 'varchar', length: 225 },
      { name: 'username', type: 'varchar', length: 255 },
      { name: 'encryptedpassword', type: 'varchar', length: 512 },
      { name: 'companyid', type: 'varchar', length: 100 },
      { name: 'isenabled', type: 'boolean', hasDefault: true, initial: 'true', options: BOOLEAN_OPTIONS },
      { name: 'tokenurl', type: 'varchar', length: 500, wide: true },
      { name: 'assertionurl', type: 'varchar', length: 500, wide: true },
      { name: 'resourceurn', type: 'varchar', length: 500, wide: true },
      { name: 'privatekey', type: 'text', wide: true },
      { name: 'customerintid', type: 'integer', ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'excludedassetclasses',
    table: `${SCHEMA}.in_excludedassetclasses`,
    pk: 'excludedassetclassid',
    alias: 'eac',
    title: 'Excluded Asset Classes',
    description: 'Asset classes excluded from (or included in) the integration.',
    optional: true,
    fileUpload: true,
    layout: 'grid',
    columns: [
      { name: 'assetclasscode', type: 'varchar', length: 50, notNull: true },
      { name: 'assetclass', type: 'varchar', length: 100 },
      { name: 'assetclassmode', type: 'char', length: 1, initial: 'E', suggestions: ['E', 'I'] },
      { name: 'customerintid', type: 'integer', notNull: true, ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'schedules',
    table: `${SCHEMA}.in_schedulefrequency`,
    pk: 'schedulefrequencyid',
    alias: 'sch',
    title: 'Schedule Frequency',
    description: 'Scheduler settings per endpoint type. Frequency is in minutes; selecteddays is a weekday bitmask (127 = every day).',
    optional: true,
    layout: 'grid',
    columns: [
      { name: 'endpointtype', type: 'varchar', length: 1, notNull: true, options: ENDPOINT_TYPE_OPTIONS },
      integrationTypeId(),
      { name: 'frequency', type: 'integer', initial: '1440', suggestions: ['60', '1440', '43200'] },
      { name: 'starttime', type: 'time', initial: '08:00:00' },
      { name: 'endtime', type: 'time', initial: '18:00:00' },
      { name: 'selecteddays', type: 'integer', notNull: true, initial: '127' },
      { name: 'nextrundate', type: 'timestamptz' },
      { name: 'lastrundate', type: 'timestamptz' },
      { name: 'lastenddateparam', type: 'timestamptz' },
      { name: 'param', type: 'varchar', length: 100, initial: '{"key": "value"}' },
      { name: 'customerintid', type: 'integer', ref: 'integrations' },
      CUSTOMER_ID,
      TENANT_ID,
      ...AUDIT_COLUMNS,
    ],
  },
  {
    key: 'assetcategories',
    table: `${SCHEMA}.in_selectedassetcategories`,
    pk: 'selectedcategoryid',
    alias: 'sac',
    title: 'Selected Asset Categories',
    description: 'Asset categories included in or excluded from the integration.',
    optional: true,
    layout: 'grid',
    columns: [
      { name: 'categoryid', type: 'integer', notNull: true },
      { name: 'includeorexcluded', type: 'varchar', length: 1, initial: 'I', options: [{ value: 'I', label: 'I - Include' }, { value: 'E', label: 'E - Exclude' }] },
      CUSTOMER_ID,
    ],
  },
  {
    key: 'identifiers',
    table: `${SCHEMA}.in_selectedidentifiers`,
    pk: 'selectedidentifierid',
    alias: 'sid',
    title: 'Selected Identifiers',
    description: 'Asset identifiers used for matching, in priority order.',
    optional: true,
    layout: 'grid',
    bulkLookup: { column: 'identifierid', label: 'Add identifiers' },
    columns: [
      { name: 'identifierid', type: 'integer', notNull: true, lookup: 'identifiers' },
      { name: 'sequence', type: 'integer', notNull: true, initial: '1' },
      CUSTOMER_ID,
    ],
  },
];

export const TABLE_DEF_MAP = Object.fromEntries(TABLE_DEFS.map((d) => [d.key, d])) as Record<TableKey, TableDef>;

/** Uniqueness rules mirrored from the DB constraints, checked within the generated script. */
export const UNIQUE_COLUMNS: Partial<Record<TableKey, string[]>> = {
  companies: ['companyid'],
  ftppaths: ['pathcode'],
  configurations: ['configid'],
  authconfigs: ['authconfigname'],
};

/** Tables whose generated ids are needed by later inserts. */
export const REFERENCED_TABLES = new Set<TableKey>(
  TABLE_DEFS.flatMap((d) => d.columns.map((c) => c.ref).filter((r): r is TableKey => !!r)),
);

export function isStepVisible(def: TableDef, data: WizardData): boolean {
  return def.visible ? def.visible(data) : true;
}

export function newRowValues(def: TableDef): Record<string, string> {
  const values: Record<string, string> = {};
  for (const col of def.columns) {
    if (!col.context && col.initial !== undefined) values[col.name] = col.initial;
  }
  return values;
}

export function columnLabel(col: ColumnDef): string {
  return col.label ?? col.name;
}
