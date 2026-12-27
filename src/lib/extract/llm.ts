import { z } from "zod";
import type { ExtractedLease, ExtractionMethod, PdfPageText } from "../citations";
import { extractLeaseWithRegex } from "./regex";

const citationSchema = z.object({
  page: z.number().int().positive(),
  clauseRef: z.string(),
  quote: z.string(),
});

const field = <T extends z.ZodTypeAny>(value: T) =>
  z.object({
    value,
    citation: citationSchema.nullable(),
  });

const extractedLeaseSchema = z.object({
  tenantName: field(z.string()),
  suite: field(z.string()),
  leasedRsf: field(z.number()),
  proRataSharePct: field(z.number().nullable()),
  occupancyStart: field(z.string()),
  occupancyEnd: field(z.string()),
  expenseStructure: field(z.enum(["NNN", "BASE_YEAR", "EXPENSE_STOP"])),
  baseYearAmount: field(z.number().nullable()),
  expenseStopAmount: field(z.number().nullable()),
  expenseStopUnit: field(z.enum(["FIXED", "PER_SF"]).nullable()),
  capMode: field(z.enum(["NONE", "NON_CUMULATIVE", "CUMULATIVE"])),
  capRatePct: field(z.number().nullable()),
  priorYearControllable: field(z.number().nullable()),
  baseYearControllable: field(z.number().nullable()),
  capBaseYear: field(z.number().nullable()),
  exclusions: field(z.array(z.string())),
  grossUpEnabled: field(z.boolean()),
  grossUpThresholdPct: field(z.number()),
  adminFeePct: field(z.number()),
  adminFeeBase: field(z.enum(["ALL_CAM", "CONTROLLABLE_ONLY", "EXCLUDING_TAXES_INSURANCE"])),
});

export function configuredLlmProvider(): ExtractionMethod | null {
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.DEEPSEEK_API_KEY) return "deepseek";
  return null;
}

function pagesPrompt(pages: PdfPageText[]): string {
  return pages
    .map((page) => `--- PAGE ${page.page} ---\n${page.text}`)
    .join("\n\n")
    .slice(0, 80_000);
}

const SYSTEM_PROMPT = `You extract commercial lease CAM terms into JSON. You do not calculate reconciliation amounts.
Return only JSON matching the requested schema.
Every field must include a citation with the exact page number, a clause reference such as "Section 4.03", and a short verbatim quote from that page.
Dates must be YYYY-MM-DD.
Percent fields are numbers: 5 means 5 percent, not 0.05.
proRataSharePct is a percent or null if the lease does not state a share.
If a clause is absent, use a null citation and a conservative default: capMode NONE, grossUpEnabled false, exclusions [], adminFeePct 0.
Do not invent quotes.`;

function schemaHint(): string {
  return `JSON schema keys: tenantName, suite, leasedRsf, proRataSharePct, occupancyStart, occupancyEnd, expenseStructure (NNN|BASE_YEAR|EXPENSE_STOP), baseYearAmount, expenseStopAmount, expenseStopUnit (FIXED|PER_SF|null), capMode (NONE|NON_CUMULATIVE|CUMULATIVE), capRatePct, priorYearControllable, baseYearControllable, capBaseYear, exclusions, grossUpEnabled, grossUpThresholdPct, adminFeePct, adminFeeBase (ALL_CAM|CONTROLLABLE_ONLY|EXCLUDING_TAXES_INSURANCE). Each key is { value, citation: { page, clauseRef, quote } | null }.`;
}

async function callOpenAiCompatible(
  url: string,
  apiKey: string,
  model: string,
  pages: PdfPageText[],
): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `${schemaHint()}\n\n${pagesPrompt(pages)}` },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`LLM request failed with status ${response.status}`);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("LLM response did not include JSON content.");
  return JSON.parse(content);
}

async function callAnthropic(apiKey: string, pages: PdfPageText[]): Promise<unknown> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 4000,
      temperature: 0,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: `${schemaHint()}\n\n${pagesPrompt(pages)}` }],
    }),
  });
  if (!response.ok) {
    throw new Error(`LLM request failed with status ${response.status}`);
  }
  const payload = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = payload.content?.find((block) => block.type === "text")?.text;
  if (!text) throw new Error("LLM response did not include JSON content.");
  const jsonStart = text.indexOf("{");
  const jsonEnd = text.lastIndexOf("}");
  if (jsonStart < 0 || jsonEnd < 0) throw new Error("LLM response was not JSON.");
  return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
}

export async function extractLeaseTerms(pages: PdfPageText[]): Promise<{
  lease: ExtractedLease;
  method: ExtractionMethod;
  warning: string | null;
}> {
  const provider = configuredLlmProvider();
  if (!provider) {
    return { lease: extractLeaseWithRegex(pages), method: "regex", warning: null };
  }

  try {
    let raw: unknown;
    if (provider === "openai") {
      raw = await callOpenAiCompatible(
        "https://api.openai.com/v1/chat/completions",
        process.env.OPENAI_API_KEY as string,
        "gpt-4o-mini",
        pages,
      );
    } else if (provider === "deepseek") {
      raw = await callOpenAiCompatible(
        "https://api.deepseek.com/chat/completions",
        process.env.DEEPSEEK_API_KEY as string,
        "deepseek-chat",
        pages,
      );
    } else {
      raw = await callAnthropic(process.env.ANTHROPIC_API_KEY as string, pages);
    }
    const lease = extractedLeaseSchema.parse(raw) as ExtractedLease;
    return { lease, method: provider, warning: null };
  } catch {
    return {
      lease: extractLeaseWithRegex(pages),
      method: "regex-fallback",
      warning: "The language-model extraction did not return usable lease terms. CamRec used the deterministic clause parser instead.",
    };
  }
}
