import express from 'express';
import { readOnlyQuery } from './db.js';

// Connection failures from pg are AggregateErrors with an empty message.
function describeError(err) {
  if (err?.message) return err.message;
  const inner = err?.errors?.[0];
  if (inner) return `Database connection failed: ${inner.message || inner.code}`;
  return err?.code ? `Database error ${err.code}` : 'Unknown database error';
}

const app = express();

app.get('/api/health', async (_req, res) => {
  try {
    await readOnlyQuery('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false, error: describeError(err) });
  }
});

app.get('/api/customers/check', async (req, res) => {
  const customerid = Number.parseInt(String(req.query.customerid ?? ''), 10);
  const tenantid = String(req.query.tenantid ?? '').trim();
  if (Number.isNaN(customerid) && !tenantid) {
    return res.status(400).json({ error: 'customerid or tenantid is required' });
  }
  const params = [Number.isNaN(customerid) ? null : customerid, tenantid || null];
  try {
    const [integrations, applications] = await Promise.all([
      readOnlyQuery(
        `SELECT customerintid, customerid, customername, tenantid, integrationtype, applicationid, customerapplicationsid
         FROM integration.in_customerintegrations
         WHERE customerid = $1 OR tenantid = $2
         ORDER BY customerintid`,
        params,
      ),
      readOnlyQuery(
        `SELECT customerapplicationsid, customerid, customername, tenantid, integrationtypeid, applicationid, isenabled
         FROM integration.in_integrationcustomerapplications
         WHERE customerid = $1 OR tenantid = $2
         ORDER BY customerapplicationsid`,
        params,
      ),
    ]);
    res.json({ integrations, applications });
  } catch (err) {
    res.status(500).json({ error: describeError(err) });
  }
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`Script UI API listening on http://localhost:${port}`);
});
