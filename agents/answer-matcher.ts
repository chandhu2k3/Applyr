import { z } from "zod";

// §18/§19 — AnswerBankMatcher. Approved answers only; unknown required → BLOCK.

export const AnswerEntrySchema = z.object({
  pattern: z.string(),
  answer: z.string(),
  category: z.enum(["FACTUAL", "LEGAL", "WORK_AUTHORIZATION", "SPONSORSHIP", "PREFERENCE", "SUBJECTIVE"]),
  approved: z.boolean(),
});
export type AnswerEntry = z.infer<typeof AnswerEntrySchema>;

export type AnswerVerdict =
  | { kind: "ANSWERED"; answer: string; entry: AnswerEntry }
  | { kind: "BLOCKED"; reason: string };

// Question↔pattern matching. Shared by the extension planner AND the
// application agent — false positives here are dangerous (a saved "favourite
// dinosaur" answer once matched "What is your gender?" because both share
// "what" + "your"). Rules:
//   - stopwords and generic question words never count as evidence
//   - light stemming + common-prefix tolerance handles authorization/authorized
//   - one-word patterns need that word; two-word need both; longer need 60%
const STOP_WORDS = new Set([
  "a","an","the","and","or","but","if","then","of","to","in","on","at","by","for","with","about","from","into","over","after","before","between","under",
  "is","are","was","were","be","been","being","am","do","does","did","done","have","has","had",
  "i","me","my","mine","you","your","yours","yourself","we","us","our","ours","they","them","their","theirs","he","him","his","she","her","hers","it","its",
  "this","that","these","those","there","here","what","which","who","whom","whose","when","where","why","how",
  "will","would","shall","should","can","could","may","might","must","not","no","yes",
  "please","kindly","tell","enter","provide","specify","give","share","any","all","some","each","every","both","few","many","much","more","most","other","another","such",
  "applicable","optional","required","field","value","details","information","info","following","below","above","let","know","describe","willing","open",
]);

function stemWord(w: string): string {
  let s = w;
  const suffixes = ["ization", "isation", "ation", "ments", "ment", "ships", "ship", "ables", "able", "ibles", "ible", "ings", "ing", "ers", "er", "ies", "ied", "ed", "es", "s", "ly"];
  for (const suf of suffixes) {
    if (s.endsWith(suf) && s.length - suf.length >= 3) { s = s.slice(0, -suf.length); break; }
  }
  if (s.endsWith("e") && s.length > 3) s = s.slice(0, -1);
  return s;
}

export function contentTokens(text: string): string[] {
  const words = text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return Array.from(new Set(words.map(stemWord)));
}

function tokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 5) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  return a.slice(0, 5) === b.slice(0, 5);
}

export function patternMatches(pattern: string, question: string): boolean {
  const p = contentTokens(pattern);
  const q = contentTokens(question);
  if (p.length === 0 || q.length === 0) return false;
  const matched = p.filter((t) => q.some((x) => tokenEq(t, x)));
  if (p.length === 1) return matched.length === 1;
  if (p.length === 2) return matched.length === 2;
  return matched.length >= Math.max(2, Math.ceil(p.length * 0.6));
}

export function matchAnswer(question: string, bank: AnswerEntry[]): AnswerVerdict {
  for (const entry of bank) {
    if (!entry.approved || !entry.answer.trim()) continue; // unapproved OR unanswered seed → never fill
    if (patternMatches(entry.pattern, question)) return { kind: "ANSWERED", answer: entry.answer, entry };
  }
  return { kind: "BLOCKED", reason: `No approved answer for: "${question}" — BLOCKED, never guess.` };
}

const SEMANTIC_TO_PROFILE: Record<string, string[]> = {
  firstName: ["firstName"],
  lastName: ["lastName"],
  email: ["email"],
  phone: ["phone"],
  linkedin: ["linkedin"],
  github: ["github"],
  portfolio: ["portfolio"],
  workAuthorization: ["workAuthorization"],
  sponsorship: ["sponsorship"],
};

export function answerFromProfile(semanticType: string | null, profile: Record<string, string>): AnswerVerdict {
  if (!semanticType) return { kind: "BLOCKED", reason: "Unmapped field — needs AI mapping or user input" };
  const keys = SEMANTIC_TO_PROFILE[semanticType] ?? [];
  for (const k of keys) {
    if (profile[k]) {
      return { kind: "ANSWERED", answer: profile[k], entry: { pattern: semanticType, answer: profile[k], category: "FACTUAL", approved: true } };
    }
  }
  return { kind: "BLOCKED", reason: `No profile fact for "${semanticType}"` };
}
