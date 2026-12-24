import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { planFormSmart } from "@/agents/form-agent";
import { getAIProvider } from "@/lib/ai/provider";

export const dynamic = "force-dynamic";

const ExtractedFieldSchema = z.object({
  id: z.string().max(80),
  kind: z.enum(["text", "email", "tel", "number", "date", "url", "textarea", "select", "radio", "checkbox", "file", "contenteditable", "unknown"]),
  label: z.string().max(400).default(""),
  hints: z.array(z.string().max(300)).max(8).optional(),
  name: z.string().max(200).optional(),
  placeholder: z.string().max(300).optional(),
  autocomplete: z.string().max(120).optional(),
  required: z.boolean().optional(),
  options: z.array(z.object({ value: z.string().max(300), label: z.string().max(300) })).max(200).optional(),
  currentValue: z.string().max(500).optional(),
  maxLength: z.number().int().optional(),
});

const Body = z.object({
  url: z.string().max(2000).optional(),
  title: z.string().max(300).optional(),
  fields: z.array(ExtractedFieldSchema).max(300),
});

// POST fields extracted by the extension → semantic plan.
// Deterministic first; AI only for ambiguous labels / weak matches.
export async function POST(req: Request) {
  try {
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid fields payload" }, { status: 400 });
    const store = await getStore();
    const [profile, answers] = await Promise.all([store.getProfile(), store.listAnswers()]);
    const bank = answers.map((a) => ({ pattern: a.pattern, answer: a.answer, category: a.category as "FACTUAL", approved: a.approved }));
    const { plan, ai } = await planFormSmart(parsed.data.fields, profile, bank, getAIProvider());
    return NextResponse.json({ ok: true, url: parsed.data.url ?? "", title: parsed.data.title ?? "", plan, ai });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "plan failed" }, { status: 500 });
  }
}
