// Semantic form-field planner. The extension sends raw extracted fields; this
// module decides what each field MEANS and what value (if any) is trusted:
//   1. catalog match (patterns + autocomplete + alias phrases + fuzzy tokens)
//   2. approved answer bank (pattern match)
//   3. otherwise: needs-you (with sensitive / profile-gap / manual flags)
//
// Never guesses. Never exports secrets. Pure functions — easy to test.

import {
  CATALOG, OTHER_PERSON_PATTERNS, EXCLUDE_CONTEXT, SENSITIVE_KEYS, catalogByKey,
  type CatalogField,
} from "./catalog";
import { matchAnswer, type AnswerEntry } from "@/agents/answer-matcher";

export type FieldKind =
  | "text" | "email" | "tel" | "number" | "date" | "url"
  | "textarea" | "select" | "radio" | "checkbox" | "file" | "contenteditable" | "unknown";

export type SelectOption = { value: string; label: string };

export type ExtractedField = {
  id: string;
  kind: FieldKind;
  label: string;
  hints?: string[];
  name?: string;
  placeholder?: string;
  autocomplete?: string;
  required?: boolean;
  options?: SelectOption[];
  currentValue?: string;
  maxLength?: number;
};

export type PlanSource = "profile" | "answer_bank" | "unknown" | "sensitive" | "manual";

export type PlanItem = {
  id: string;
  label: string;
  semanticKey: string | null;
  value: string | null;
  source: PlanSource;
  confidence: number;
  required: boolean;
  kind: FieldKind;
  options?: SelectOption[];
  /** Catalog key exists but the profile has no value for it yet. */
  missingProfile?: boolean;
  reason?: string;
};

export type FormPlan = {
  items: PlanItem[];
  counts: { total: number; auto: number; unknown: number; sensitive: number; manual: number };
};

const STOP = new Set(["your", "the", "a", "an", "of", "for", "to", "please", "enter", "field", "value", "optional", "required", "in", "on", "and", "or", "my", "is", "are", "what", "which"]);

export function normalizeText(s: string): string {
  return (s ?? "")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s: string): string[] {
  return normalizeText(s).split(" ").filter((t) => t.length > 0 && !STOP.has(t));
}

function phraseHit(haystack: string, needle: string): boolean {
  const n = normalizeText(needle);
  if (!n) return false;
  return new RegExp(`(?:^| )${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: |$)`).test(haystack);
}

/** Best catalog match for a single field (label first, then hints). */
export function matchCatalog(field: Pick<ExtractedField, "label" | "hints" | "name" | "placeholder" | "autocomplete">): { field: CatalogField; confidence: number; reason: string } | null {
  const texts = [field.label, ...(field.hints ?? []), field.placeholder ?? "", field.name ?? ""]
    .map((t) => (t ?? "").trim())
    .filter(Boolean);
  const full = texts.join(" | ");
  const fullNorm = normalizeText(full);

  // Someone else's details never become the candidate's.
  if (OTHER_PERSON_PATTERNS.some((re) => re.test(full))) return null;

  // 1. Autocomplete is a browser-standard declaration of the field's meaning.
  const autoTokens = (field.autocomplete ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (autoTokens.length > 0) {
    for (const c of CATALOG) {
      if (c.autocomplete?.some((t) => autoTokens.includes(t))) {
        if (excluded(c.key, full)) continue;
        return { field: c, confidence: 0.99, reason: `autocomplete=${autoTokens.join(" ")}` };
      }
    }
  }

  // 2. Score each catalog field across label + hints; take the best.
  let best: { field: CatalogField; confidence: number; reason: string } | null = null;
  for (const c of CATALOG) {
    if (excluded(c.key, full)) continue;
    const s = scoreCatalog(c, texts);
    if (s && (!best || s.confidence > best.confidence)) best = { field: c, ...s };
  }
  return best && best.confidence >= 0.62 ? best : null;
}

function excluded(key: string, fullText: string): boolean {
  const rules = EXCLUDE_CONTEXT[key];
  return Boolean(rules && rules.some((re) => re.test(fullText)));
}

function scoreCatalog(c: CatalogField, texts: string[]): { confidence: number; reason: string } | null {
  let best: { confidence: number; reason: string } | null = null;
  const consider = (confidence: number, reason: string) => {
    if (!best || confidence > best.confidence) best = { confidence, reason };
  };
  for (const raw of texts) {
    const norm = normalizeText(raw);
    if (!norm) continue;
    // Strong patterns
    if (c.patterns.some((re) => re.test(raw))) consider(0.94, `pattern:${c.key}`);
    // Exact alias equality
    for (const a of c.aliases) {
      const an = normalizeText(a);
      if (!an) continue;
      if (norm === an) consider(0.97, `exact:${a}`);
      // Phrase mention in a longer label (e.g. "Please enter your email address")
      if (an.includes(" ") || an.length >= 5) {
        if (phraseHit(norm, an)) consider(0.9, `phrase:${a}`);
      }
      // Fuzzy token overlap (dynamic understanding beyond exact strings)
      const at = tokens(an);
      const lt = tokens(norm);
      if (at.length > 0 && lt.length > 0) {
        const matched = at.filter((t) => lt.some((x) => x === t || (t.length >= 4 && x.length >= 4 && (x.startsWith(t) || t.startsWith(x)))));
        const ratio = matched.length / at.length;
        // Multi-word aliases need at least two matched words: one shared generic
        // token ("current") is not evidence ("current salary" ≠ "current city").
        const enough = at.length === 1 ? matched.length === 1 : matched.length >= 2;
        if (ratio >= 0.5 && enough) {
          // Single generic words ("first", "last", "name") only count on an exact label.
          const generic = at.length === 1 && at[0].length <= 5 && matched.length === 1;
          if (!generic || lt.length <= 2) {
            const conf = Math.min(0.9, 0.6 + ratio * 0.28);
            consider(conf, `fuzzy:${matched.join("+")}/${an}`);
          }
        }
      }
    }
  }
  return best;
}

function answerBankEntry(label: string, hints: string[] | undefined, bank: AnswerEntry[]): { answer: string; pattern: string } | null {
  const probes = [label, ...(hints ?? [])].filter((t) => (t ?? "").trim().length > 0);
  for (const p of probes) {
    const verdict = matchAnswer(p, bank);
    if (verdict.kind === "ANSWERED") return { answer: verdict.answer, pattern: verdict.entry.pattern };
  }
  return null;
}

type FieldIdentity = Pick<ExtractedField, "label" | "hints" | "placeholder" | "name">;

export function fieldFullText(f: FieldIdentity): string {
  return [f.label ?? "", ...(f.hints ?? []), f.placeholder ?? "", f.name ?? ""].join(" | ");
}

/**
 * Central safety gate for any semantic key → field assignment, including ones
 * proposed by AI: someone else's details are never the candidate's, and
 * context exclusions (target company, current salary…) always win.
 */
export function keyAllowedForField(key: string, f: FieldIdentity): boolean {
  if (!catalogByKey(key)) return false;
  const full = fieldFullText(f);
  if (OTHER_PERSON_PATTERNS.some((re) => re.test(full))) return false;
  const rules = EXCLUDE_CONTEXT[key];
  if (rules && rules.some((re) => re.test(full))) return false;
  return true;
}

function baseFor(f: ExtractedField): Pick<PlanItem, "id" | "label" | "required" | "kind" | "options"> {
  const label = (f.label || f.placeholder || f.name || "(unlabeled field)").trim().slice(0, 240);
  return { id: f.id, label, required: Boolean(f.required), kind: f.kind, ...(f.options ? { options: f.options } : {}) };
}

/**
 * Build the trusted plan item for a catalog key: profile → approved bank →
 * needs-you. Sensitive keys are bank-only; file inputs are manual.
 */
export function buildCatalogPlanItem(
  f: ExtractedField,
  key: string,
  profile: Record<string, string>,
  bank: AnswerEntry[],
  opts: { confidence?: number; reason?: string } = {}
): PlanItem | null {
  const c = catalogByKey(key);
  if (!c) return null;
  const base = baseFor(f);
  const confidence = opts.confidence ?? 0.9;
  const provenance = opts.reason ? `${opts.reason} · ` : "";

  if (f.kind === "file") {
    if (key === "resume" || key === "coverLetter") {
      return { ...base, semanticKey: key, value: null, source: "manual", confidence, reason: "Attach this file yourself for now (auto-upload comes with the job-application flow)." };
    }
    return { ...base, semanticKey: null, value: null, source: "manual", confidence: 0, reason: "File upload — attach manually." };
  }

  const bankHit = answerBankEntry(base.label, f.hints, bank);
  if (SENSITIVE_KEYS.has(key)) {
    if (bankHit) return { ...base, semanticKey: key, value: bankHit.answer, source: "answer_bank", confidence: 0.9, reason: `${provenance}approved bank: ${bankHit.pattern}` };
    return { ...base, semanticKey: key, value: null, source: "sensitive", confidence, reason: "Sensitive — never guessed. Answer once and I'll remember it." };
  }
  const profileValue = (profile[key] ?? "").trim();
  if (profileValue) {
    return { ...base, semanticKey: key, value: profileValue, source: "profile", confidence, reason: `${provenance}${opts.reason ?? `matched ${c.label}`}` };
  }
  if (bankHit) {
    return { ...base, semanticKey: key, value: bankHit.answer, source: "answer_bank", confidence: Math.max(confidence, 0.9), reason: `${provenance}approved bank: ${bankHit.pattern}` };
  }
  return { ...base, semanticKey: key, value: null, source: "unknown", confidence, missingProfile: true, reason: `Recognized as ${c.label}, but your profile has no value yet.` };
}

/** Build one plan item from scratch (catalog → bank → unknown). */
export function buildPlanItem(f: ExtractedField, profile: Record<string, string>, bank: AnswerEntry[]): PlanItem {
  const match = matchCatalog(f);
  if (match) {
    return buildCatalogPlanItem(f, match.field.key, profile, bank, { confidence: match.confidence, reason: match.reason })!;
  }
  const base = baseFor(f);
  if (f.kind === "file") {
    return { ...base, semanticKey: null, value: null, source: "manual", confidence: 0, reason: "File upload — attach manually." };
  }
  const bankHit = answerBankEntry(base.label, f.hints, bank);
  if (bankHit) {
    return { ...base, semanticKey: null, value: bankHit.answer, source: "answer_bank", confidence: 0.85, reason: `approved bank: ${bankHit.pattern}` };
  }
  return { ...base, semanticKey: null, value: null, source: "unknown", confidence: 0, reason: "Not recognized yet — tell me once and I'll remember." };
}

/** Recalculate counts after any plan mutation. */
export function summarizePlan(items: PlanItem[]): FormPlan {
  const counts = { total: items.length, auto: 0, unknown: 0, sensitive: 0, manual: 0 };
  for (const it of items) {
    if (it.value && (it.source === "profile" || it.source === "answer_bank")) counts.auto++;
    else if (it.source === "sensitive") counts.sensitive++;
    else if (it.source === "manual") counts.manual++;
    else counts.unknown++;
  }
  return { items, counts };
}

/** Build the full plan for extracted fields against profile + answer bank. */
export function planFields(fields: ExtractedField[], profile: Record<string, string>, bank: AnswerEntry[]): FormPlan {
  return summarizePlan(fields.map((f) => buildPlanItem(f, profile, bank)));
}

/** Profile keys surfaced in the profile UI — learned values go here. */
export const PROFILE_KEYS = new Set([
  "firstName", "lastName", "email", "phone", "city", "linkedin", "github",
  "portfolio", "workAuthorization", "sponsorship", "skills", "experienceYears",
]);

/** Whether a learned answer may be stored against a profile key. */
export function isProfileLearnable(semanticKey: string | null | undefined): semanticKey is string {
  if (!semanticKey) return false;
  const c = catalogByKey(semanticKey);
  return Boolean(c && PROFILE_KEYS.has(semanticKey) && !c.sensitive && c.category !== "document");
}
