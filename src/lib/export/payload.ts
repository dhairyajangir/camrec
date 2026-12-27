import type { BuildingSetup, GlLine, LeaseInput } from "@/engine/types";
import type { ExtractedLease } from "@/lib/citations";

export interface ExportTenant {
  lease: LeaseInput;
  citations: ExtractedLease;
  signedOff: boolean;
}

export interface ExportPayload {
  building: BuildingSetup;
  glLines: GlLine[];
  tenants: ExportTenant[];
}

export function assertExportPayload(payload: ExportPayload): void {
  if (!payload?.building || !Array.isArray(payload.glLines) || !Array.isArray(payload.tenants)) {
    throw new Error("Export payload is incomplete.");
  }
  if (payload.tenants.length === 0) {
    throw new Error("At least one tenant is required.");
  }
  if (payload.tenants.some((tenant) => !tenant.signedOff)) {
    throw new Error("Every tenant lease must be signed off before export.");
  }
  if (payload.glLines.length === 0) {
    throw new Error("At least one GL expense line is required.");
  }
}
