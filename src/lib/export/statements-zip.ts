import JSZip from "jszip";
import { reconcileBuilding } from "@/engine/reconcile";
import { buildTenantStatementPdf } from "./statement-pdf";
import type { ExportPayload } from "./payload";

function fileSafe(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "tenant";
}

export async function buildTenantPdf(
  payload: ExportPayload,
  tenantId: string,
): Promise<{ fileName: string; bytes: Uint8Array }> {
  const reconciliation = reconcileBuilding(
    payload.building,
    payload.glLines,
    payload.tenants.map((tenant) => tenant.lease),
  );
  const index = payload.tenants.findIndex((tenant) => tenant.lease.tenantId === tenantId);
  if (index < 0) throw new Error("Tenant not found.");
  const tenant = payload.tenants[index];
  const bytes = await buildTenantStatementPdf(
    payload.building,
    reconciliation.tenants[index],
    tenant.citations,
  );
  return {
    fileName: `${fileSafe(tenant.lease.tenantName)}-cam-true-up.pdf`,
    bytes,
  };
}

export async function buildAllTenantPdfsZip(payload: ExportPayload): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const tenant of payload.tenants) {
    const pdf = await buildTenantPdf(payload, tenant.lease.tenantId);
    zip.file(pdf.fileName, pdf.bytes);
  }
  return zip.generateAsync({ type: "uint8array" });
}
