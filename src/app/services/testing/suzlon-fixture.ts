import { OUTBOUND_PAYLOAD, TABLE_DEFS, newRowValues } from '../../schema/table-defs';
import { Row, TableKey, WizardData } from '../../schema/types';

/** Suzlon (customerid 1308) onboarding rebuilt from the exported CSV rows. */
export function suzlonData(): WizardData {
  const tables = Object.fromEntries(TABLE_DEFS.map((d) => [d.key, [] as Row[]])) as Record<TableKey, Row[]>;
  const defaults = (key: TableKey) => newRowValues(TABLE_DEFS.find((d) => d.key === key)!);
  const add = (key: TableKey, id: string, values: Record<string, string>) => {
    tables[key].push({ id, values: { ...defaults(key), ...values } });
  };

  add('customerapps', 'app', { integrationtypeid: '1', applicationid: '1', isenabled: 'true' });

  add('integrations', 'int', {
    fiscalyear: '2025',
    wdvyear: '2026',
    wdvperiod: '006',
    clientsecret: '96E427BHDJSIE8966621K121MKN',
    clientapikey: 'FDE78d63-43211-4aVa-m900-f74da435DGB0',
    clientendpoint: 'https://service.assetcues.com/AccessPanelAPI/v1/Login/IntegrationLogin',
    clientpayload: '{"customerID": "$CustomerID$"}',
    applicationid: '1',
    integrationtype: 'API',
    erpclientsecret: '36d4eba7-0c2e-4b56-9433-1360f2cf7028$b7KVXXgENX-gsOLNUKS-Ea2naKkSv3jT8WufLYm0GC0=',
    erpclientid: 'sb-093b71ab-a87e-4b37-8431-f04f56561a17!b71593|it-rt-suzlon-prd-ee61xh8v!b80',
    erptokenurl: 'null',
    ftpsftphost: '65.1.109.71',
    ftpsftpport: '22',
    ftpsftpprotocol: 'SFTP',
    accessapproach: 'U',
    ftpusername: 'sftpuser',
    ftpencryptedpassword: '1RqG07e73Qt2',
    mode: 'S',
  });

  const companies: [string, string][] = [
    ['1497', '1000'],
    ['1505', '1200'],
    ['1508', '1700'],
    ['1507', '1600'],
    ['1504', '1100'],
    ['1506', '1500'],
  ];
  companies.forEach(([companyid, companycode], i) =>
    add('companies', `comp${i + 1}`, { companyid, companycode, fileextension: '.csv', isintegrationactive: 'A', delimeter: '~', qualifier: '"' }),
  );

  const txns: [string, string][] = [
    ['13', 'MS|AC|E'],
    ['1', 'AC|P|E'],
    ['27', 'AE|P|E'],
  ];
  txns.forEach(([transactiontypeid, tcode], i) =>
    add('selectedtxns', `txn${i + 1}`, { transactiontypeid, tcode, integrationtypeid: '1', customerintcompanyid: '@comp1', isenabled: 'true' }),
  );

  const base = 'https://suzlon-prd-ee61xh8v.it-cpi002-rt.cfapps.ap10.hana.ondemand.com/http/restapi';
  add('endpoints', 'ep1', {
    endpointcode: 'AssetClass',
    endpointtype: 'M',
    endpoint: `${base}/s4Out`,
    assetcuesendpoint: 'https://service.assetcues.com/MasterAPI/V1/AssetClasses/Import',
    pathid: '8',
    payload: '{\n    "Scope": "AssetClass",\n    "Language": "E"\n}',
    authenticationtype: 'Basic',
    selectedtransactionid: '@txn1',
    customerintcompanyid: '@comp1',
  });
  add('endpoints', 'ep2', {
    endpointcode: 'AssetswithValue',
    endpointtype: 'I',
    endpoint: `${base}/s4Out`,
    assetcuesendpoint: 'https://service.assetcues.com/AssetsAPI/V1/AssetsInBound/importasset',
    pathid: '8',
    authenticationtype: 'Basic',
    authheaderformat: '7000',
    selectedtransactionid: '@txn2',
    customerintcompanyid: '@comp1',
  });
  add('endpoints', 'ep3', {
    endpointcode: 'Edit',
    endpointtype: 'O',
    endpoint: `${base}/s4In/changeAsset`,
    assetcuesendpoint: 'https://service.assetcues.com/AssetsAPI/v1/OutboundStaging/outbounddata',
    pathid: '9',
    payload: OUTBOUND_PAYLOAD,
    description: 'https://service.assetcues.com/AssetsAPI/V1/OutboundStaging/UpdateStatus',
    authenticationtype: 'Basic',
    selectedtransactionid: '@txn3',
    customerintcompanyid: '@comp1',
  });

  add('customerfields', 'cf1', { applicationfieldid: '4', applicablefor: 'I', customerintcompanyid: '@comp1' });
  add('fieldmappings', 'fm1', { endpointid: '@ep2', customerfieldid: '@cf1', customerintcompanyid: '@comp1', fieldcode: 'Asset', standardfieldid: '5', dbcolumn: 'assetnumber', sequence: '0' });
  add('fieldmappings', 'fm2', { endpointid: '@ep2', customerfieldid: '@cf1', customerintcompanyid: '@comp1', fieldcode: 'AcquisitionCost', standardfieldid: '43', dbcolumn: 'cost', sequence: '0' });

  add('masterfieldmappings', 'mfm1', { sourcemasterfield: 'Anlkl', targetmasterfield: 'assetclasscode', integrationtypeid: '1', selectedtransactionid: '@txn1', endpointid: '@ep1' });

  add('configurations', 'cfg1', { configid: '1', configvalue: 'false' });
  add('configurations', 'cfg2', { configid: '2', configvalue: 'true' });

  (['M', 'I', 'O'] as const).forEach((endpointtype, i) =>
    add('schedules', `sch${i + 1}`, { endpointtype, integrationtypeid: '1', frequency: '1440', starttime: '08:00:00', endtime: '06:00:00', selecteddays: '127', param: '{"key": "value"}' }),
  );

  return {
    context: { customerid: '1308', tenantid: 'prdsuzlonb', customername: 'Suzlon', userid: '1' },
    tables,
  };
}
