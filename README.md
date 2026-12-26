# CamRec

CamRec is a pay-per-building CAM (Common Area Maintenance) reconciliation app for small commercial landlords, property managers, and property bookkeepers.

## What it does

1. Set the building, rentable square footage, reconciliation period, and actual average occupancy.
2. Upload tenant lease PDFs. CamRec extracts CAM terms with page and clause citations for human sign-off.
3. Upload a QuickBooks P&L / GL CSV and a tenant estimated-payments CSV.
4. Run a deterministic true-up and download an Excel workbook with live formulas plus per-tenant PDF statements.

A language model may propose lease parameters when `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `DEEPSEEK_API_KEY` is configured. If no key is present, CamRec uses a deterministic clause parser. **No model ever computes a dollar amount.**

## Run locally

```bash
npm install
npm run generate:samples
npm test
npm run dev
```

Open the app, click **Load Sample Building**, review and sign off each lease, then run the reconciliation.

## Sample building

Maple Ridge Plaza is a five-tenant retail strip center for FY 2025. Sample lease PDFs, the QuickBooks GL CSV, and the estimated payments CSV are in `public/samples/`.

## Engine

`src/engine/` is pure TypeScript. The calculation order is:

1. Remove tenant exclusions
2. Gross up variable expenses
3. Split controllable and non-controllable CAM
4. Apply the controllable CAM cap
5. Apply the admin fee
6. Apply the base-year or expense-stop deduction, floored at zero
7. Multiply by pro-rata share
8. Prorate by occupied calendar days
9. Subtract estimated payments to get the net true-up
