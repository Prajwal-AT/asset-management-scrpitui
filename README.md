# Integration Onboarding Script Generator

A step-by-step wizard that builds a PostgreSQL INSERT script for onboarding one customer integration into the `integration` schema. Primary keys come from the database sequences and child rows are linked to their parents through PL/pgSQL variables, so the script runs as one atomic `DO` block.

Before the first insert, the script checks the sequence behind every target table's primary key. If a sequence is not past `MAX(id)` (for example after rows were inserted with explicit ids), it is moved forward with `setval`. Each check is reported as a `NOTICE` in pgAdmin's Messages tab.

## Running it

`npm start` and open `http://localhost:4200/`. No database connection is needed.

### Master tables

Dropdowns are fed by master data bundled into the app, built from the CSV exports in `masters/`:

| File | Lookup |
| --- | --- |
| `in_applications.csv` | applicationid (application master) |
| `in_transactiontypes.csv` | transactiontypeid |
| `in_creationtriggermaster.csv` | creationtriggerid |
| `in_identifiermaster.csv` | identifierid |
| `in_integration_configurations.csv` | configid |
| `in_masterdatafields.csv` | source / target master fields |
| `in_auditabbreviations.csv` | audit abbreviations |

To refresh, replace a CSV with a new pgAdmin export (header row, `NULL` for nulls) and run `npm run masters`, which regenerates `src/app/schema/master-data.ts`.

Integration types are `1 - ERP`, `2 - ITSM` and `3 - HRMS`. Picking an application sets its integration type.

### Optional: existing-customer check

The **Check for existing integrations** button on the Customer step is the only feature that reads the database:

```bash
cd server
npm install
copy .env.example .env   # then set PGHOST / PGDATABASE / PGUSER / PGPASSWORD
cd ..
npm run server           # http://localhost:3000, proxied as /api
```

Every query runs inside a `READ ONLY` transaction; a read-only DB user is still recommended.

## How the wizard works

- **Customer**: `customerid`, `tenantid`, `customername` and the user id entered once are written to every table.
- One step per table, in dependency order (application, integration, companies, FTP paths, selected transaction types, endpoints, fields, mappings, configurations, and optional tables). Table metadata lives in `src/app/schema/table-defs.ts`.
- Link columns (for example an endpoint's company) pick a row from an earlier step or accept an existing database id.
- Grid steps support **Paste rows** from Excel or CSV. The header row holds column names, and link cells accept `#n`, a row label or code, or an id.
- The draft auto-saves in the browser and can be saved to or loaded from a JSON file.
- **Upload file** (Customer Field Mapping, Excluded Asset Classes): add many rows from a `.csv` / `.tsv` file whose first line is column names. Use **CSV template** for the column list. `customerid`, `tenantid` and user columns in the file are ignored, `NULL` cells are blank, and Excel files must be saved as CSV first.
- **Master Field Mapping**: after choosing an endpoint (for example `CostCenter`), the source and target field dropdowns list only that master's fields (`PlantData` uses `Location`, `SubLocation` uses `StorageLocation`, `Employee*` uses the API or FTP employee master).
- Selected transaction types appear by transaction name (not tcode) wherever another step links to them.
- **Review & Export** lists validation problems and lets you copy or download the `.sql` file.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
# asset-management-scrpitui
