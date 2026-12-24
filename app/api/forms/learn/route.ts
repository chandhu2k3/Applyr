import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { isProfileLearnable, matchCatalog, normalizeText } from "@/lib/forms/match";

export const dynamic = "force-dynamic";

const Body = z.object({
  label: z.string().trim().min(1).max(300),
  value: z.string().trim().min(1).max(2000),
  semanticKey: z.string().max(60).nullable().optional(),
  kind: z.string().max(30).optional(),
  url: z.string().max(2000).optional(),
});

function bankCategory(key: string | null): "FACTUAL" | "LEGAL" | "WORK_AUTHORIZATION" | "SPONSORSHIP" | "PREFERENCE" {
  if (key === "workAuthorization") return "WORK_AUTHORIZATION";
  if (key === "sponsorship") return "SPONSORSHIP";
  if (key === "salary" || key === "noticePeriod" || key === "relocation") return "PREFERENCE";
  if (key === "gender" || key === "dob" || key === "veteran" || key === "disability" || key === "ethnicity" || key === "nationality" || key === "ssn") return "LEGAL";
  return "FACTUAL";
}

// POST one user-given answer → remembered forever.
// - If the field is a core profile field (email, phone, city…) → profile.
// - Anything else (salary, custom questions, sensitive self-descriptions) →
//   approved answer bank entry keyed by the field label.
export async function POST(req: Request) {
  try {
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ ok: false, error: "label and value required" }, { status: 400 });
    const { label, value } = parsed.data;
    const store = await getStore();

    // Resolve meaning: caller-provided key, else classify the label.
    const semanticKey = parsed.data.semanticKey ?? matchCatalog({ label })?.field.key ?? null;

    if (isProfileLearnable(semanticKey)) {
      await store.setProfile({ [semanticKey]: value });
      return NextResponse.json({ ok: true, savedTo: "profile", key: semanticKey });
    }

    // Answer bank: update an existing entry with the same normalized pattern,
    // otherwise add a new approved entry keyed by the label.
    const bank = await store.listAnswers();
    const want = normalizeText(label);
    const existing = bank.find((a) => normalizeText(a.pattern) === want);
    const saved = await store.upsertAnswer({
      ...(existing ? { id: existing.id } : {}),
      pattern: label.slice(0, 200),
      answer: value.slice(0, 2000),
      category: bankCategory(semanticKey),
      approved: true,
    });
    return NextResponse.json({ ok: true, savedTo: "answer_bank", answer: saved, semanticKey });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "learn failed" }, { status: 500 });
  }
}
