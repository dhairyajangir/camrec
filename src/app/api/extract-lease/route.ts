import { extractLeaseTerms, configuredLlmProvider } from "@/lib/extract/llm";
import { extractPdfPages } from "@/lib/pdf-text";

const MAX_BYTES = 8 * 1024 * 1024;

export async function GET() {
  const provider = configuredLlmProvider();
  return Response.json({
    llmAvailable: provider != null,
    provider: provider ?? "regex",
    note: provider
      ? `Lease clauses will be extracted with ${provider}. Dollar amounts are never computed by a model.`
      : "No LLM API key is configured. CamRec will use the deterministic clause parser.",
  });
}

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Upload a lease PDF in the file field." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "Lease PDF must be 8 MB or smaller." }, { status: 400 });
  }
  const name = file.name.toLowerCase();
  if (!name.endsWith(".pdf")) {
    return Response.json({ error: "Lease uploads must be PDF files." }, { status: 400 });
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pages = await extractPdfPages(bytes);
    const extracted = await extractLeaseTerms(pages);
    return Response.json({
      fileName: file.name,
      pages,
      lease: extracted.lease,
      method: extracted.method,
      warning: extracted.warning,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read the lease PDF.";
    return Response.json({ error: message }, { status: 400 });
  }
}
