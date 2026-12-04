import { MASTER_DATA } from '../schema/master-data';
import { parseDelimited, resolvePastedRef } from '../schema/paste';
import { TABLE_DEF_MAP } from '../schema/table-defs';
import { generateScript, quote } from './script-generator';
import { suzlonData } from './testing/suzlon-fixture';
import { emptyData } from './wizard-state.service';

const NOW = new Date('2026-12-03T00:00:00Z');

describe('generateScript', () => {
  it('produces a valid script for the Suzlon onboarding with no issues', () => {
    const { sql, issues, rowCounts } = generateScript(suzlonData(), { now: NOW });

    expect(issues).toEqual([]);
    expect(rowCounts).toMatchObject({ customerapps: 1, integrations: 1, companies: 6, selectedtxns: 3, endpoints: 3, configurations: 2, schedules: 3 });
    expect(sql).toContain('\n\nDO $script$\n');
    expect(sql).not.toContain('BEGIN;');
    expect(sql.trimEnd().endsWith('$script$;')).toBe(true);
  });

  it('checks every target sequence before the first insert', () => {
    const { sql } = generateScript(suzlonData(), { now: NOW });
    const check = sql.indexOf('-- Sequence check: run before any insert');

    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(sql.indexOf('INSERT INTO'));
    expect(sql).toContain("('integration.in_customerintegrations', 'customerintid')");
    expect(sql).toContain("('integration.in_schedulefrequency', 'schedulefrequencyid')");
    expect(sql).not.toContain("('integration.in_ftpserverpaths', 'pathid')");
    expect(sql).toContain("FROM 'nextval\\(''([^'']+)''')");
    expect(sql).toContain('PERFORM setval(v_seqcheck_name::regclass, v_seqcheck_max);');
  });

  it('accepts HRMS (integrationtypeid 3) and the bundled application master', () => {
    const data = suzlonData();
    data.tables.customerapps[0].values['applicationid'] = '3';
    data.tables.customerapps[0].values['integrationtypeid'] = '3';
    data.tables.integrations[0].values['applicationid'] = '3';
    data.tables.selectedtxns.forEach((r) => (r.values['integrationtypeid'] = '3'));
    const { issues } = generateScript(data, { now: NOW });

    expect(issues).toEqual([]);
    expect(MASTER_DATA.applications.find((a) => a.id === 3)).toMatchObject({ applicationcode: 'WD', integrationtypeid: 3 });
    expect(MASTER_DATA.transactiontypes.filter((t) => t['integrationtypeid'] === 3).length).toBeGreaterThan(0);

    data.tables.customerapps[0].values['integrationtypeid'] = '4';
    expect(generateScript(data, { now: NOW }).issues.map((i) => i.message)).toContain('Must be one of 1, 2, 3');
  });

  it('omits primary keys and links children through RETURNING variables', () => {
    const { sql } = generateScript(suzlonData(), { now: NOW });

    expect(sql).not.toMatch(/\(customerintid, customerid, customername/);
    expect(sql).toContain('RETURNING customerapplicationsid INTO v_app;');
    expect(sql).toContain('RETURNING customerintid INTO v_int;');
    expect(sql).toContain('RETURNING customerintcompanyid INTO v_comp_6;');
    expect(sql).toContain('RETURNING endpointid INTO v_ep_3;');
    // customerapplicationsid of the integration comes from the application insert
    expect(sql).toMatch(/INSERT INTO integration\.in_customerintegrations \([^)]*customerapplicationsid[^)]*\)\nVALUES \([^;]*v_app/);
    // endpoint 1 links to selected transaction 1, company 1 and the existing path id 8
    expect(sql).toMatch(/'AssetClass', 'M', v_txn_1, v_comp_1, 8,/);
  });

  it('inserts parents before children', () => {
    const { sql } = generateScript(suzlonData(), { now: NOW });
    const order = [
      'in_integrationcustomerapplications',
      'in_customerintegrations',
      'in_customerintcompanies',
      'in_selectedtransactiontypes',
      'in_customerendpoints',
      'in_customerfields',
      'in_customerfieldmapping',
      'in_customerwisemasterfieldsmapping',
      'in_customerwise_configurations',
      'in_schedulefrequency',
    ].map((t) => sql.indexOf(`INSERT INTO integration.${t} `));
    expect(order.every((pos) => pos > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('formats literals by column type', () => {
    const { sql } = generateScript(suzlonData(), { now: NOW });

    expect(sql).toContain(`'{"customerID": "$CustomerID$"}'::json`);
    expect(sql).toContain("'08:00:00'::time");
    expect(sql).toContain(`1308, 'prdsuzlonb', 'Suzlon', 1, 1, true, 1, 1`);
    // the qualifier is a double quote and must be passed through unchanged
    expect(sql).toContain(`'~', '"'`);
    // rows of non-referenced tables are grouped into one multi-row insert
    expect(sql.match(/INSERT INTO integration\.in_schedulefrequency/g)?.length).toBe(1);
  });

  it('keeps multi-line values byte for byte', () => {
    const data = suzlonData();
    const key = '-----BEGIN RSA PRIVATE KEY-----\nMIIEogIBAAKCAQEA\n-----END RSA PRIVATE KEY-----';
    data.tables.integrations[0].values['ftpprivatekey'] = key;
    const { sql } = generateScript(data, { now: NOW });

    expect(sql).toContain(quote(key));
  });

  it('escapes single quotes and picks a dollar tag not present in the data', () => {
    const data = suzlonData();
    data.context.customername = "O'Brien $script$ Ltd";
    const { sql, issues } = generateScript(data, { now: NOW });

    expect(issues).toEqual([]);
    expect(quote("O'Brien")).toBe("'O''Brien'");
    expect(sql).toContain("'O''Brien $script$ Ltd'");
    expect(sql).toContain('DO $script1$');
  });

  it('reports missing required values, bad types and broken links', () => {
    const data = suzlonData();
    data.context.customerid = 'abc';
    data.tables.companies[0].values['companycode'] = '';
    data.tables.integrations[0].values['clientpayload'] = '{bad json';
    data.tables.endpoints[0].values['selectedtransactionid'] = '@missing';
    data.tables.configurations[1].values['configid'] = '1';
    const { issues } = generateScript(data, { now: NOW });
    const messages = issues.map((i) => `${i.table ?? 'context'}.${i.column}: ${i.message}`);

    expect(messages).toContain('context.customerid: Customer ID: Must be a whole number');
    expect(messages).toContain('companies.companycode: Required');
    expect(messages).toContain('integrations.clientpayload: Invalid JSON');
    expect(messages).toContain('endpoints.selectedtransactionid: Linked Selected Transaction Types row no longer exists');
    expect(messages.some((m) => m.startsWith("configurations.configid: Duplicate configid '1'"))).toBe(true);
  });

  it('requires the mandatory steps and skips FTP paths for API integrations', () => {
    const data = emptyData();
    data.tables.ftppaths.push({ id: 'p1', values: { pathcode: 'MASTER', directorypath: '/x', companycode: '1000' } });
    const { sql, issues } = generateScript(data, { now: NOW });

    expect(issues.some((i) => i.message === 'Customer Endpoints: at least one row is required')).toBe(true);
    expect(sql).toContain('in_ftpserverpaths: skipped, step does not apply (1 row(s) ignored)');

    data.tables.integrations[0].values['integrationtype'] = 'FTP';
    expect(generateScript(data, { now: NOW }).sql).toContain('INSERT INTO integration.in_ftpserverpaths');
  });
});

describe('table helpers', () => {
  it('offers only the fields of the endpoint master in master field mapping', () => {
    const data = suzlonData();
    const col = TABLE_DEF_MAP.masterfieldmappings.columns.find((c) => c.name === 'sourcemasterfield')!;
    const row = { id: 'm', values: { endpointid: '@ep1' } };
    const names = (data0: typeof data) => MASTER_DATA.masterdatafields.filter(col.lookupScope!(row, data0)!).map((i) => i['mastername']);

    // ep1 is the AssetClass endpoint
    expect(new Set(names(data))).toEqual(new Set(['AssetClass']));

    data.tables.endpoints[0].values['endpointcode'] = 'CostCenter';
    expect(new Set(names(data))).toEqual(new Set(['CostCenter']));
    data.tables.endpoints[0].values['endpointcode'] = 'PlantData';
    expect(new Set(names(data))).toEqual(new Set(['Location']));
    data.tables.endpoints[0].values['endpointcode'] = 'EmployeeMaster';
    expect(new Set(names(data))).toEqual(new Set(['EmployeeMasterAPI']));
    data.tables.integrations[0].values['integrationtype'] = 'FTP';
    expect(new Set(names(data))).toEqual(new Set(['EmployeeMasterFTP']));

    // no endpoint, an existing id or an endpoint without a master leaves the list unfiltered
    data.tables.endpoints[0].values['endpointcode'] = 'Edit';
    expect(col.lookupScope!(row, data)).toBeNull();
    expect(col.lookupScope!({ id: 'm', values: {} }, data)).toBeNull();
    expect(col.lookupScope!({ id: 'm', values: { endpointid: '42' } }, data)).toBeNull();
  });

  it('labels selected transactions by transaction name instead of tcode', () => {
    const data = suzlonData();
    const txn = data.tables.selectedtxns[0];
    const name = MASTER_DATA.transactiontypes.find((t) => String(t.id) === txn.values['transactiontypeid'])!.label;
    const label = TABLE_DEF_MAP.selectedtxns.rowLabel!(txn, 0, data);

    expect(label).toContain(name);
    expect(label).not.toContain(txn.values['tcode']);
    expect(resolvePastedRef('selectedtxns', txn.values['tcode'], data)).toBe(`@${txn.id}`);
  });
});

describe('paste helpers', () => {
  it('parses semicolon separated files and strips a byte order mark', () => {
    expect(parseDelimited('\uFEFFa;b\n1;2\n')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('parses tab separated and quoted comma separated text', () => {
    expect(parseDelimited('a\tb\n1\t2\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseDelimited('a,b\n"x, y","say ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });

  it('resolves pasted link values to wizard rows or existing ids', () => {
    const data = suzlonData();
    expect(resolvePastedRef('companies', '1200', data)).toBe('@comp2');
    expect(resolvePastedRef('endpoints', '#3', data)).toBe('@ep3');
    expect(resolvePastedRef('endpoints', 'Edit', data)).toBe('@ep3');
    expect(resolvePastedRef('endpoints', '999', data)).toBe('999');
  });
});
