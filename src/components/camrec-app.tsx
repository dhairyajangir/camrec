"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { formatPct, formatUsd } from "@/engine/money";
import { reconcileBuilding } from "@/engine/reconcile";
import type { BuildingReconciliation, BuildingSetup, GlLine } from "@/engine/types";
import type { ExtractedField, ExtractedLease, ExtractionMethod, PdfPageText } from "@/lib/citations";
import {
  glLinesFromTable,
  guessGlMapping,
  guessPaymentMapping,
  parseCsv,
  paymentsFromTable,
  type ColumnMapping,
  type TenantPaymentRow,
} from "@/lib/csv";
import type { ExportPayload } from "@/lib/export/payload";
import { leaseInputFromExtracted } from "@/lib/lease-input";
import { matchPayment } from "@/lib/payments";
import { SAMPLE_BUILDING } from "@/lib/sample/maple-ridge";

type Step = "setup" | "leases" | "expenses" | "payments" | "results";

interface TenantDraft {
  id: string;
  fileName: string;
  method: ExtractionMethod;
  warning: string | null;
  pages: PdfPageText[];
  fields: ExtractedLease;
  signedOff: boolean;
}

const STEPS: Array<{ id: Step; label: string }> = [
  { id: "setup", label: "Building" },
  { id: "leases", label: "Leases" },
  { id: "expenses", label: "GL expenses" },
  { id: "payments", label: "Estimates" },
  { id: "results", label: "True-up" },
];

const emptyBuilding: BuildingSetup = {
  name: "",
  address: "",
  totalRsf: 0,
  periodStart: "2025-01-01",
  periodEnd: "2025-12-31",
  actualOccupancyPct: 95,
};

function methodLabel(method: ExtractionMethod): string {
  if (method === "regex") return "Deterministic clause parser";
  if (method === "regex-fallback") return "Deterministic clause parser (LLM fallback)";
  if (method === "openai") return "OpenAI extraction";
  if (method === "anthropic") return "Anthropic extraction";
  return "DeepSeek extraction";
}

async function downloadBlob(response: Response, fallbackName: string) {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? "Download failed.");
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = match?.[1] ?? fallbackName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function CamRecApp() {
  const [step, setStep] = useState<Step>("setup");
  const [building, setBuilding] = useState<BuildingSetup>(emptyBuilding);
  const [tenants, setTenants] = useState<TenantDraft[]>([]);
  const [glLines, setGlLines] = useState<GlLine[]>([]);
  const [glMapping, setGlMapping] = useState<ColumnMapping | null>(null);
  const [payments, setPayments] = useState<TenantPaymentRow[]>([]);
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [extractNote, setExtractNote] = useState("Checking extraction method…");
  const [result, setResult] = useState<BuildingReconciliation | null>(null);
  const [openTenant, setOpenTenant] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/extract-lease")
      .then((response) => response.json())
      .then((payload: { note?: string }) => setExtractNote(payload.note ?? ""))
      .catch(() => setExtractNote("Extraction method could not be confirmed."));
  }, []);

  const allSigned = tenants.length > 0 && tenants.every((tenant) => tenant.signedOff);
  const setupReady =
    building.name.trim().length > 0 &&
    building.totalRsf > 0 &&
    building.periodStart &&
    building.periodEnd &&
    building.actualOccupancyPct > 0;

  const exportPayload: ExportPayload | null = useMemo(() => {
    if (!allSigned || glLines.length === 0) return null;
    return {
      building,
      glLines,
      tenants: tenants.map((tenant) => ({
        signedOff: tenant.signedOff,
        citations: tenant.fields,
        lease: leaseInputFromExtracted(
          tenant.id,
          tenant.fields,
          matchPayment(tenant.fields.tenantName.value, tenant.fields.suite.value, payments),
        ),
      })),
    };
  }, [allSigned, building, glLines, payments, tenants]);

  function updateField<K extends keyof ExtractedLease>(
    tenantId: string,
    key: K,
    value: ExtractedLease[K]["value"],
  ) {
    setTenants((current) =>
      current.map((tenant) =>
        tenant.id === tenantId
          ? {
              ...tenant,
              signedOff: false,
              fields: {
                ...tenant.fields,
                [key]: { ...tenant.fields[key], value },
              },
            }
          : tenant,
      ),
    );
    setResult(null);
  }

  async function extractFiles(files: File[]) {
    setBusy(true);
    setError("");
    try {
      const drafts: TenantDraft[] = [];
      for (const file of files) {
        setStatus(`Extracting ${file.name}…`);
        const form = new FormData();
        form.set("file", file);
        const response = await fetch("/api/extract-lease", { method: "POST", body: form });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? `Could not extract ${file.name}`);
        drafts.push({
          id: `${file.name}-${crypto.randomUUID()}`,
          fileName: file.name,
          method: payload.method,
          warning: payload.warning,
          pages: payload.pages,
          fields: payload.lease,
          signedOff: false,
        });
      }
      setTenants((current) => [...current, ...drafts]);
      setStatus(`Extracted ${drafts.length} lease${drafts.length === 1 ? "" : "s"}. Review citations and sign off.`);
      setStep("leases");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lease extraction failed.");
    } finally {
      setBusy(false);
    }
  }

  async function loadSample() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setStatus("Loading Maple Ridge Plaza sample…");
      setBuilding(SAMPLE_BUILDING);
      const manifest = await fetch("/samples/maple-ridge-building.json").then((r) => r.json());
      const drafts: TenantDraft[] = [];
      for (const fileName of manifest.leases as string[]) {
        setStatus(`Extracting sample lease ${fileName}…`);
        const blob = await fetch(`/samples/leases/${fileName}`).then((r) => r.blob());
        const file = new File([blob], fileName, { type: "application/pdf" });
        const form = new FormData();
        form.set("file", file);
        const response = await fetch("/api/extract-lease", { method: "POST", body: form });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? `Could not extract ${fileName}`);
        drafts.push({
          id: fileName,
          fileName,
          method: payload.method,
          warning: payload.warning,
          pages: payload.pages,
          fields: payload.lease,
          signedOff: false,
        });
      }
      const glText = await fetch("/samples/maple-ridge-gl.csv").then((r) => r.text());
      const glTable = parseCsv(glText);
      const mapping = guessGlMapping(glTable);
      setGlMapping(mapping);
      setGlLines(glLinesFromTable(glTable, mapping));
      const payText = await fetch("/samples/maple-ridge-payments.csv").then((r) => r.text());
      const payTable = parseCsv(payText);
      setPayments(paymentsFromTable(payTable, guessPaymentMapping(payTable)));
      setTenants(drafts);
      setStatus("Sample building loaded. Review each lease citation and sign off before running the true-up.");
      setStep("leases");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the sample building.");
    } finally {
      setBusy(false);
    }
  }

  async function onGlFile(file: File) {
    const text = await file.text();
    const table = parseCsv(text);
    const mapping = guessGlMapping(table);
    setGlMapping(mapping);
    setGlLines(glLinesFromTable(table, mapping));
    setResult(null);
    setStatus(`Loaded ${file.name}. Review controllable, variable, and exclusion tags.`);
  }

  async function onPaymentsFile(file: File) {
    const text = await file.text();
    const table = parseCsv(text);
    setPayments(paymentsFromTable(table, guessPaymentMapping(table)));
    setResult(null);
    setStatus(`Loaded ${file.name}. Confirm estimated payments by tenant.`);
  }

  function runReconciliation() {
    setError("");
    if (!allSigned) {
      setError("Sign off every tenant lease before running reconciliation.");
      return;
    }
    try {
      const leases = tenants.map((tenant) =>
        leaseInputFromExtracted(
          tenant.id,
          tenant.fields,
          matchPayment(tenant.fields.tenantName.value, tenant.fields.suite.value, payments),
        ),
      );
      const next = reconcileBuilding(building, glLines, leases);
      setResult(next);
      setStep("results");
      setStatus("Reconciliation complete. Every figure was computed by the deterministic engine.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reconciliation failed.");
    }
  }

  async function exportWorkbook() {
    if (!exportPayload) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/export/workbook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(exportPayload),
      });
      await downloadBlob(response, "camrec-reconciliation.xlsx");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Workbook export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function exportStatements(tenantId?: string) {
    if (!exportPayload) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/export/statements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...exportPayload, tenantId }),
      });
      await downloadBlob(response, tenantId ? "tenant-statement.pdf" : "camrec-tenant-statements.zip");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Statement export failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6">
      <header className="mb-6 border-b border-line pb-5">
        <p className="text-xs font-semibold tracking-[0.18em] text-forest uppercase">CamRec</p>
        <h1 className="mt-1 font-serif text-3xl tracking-tight text-ink sm:text-4xl">
          CAM reconciliation
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
          Upload leases, sign off cited terms, classify QuickBooks expenses, and produce an auditable
          true-up. A language model may propose lease parameters. Every dollar is computed by the
          deterministic CamRec engine.
        </p>
        <p className="mt-2 text-xs text-muted">{extractNote}</p>
      </header>

      <nav className="mb-6 flex flex-wrap gap-2">
        {STEPS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStep(item.id)}
            className={`rounded-full border px-3 py-1.5 text-sm ${
              step === item.id
                ? "border-forest bg-forest text-white"
                : "border-line bg-card text-ink"
            }`}
          >
            {index + 1}. {item.label}
          </button>
        ))}
      </nav>

      {error ? (
        <div className="mb-4 rounded-lg border border-due/30 bg-[#f8ece8] px-4 py-3 text-sm text-due">
          {error}
        </div>
      ) : null}
      {status ? <p className="mb-4 text-sm text-muted">{status}</p> : null}

      {step === "setup" ? (
        <section className="rounded-2xl border border-line bg-card p-5 shadow-sm">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-serif text-2xl">Building and period</h2>
              <p className="text-sm text-muted">
                Occupancy is the actual average for the period and is used only when a lease enables gross-up.
              </p>
            </div>
            <button
              type="button"
              onClick={loadSample}
              disabled={busy}
              className="rounded-lg bg-forest px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              Load Sample Building
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Building name">
              <input
                className="w-full rounded-md border border-line bg-white px-3 py-2"
                value={building.name}
                onChange={(e) => setBuilding({ ...building, name: e.target.value })}
              />
            </Field>
            <Field label="Total rentable square feet">
              <input
                type="number"
                className="w-full rounded-md border border-line bg-white px-3 py-2"
                value={building.totalRsf || ""}
                onChange={(e) => setBuilding({ ...building, totalRsf: Number(e.target.value) })}
              />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <input
                className="w-full rounded-md border border-line bg-white px-3 py-2"
                value={building.address}
                onChange={(e) => setBuilding({ ...building, address: e.target.value })}
              />
            </Field>
            <Field label="Period start">
              <input
                type="date"
                className="w-full rounded-md border border-line bg-white px-3 py-2"
                value={building.periodStart}
                onChange={(e) => setBuilding({ ...building, periodStart: e.target.value })}
              />
            </Field>
            <Field label="Period end">
              <input
                type="date"
                className="w-full rounded-md border border-line bg-white px-3 py-2"
                value={building.periodEnd}
                onChange={(e) => setBuilding({ ...building, periodEnd: e.target.value })}
              />
            </Field>
            <Field label="Actual average occupancy %">
              <input
                type="number"
                step="0.01"
                className="w-full rounded-md border border-line bg-white px-3 py-2"
                value={building.actualOccupancyPct}
                onChange={(e) =>
                  setBuilding({ ...building, actualOccupancyPct: Number(e.target.value) })
                }
              />
            </Field>
          </div>

          <div className="mt-6 rounded-xl border border-line bg-paper p-4">
            <h3 className="font-semibold">Sample files for a full manual upload</h3>
            <p className="mt-1 text-sm text-muted">
              Maple Ridge Plaza, FY 2025, five retail tenants. Download these files and upload them
              yourself, or use Load Sample Building.
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/leases/harbor-pine-dental-lease.pdf">
                Harbor & Pine lease
              </a>
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/leases/northline-hardware-lease.pdf">
                Northline lease
              </a>
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/leases/saffron-table-lease.pdf">
                Saffron Table lease
              </a>
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/leases/brightpath-tutoring-lease.pdf">
                BrightPath lease
              </a>
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/leases/cedar-oak-outfitters-lease.pdf">
                Cedar & Oak lease
              </a>
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/maple-ridge-gl.csv">
                QuickBooks GL CSV
              </a>
              <a className="rounded-md border border-line bg-white px-3 py-1.5" href="/samples/maple-ridge-payments.csv">
                Estimated payments CSV
              </a>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              disabled={!setupReady}
              onClick={() => setStep("leases")}
              className="rounded-lg border border-forest px-4 py-2 text-sm font-semibold text-forest disabled:opacity-40"
            >
              Continue to leases
            </button>
          </div>
        </section>
      ) : null}

      {step === "leases" ? (
        <section className="space-y-4">
          <div className="rounded-2xl border border-line bg-card p-5">
            <h2 className="font-serif text-2xl">Lease PDFs and sign-off</h2>
            <p className="mt-1 text-sm text-muted">
              Each extracted parameter is shown with its page, clause reference, and verbatim quote.
              Edit anything that does not match the lease, then sign off that tenant.
            </p>
            <label className="mt-4 inline-flex cursor-pointer rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium">
              Upload lease PDFs
              <input
                type="file"
                accept="application/pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length) void extractFiles(files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          {tenants.map((tenant) => (
            <article key={tenant.id} className="rounded-2xl border border-line bg-card p-5">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="font-serif text-xl">
                    {tenant.fields.tenantName.value || tenant.fileName}
                  </h3>
                  <p className="text-xs text-muted">
                    {tenant.fileName} · {methodLabel(tenant.method)} · {tenant.pages.length} pages
                  </p>
                  {tenant.warning ? <p className="mt-1 text-xs text-due">{tenant.warning}</p> : null}
                </div>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={tenant.signedOff}
                    onChange={(e) =>
                      setTenants((current) =>
                        current.map((item) =>
                          item.id === tenant.id ? { ...item, signedOff: e.target.checked } : item,
                        ),
                      )
                    }
                  />
                  I reviewed these terms against the lease
                </label>
              </div>
              <div className="grid gap-3">
                <CitedText
                  label="Tenant name"
                  field={tenant.fields.tenantName}
                  onChange={(value) => updateField(tenant.id, "tenantName", value)}
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <CitedText
                    label="Suite"
                    field={tenant.fields.suite}
                    onChange={(value) => updateField(tenant.id, "suite", value)}
                  />
                  <CitedNumber
                    label="Leased RSF"
                    field={tenant.fields.leasedRsf}
                    onChange={(value) => updateField(tenant.id, "leasedRsf", value ?? 0)}
                  />
                  <CitedNumber
                    label="Pro rata share % (blank = RSF / building)"
                    field={tenant.fields.proRataSharePct}
                    nullable
                    onChange={(value) => updateField(tenant.id, "proRataSharePct", value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <CitedText
                    label="Occupancy start"
                    field={tenant.fields.occupancyStart}
                    onChange={(value) => updateField(tenant.id, "occupancyStart", value)}
                  />
                  <CitedText
                    label="Occupancy end"
                    field={tenant.fields.occupancyEnd}
                    onChange={(value) => updateField(tenant.id, "occupancyEnd", value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <CitedSelect
                    label="Expense structure"
                    field={tenant.fields.expenseStructure}
                    options={["NNN", "BASE_YEAR", "EXPENSE_STOP"]}
                    onChange={(value) =>
                      updateField(tenant.id, "expenseStructure", value as ExtractedLease["expenseStructure"]["value"])
                    }
                  />
                  <CitedNumber
                    label="Base year amount"
                    field={tenant.fields.baseYearAmount}
                    nullable
                    onChange={(value) => updateField(tenant.id, "baseYearAmount", value)}
                  />
                  <CitedNumber
                    label="Expense stop amount"
                    field={tenant.fields.expenseStopAmount}
                    nullable
                    onChange={(value) => updateField(tenant.id, "expenseStopAmount", value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <CitedSelect
                    label="Expense stop unit"
                    field={{
                      value: tenant.fields.expenseStopUnit.value ?? "",
                      citation: tenant.fields.expenseStopUnit.citation,
                    }}
                    options={["", "FIXED", "PER_SF"]}
                    onChange={(value) =>
                      updateField(
                        tenant.id,
                        "expenseStopUnit",
                        value === "" ? null : (value as "FIXED" | "PER_SF"),
                      )
                    }
                  />
                  <CitedSelect
                    label="Cap mode"
                    field={tenant.fields.capMode}
                    options={["NONE", "NON_CUMULATIVE", "CUMULATIVE"]}
                    onChange={(value) =>
                      updateField(tenant.id, "capMode", value as ExtractedLease["capMode"]["value"])
                    }
                  />
                  <CitedNumber
                    label="Cap rate %"
                    field={tenant.fields.capRatePct}
                    nullable
                    onChange={(value) => updateField(tenant.id, "capRatePct", value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <CitedNumber
                    label="Prior year controllable CAM"
                    field={tenant.fields.priorYearControllable}
                    nullable
                    onChange={(value) => updateField(tenant.id, "priorYearControllable", value)}
                  />
                  <CitedNumber
                    label="Base year controllable CAM"
                    field={tenant.fields.baseYearControllable}
                    nullable
                    onChange={(value) => updateField(tenant.id, "baseYearControllable", value)}
                  />
                  <CitedNumber
                    label="Cap base year"
                    field={tenant.fields.capBaseYear}
                    nullable
                    onChange={(value) => updateField(tenant.id, "capBaseYear", value)}
                  />
                </div>
                <CitedText
                  label="Exclusions (semicolon-separated)"
                  field={{
                    value: tenant.fields.exclusions.value.join("; "),
                    citation: tenant.fields.exclusions.citation,
                  }}
                  onChange={(value) =>
                    updateField(
                      tenant.id,
                      "exclusions",
                      value
                        .split(";")
                        .map((item) => item.trim())
                        .filter(Boolean),
                    )
                  }
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <CitedSelect
                    label="Gross-up enabled"
                    field={{
                      value: tenant.fields.grossUpEnabled.value ? "Yes" : "No",
                      citation: tenant.fields.grossUpEnabled.citation,
                    }}
                    options={["Yes", "No"]}
                    onChange={(value) => updateField(tenant.id, "grossUpEnabled", value === "Yes")}
                  />
                  <CitedNumber
                    label="Gross-up threshold %"
                    field={tenant.fields.grossUpThresholdPct}
                    onChange={(value) => updateField(tenant.id, "grossUpThresholdPct", value ?? 95)}
                  />
                  <CitedNumber
                    label="Admin fee %"
                    field={tenant.fields.adminFeePct}
                    onChange={(value) => updateField(tenant.id, "adminFeePct", value ?? 0)}
                  />
                </div>
                <CitedSelect
                  label="Admin fee base"
                  field={tenant.fields.adminFeeBase}
                  options={["ALL_CAM", "CONTROLLABLE_ONLY", "EXCLUDING_TAXES_INSURANCE"]}
                  onChange={(value) =>
                    updateField(tenant.id, "adminFeeBase", value as ExtractedLease["adminFeeBase"]["value"])
                  }
                />
              </div>
            </article>
          ))}

          <div className="flex justify-between">
            <button type="button" className="text-sm text-muted" onClick={() => setStep("setup")}>
              Back
            </button>
            <button
              type="button"
              disabled={tenants.length === 0}
              onClick={() => setStep("expenses")}
              className="rounded-lg border border-forest px-4 py-2 text-sm font-semibold text-forest disabled:opacity-40"
            >
              Continue to GL expenses
            </button>
          </div>
        </section>
      ) : null}

      {step === "expenses" ? (
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-serif text-2xl">QuickBooks P&L / GL</h2>
          <p className="mt-1 text-sm text-muted">
            Column mapping is automatic. Toggle controllable, variable, and category before the true-up.
          </p>
          <label className="mt-4 inline-flex cursor-pointer rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium">
            Upload GL CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onGlFile(file);
                e.target.value = "";
              }}
            />
          </label>
          {glMapping ? (
            <p className="mt-2 text-xs text-muted">
              Mapped account column {glMapping.account + 1}, description column {glMapping.description + 1},
              amount column {glMapping.amount + 1}.
            </p>
          ) : null}
          <div className="mt-4 space-y-3 md:hidden">
            {glLines.map((line) => (
              <div key={line.id} className="rounded-xl border border-line bg-paper p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{line.account}</div>
                    <div className="text-xs text-muted">{line.description}</div>
                  </div>
                  <div className="money text-sm font-semibold">{formatUsd(line.amount)}</div>
                </div>
                <div className="mt-3 flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={line.controllable}
                      onChange={(e) =>
                        setGlLines((current) =>
                          current.map((item) =>
                            item.id === line.id ? { ...item, controllable: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Controllable
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={line.variable}
                      onChange={(e) =>
                        setGlLines((current) =>
                          current.map((item) =>
                            item.id === line.id ? { ...item, variable: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Variable
                  </label>
                </div>
                <input
                  className="mt-3 w-full rounded border border-line bg-white px-2 py-1 text-sm"
                  value={line.category}
                  onChange={(e) =>
                    setGlLines((current) =>
                      current.map((item) =>
                        item.id === line.id
                          ? {
                              ...item,
                              category: e.target.value,
                              exclusionTags: [e.target.value],
                              adminClass: /tax/i.test(e.target.value)
                                ? "TAX"
                                : /insurance/i.test(e.target.value)
                                  ? "INSURANCE"
                                  : "OTHER",
                            }
                          : item,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs tracking-wide text-muted uppercase">
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Controllable</th>
                  <th className="py-2 pr-3">Variable</th>
                  <th className="py-2 pr-3">Category</th>
                </tr>
              </thead>
              <tbody>
                {glLines.map((line) => (
                  <tr key={line.id} className="border-b border-line/70">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{line.account}</div>
                      <div className="text-xs text-muted">{line.description}</div>
                    </td>
                    <td className="money py-2 pr-3">{formatUsd(line.amount)}</td>
                    <td className="py-2 pr-3">
                      <input
                        type="checkbox"
                        checked={line.controllable}
                        onChange={(e) =>
                          setGlLines((current) =>
                            current.map((item) =>
                              item.id === line.id ? { ...item, controllable: e.target.checked } : item,
                            ),
                          )
                        }
                      />
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        type="checkbox"
                        checked={line.variable}
                        onChange={(e) =>
                          setGlLines((current) =>
                            current.map((item) =>
                              item.id === line.id ? { ...item, variable: e.target.checked } : item,
                            ),
                          )
                        }
                      />
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        className="w-44 rounded border border-line px-2 py-1"
                        value={line.category}
                        onChange={(e) =>
                          setGlLines((current) =>
                            current.map((item) =>
                              item.id === line.id
                                ? {
                                    ...item,
                                    category: e.target.value,
                                    exclusionTags: [e.target.value],
                                    adminClass: /tax/i.test(e.target.value)
                                      ? "TAX"
                                      : /insurance/i.test(e.target.value)
                                        ? "INSURANCE"
                                        : "OTHER",
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-5 flex justify-between">
            <button type="button" className="text-sm text-muted" onClick={() => setStep("leases")}>
              Back
            </button>
            <button
              type="button"
              disabled={glLines.length === 0}
              onClick={() => setStep("payments")}
              className="rounded-lg border border-forest px-4 py-2 text-sm font-semibold text-forest disabled:opacity-40"
            >
              Continue to estimates
            </button>
          </div>
        </section>
      ) : null}

      {step === "payments" ? (
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-serif text-2xl">Tenant estimated payments</h2>
          <p className="mt-1 text-sm text-muted">
            Monthly rows are summed by tenant. Edit any amount before reconciliation.
          </p>
          <label className="mt-4 inline-flex cursor-pointer rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium">
            Upload payments CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onPaymentsFile(file);
                e.target.value = "";
              }}
            />
          </label>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs tracking-wide text-muted uppercase">
                  <th className="py-2 pr-3">Tenant</th>
                  <th className="py-2 pr-3">Suite</th>
                  <th className="py-2 pr-3">Estimated CAM paid</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((row) => (
                  <tr key={row.id} className="border-b border-line/70">
                    <td className="py-2 pr-3">{row.tenantName}</td>
                    <td className="py-2 pr-3">{row.suite}</td>
                    <td className="py-2 pr-3">
                      <input
                        type="number"
                        step="0.01"
                        className="w-36 rounded border border-line px-2 py-1"
                        value={row.amount}
                        onChange={(e) =>
                          setPayments((current) =>
                            current.map((item) =>
                              item.id === row.id ? { ...item, amount: Number(e.target.value) } : item,
                            ),
                          )
                        }
                      />
                      <div className="money mt-1 text-xs text-muted">{formatUsd(row.amount)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!allSigned ? (
            <p className="mt-4 text-sm text-due">
              Sign off every tenant on the Leases step before running reconciliation.
            </p>
          ) : null}
          <div className="mt-5 flex justify-between">
            <button type="button" className="text-sm text-muted" onClick={() => setStep("expenses")}>
              Back
            </button>
            <button
              type="button"
              onClick={runReconciliation}
              disabled={!allSigned || glLines.length === 0}
              className="rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Run reconciliation
            </button>
          </div>
        </section>
      ) : null}

      {step === "results" ? (
        <section className="space-y-4">
          <div className="rounded-2xl border border-line bg-card p-5">
            <h2 className="font-serif text-2xl">True-up results</h2>
            {result ? (
              <>
                <p className="mt-1 text-sm text-muted">
                  {result.building.name} · {result.building.periodStart} to {result.building.periodEnd} ·{" "}
                  {result.totalDays} days
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <Stat label="Balances due" value={formatUsd(result.totalBalanceDue)} />
                  <Stat label="Credits due" value={formatUsd(result.totalCreditsDue)} />
                  <Stat label="Net receivable" value={formatUsd(result.netReceivable)} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void exportWorkbook()}
                    className="rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-white"
                  >
                    Download Excel workbook
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportStatements()}
                    className="rounded-lg border border-forest px-4 py-2 text-sm font-semibold text-forest"
                  >
                    Download all tenant PDFs
                  </button>
                </div>
                <div className="mt-5 space-y-3 md:hidden">
                  {result.tenants.map((tenant) => (
                    <div key={tenant.tenantId} className="rounded-xl border border-line bg-paper p-3">
                      <button
                        type="button"
                        className="text-left font-medium text-forest"
                        onClick={() =>
                          setOpenTenant(openTenant === tenant.tenantId ? null : tenant.tenantId)
                        }
                      >
                        {tenant.tenantName}
                      </button>
                      <div className="text-xs text-muted">Suite {tenant.suite}</div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <div className="text-xs text-muted">CAM</div>
                          <div className="money">{formatUsd(tenant.tenantShareAfterProration)}</div>
                        </div>
                        <div>
                          <div className="text-xs text-muted">Paid</div>
                          <div className="money">{formatUsd(tenant.estimatedPayments)}</div>
                        </div>
                      </div>
                      <div className="mt-2 flex items-end justify-between gap-3">
                        <div>
                          <div className="text-xs text-muted">Net true-up</div>
                          <div
                            className={`money text-lg font-semibold ${
                              tenant.netTrueUp < 0 ? "text-credit" : "text-due"
                            }`}
                          >
                            {formatUsd(tenant.netTrueUp)}
                          </div>
                          <div className="text-xs text-muted">
                            {tenant.outcome === "BALANCE_DUE"
                              ? "Balance due"
                              : tenant.outcome === "CREDIT_DUE"
                                ? "Credit due"
                                : "Settled"}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="text-sm text-forest underline"
                          onClick={() => void exportStatements(tenant.tenantId)}
                        >
                          PDF
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-5 hidden overflow-x-auto md:block">
                  <table className="min-w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs tracking-wide text-muted uppercase">
                        <th className="py-2 pr-3">Tenant</th>
                        <th className="py-2 pr-3">Share</th>
                        <th className="py-2 pr-3">CAM</th>
                        <th className="py-2 pr-3">Paid</th>
                        <th className="py-2 pr-3">Net true-up</th>
                        <th className="py-2 pr-3">Statement</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.tenants.map((tenant) => (
                        <tr key={tenant.tenantId} className="border-b border-line/70">
                          <td className="py-2 pr-3">
                            <button
                              type="button"
                              className="font-medium text-forest"
                              onClick={() =>
                                setOpenTenant(openTenant === tenant.tenantId ? null : tenant.tenantId)
                              }
                            >
                              {tenant.tenantName}
                            </button>
                            <div className="text-xs text-muted">Suite {tenant.suite}</div>
                          </td>
                          <td className="money py-2 pr-3">{formatPct(tenant.proRataShare)}</td>
                          <td className="money py-2 pr-3">{formatUsd(tenant.tenantShareAfterProration)}</td>
                          <td className="money py-2 pr-3">{formatUsd(tenant.estimatedPayments)}</td>
                          <td
                            className={`money py-2 pr-3 font-semibold ${
                              tenant.netTrueUp < 0 ? "text-credit" : "text-due"
                            }`}
                          >
                            {formatUsd(tenant.netTrueUp)}
                            <div className="text-xs font-normal">
                              {tenant.outcome === "BALANCE_DUE"
                                ? "Balance due"
                                : tenant.outcome === "CREDIT_DUE"
                                  ? "Credit due"
                                  : "Settled"}
                            </div>
                          </td>
                          <td className="py-2 pr-3">
                            <button
                              type="button"
                              className="text-sm text-forest underline"
                              onClick={() => void exportStatements(tenant.tenantId)}
                            >
                              PDF
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Run reconciliation from the estimates step.</p>
            )}
          </div>

          {result?.tenants
            .filter((tenant) => tenant.tenantId === openTenant)
            .map((tenant) => (
              <article key={tenant.tenantId} className="rounded-2xl border border-line bg-card p-5">
                <h3 className="font-serif text-xl">{tenant.tenantName} audit trail</h3>
                <ol className="mt-3 space-y-2 text-sm">
                  <li>1. Included GL after exclusions: {formatUsd(tenant.includedTotal)}</li>
                  <li>
                    2. Gross-up:{" "}
                    {tenant.grossUpApplied
                      ? `applied at factor ${tenant.grossUpFactor.toFixed(6)} → ${formatUsd(tenant.adjustedTotal)}`
                      : "not applied"}
                  </li>
                  <li>
                    3. Controllable {formatUsd(tenant.controllableActual)} · Non-controllable{" "}
                    {formatUsd(tenant.nonControllable)}
                  </li>
                  <li>
                    4. Cap {tenant.cap.mode}: after cap {formatUsd(tenant.controllableAfterCap)}
                    {tenant.cap.ceiling != null ? ` (ceiling ${formatUsd(tenant.cap.ceiling)})` : ""}
                  </li>
                  <li>
                    5. Admin fee {formatUsd(tenant.adminFee)} on base {formatUsd(tenant.adminFeeBaseAmount)}
                  </li>
                  <li>
                    6. Stop / base-year deduction {formatUsd(tenant.stopDeduction)}. {tenant.stopDeductionNote}
                  </li>
                  <li>7. Pro rata share {formatUsd(tenant.tenantShareBeforeProration)}</li>
                  <li>
                    8. Proration {tenant.occupiedDays}/{tenant.totalDays} →{" "}
                    {formatUsd(tenant.tenantShareAfterProration)}
                  </li>
                  <li>
                    9. Less estimates {formatUsd(tenant.estimatedPayments)} → net{" "}
                    {formatUsd(tenant.netTrueUp)}
                  </li>
                </ol>
              </article>
            ))}
        </section>
      ) : null}
    </div>
  );
}

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-1 block text-muted">{label}</span>
      {children}
    </label>
  );
}

function CitationNote({ field }: { field: ExtractedField<unknown> }) {
  if (!field.citation) {
    return <p className="mt-1 text-xs text-muted">No citation extracted. Confirm this value manually.</p>;
  }
  return (
    <p className="mt-1 text-xs leading-5 text-muted">
      p. {field.citation.page} · {field.citation.clauseRef} · “{field.citation.quote}”
    </p>
  );
}

function CitedText({
  label,
  field,
  onChange,
}: {
  label: string;
  field: ExtractedField<string>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <input
        className="w-full rounded-md border border-line bg-white px-3 py-2"
        value={field.value}
        onChange={(e) => onChange(e.target.value)}
      />
      <CitationNote field={field} />
    </label>
  );
}

function CitedNumber({
  label,
  field,
  onChange,
  nullable = false,
}: {
  label: string;
  field: ExtractedField<number | null>;
  onChange: (value: number | null) => void;
  nullable?: boolean;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <input
        type="number"
        step="any"
        className="w-full rounded-md border border-line bg-white px-3 py-2"
        value={field.value ?? ""}
        onChange={(e) => {
          if (e.target.value === "") onChange(nullable ? null : 0);
          else onChange(Number(e.target.value));
        }}
      />
      <CitationNote field={field} />
    </label>
  );
}

function CitedSelect({
  label,
  field,
  options,
  onChange,
}: {
  label: string;
  field: ExtractedField<string>;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <select
        className="w-full rounded-md border border-line bg-white px-3 py-2"
        value={field.value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((option) => (
          <option key={option || "blank"} value={option}>
            {option || "—"}
          </option>
        ))}
      </select>
      <CitationNote field={field} />
    </label>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper px-4 py-3">
      <div className="text-xs tracking-wide text-muted uppercase">{label}</div>
      <div className="money mt-1 font-serif text-2xl">{value}</div>
    </div>
  );
}
