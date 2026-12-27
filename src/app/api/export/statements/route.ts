import { buildAllTenantPdfsZip, buildTenantPdf } from "@/lib/export/statements-zip";
import { assertExportPayload, type ExportPayload } from "@/lib/export/payload";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ExportPayload & { tenantId?: string };
    assertExportPayload(body);
    if (body.tenantId) {
      const pdf = await buildTenantPdf(body, body.tenantId);
      return new Response(Buffer.from(pdf.bytes), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${pdf.fileName}"`,
        },
      });
    }
    const zip = await buildAllTenantPdfsZip(body);
    return new Response(Buffer.from(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="camrec-tenant-statements.zip"',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build tenant statements.";
    return Response.json({ error: message }, { status: 400 });
  }
}
