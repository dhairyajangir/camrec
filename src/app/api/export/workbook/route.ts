import { buildWorkbook } from "@/lib/export/workbook";
import { assertExportPayload, type ExportPayload } from "@/lib/export/payload";

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as ExportPayload;
    assertExportPayload(payload);
    const buffer = await buildWorkbook(payload);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="camrec-reconciliation.xlsx"',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the workbook.";
    return Response.json({ error: message }, { status: 400 });
  }
}
