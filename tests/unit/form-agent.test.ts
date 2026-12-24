import { describe, expect, it } from "vitest";
import { planFormSmart } from "@/agents/form-agent";
import type { AIProvider, AIRole } from "@/lib/ai/provider";
import type { AnswerEntry } from "@/agents/answer-matcher";
import type { ExtractedField } from "@/lib/forms/match";

class FakeProvider implements AIProvider {
  readonly name = "fake";
  readonly available = true;
  calls: Array<{ role: AIRole; system: string; user: string }> = [];
  constructor(private reply: unknown) {}
  async completeJSON<T>(role: AIRole, system: string, user: string): Promise<T> {
    this.calls.push({ role, system, user });
    return this.reply as T;
  }
}

const F = (id: string, label: string, extra: Partial<ExtractedField> = {}): ExtractedField => ({ id, kind: "text", label, ...extra });
const PROFILE = { firstName: "Ada", email: "ada@example.com", phone: "999888777", city: "London" };
const BANK: AnswerEntry[] = [];

describe("FormAgent — deterministic first, AI only when needed", () => {
  it("makes zero AI calls when every field is deterministic", async () => {
    const fake = new FakeProvider({ items: [] });
    const { plan, ai } = await planFormSmart(
      [F("a", "First name"), F("b", "Email address"), F("c", "Last name")], // lastName = recognized gap, not ambiguous
      PROFILE, BANK, fake
    );
    expect(ai.used).toBe(false);
    expect(ai.calls).toBe(0);
    expect(fake.calls.length).toBe(0);
    expect(plan.items.find((i) => i.id === "a")).toMatchObject({ source: "profile", value: "Ada" });
    expect(plan.items.find((i) => i.id === "c")).toMatchObject({ source: "unknown", missingProfile: true });
  });

  it("classifies an unrecognized label into a catalog key (value still only from trusted store)", async () => {
    const fake = new FakeProvider({ items: [{ id: "a", canonicalKey: "phone", confidence: 0.91, reason: "asks for contact number" }] });
    const { plan, ai } = await planFormSmart([F("a", "Applicant's contact digits")], PROFILE, BANK, fake);
    expect(ai.used).toBe(true);
    expect(ai.calls).toBe(1);
    expect(ai.interpreted).toBe(1);
    // Value comes from PROFILE (the model only supplied the key).
    expect(plan.items[0]).toMatchObject({ semanticKey: "phone", value: "999888777", source: "profile" });
    expect(plan.items[0].reason).toMatch(/AI-classified/);
  });

  it("classifies a label whose key has no stored value → needs-you, never invented", async () => {
    const fake = new FakeProvider({ items: [{ id: "a", canonicalKey: "salary", confidence: 0.9, reason: "pay expectation" }] });
    const { plan } = await planFormSmart([F("a", "Remuneration expected")], PROFILE, BANK, fake);
    expect(plan.items[0]).toMatchObject({ semanticKey: "salary", value: null, source: "unknown", missingProfile: true });
  });

  it("sensitive keys stay bank-only even when AI classifies them", async () => {
    const fake = new FakeProvider({ items: [{ id: "a", canonicalKey: "gender", confidence: 0.92, reason: "asks gender" }] });
    const { plan } = await planFormSmart([F("a", "How do you identify?")], PROFILE, BANK, fake);
    expect(plan.items[0]).toMatchObject({ semanticKey: "gender", source: "sensitive", value: null });
  });

  it("re-applies the other-person guard AFTER the model (AI cannot leak your phone to emergency contact)", async () => {
    const fake = new FakeProvider({ items: [{ id: "a", canonicalKey: "phone", confidence: 0.99, reason: "phone" }] });
    const { plan } = await planFormSmart([F("a", "Emergency contact phone")], PROFILE, BANK, fake);
    expect(plan.items[0]).toMatchObject({ semanticKey: null, value: null, source: "unknown" });
  });

  it("ignores keys outside the catalog and extra/unknown ids", async () => {
    const fake = new FakeProvider({
      items: [
        { id: "a", canonicalKey: "madeUpKey", confidence: 0.99, reason: "hallucinated" },
        { id: "zzz", canonicalKey: "phone", confidence: 0.99, reason: "ghost field" },
      ],
    });
    const { plan } = await planFormSmart([F("a", "Applicant's contact digits")], PROFILE, BANK, fake);
    expect(plan.items.length).toBe(1);
    expect(plan.items[0]).toMatchObject({ semanticKey: null, value: null, source: "unknown" });
  });

  it("invalid AI JSON schema → deterministic plan untouched + error recorded", async () => {
    const fake = new FakeProvider({ nonsense: true });
    const fields = [F("a", "Applicant's contact digits"), F("b", "First name")];
    const { plan, ai } = await planFormSmart(fields, PROFILE, BANK, fake);
    const deterministic = await planFormSmart(fields, PROFILE, BANK, null);
    expect(ai.errors.join(" ")).toMatch(/validation/i);
    expect(plan).toEqual(deterministic.plan);
  });

  it("verifies a weak fuzzy match: accept bumps confidence, reject downgrades to needs-you", async () => {
    const field = F("a", "My blog"); // generic 1-word alias → fuzzy portfolio @ 0.88
    const profile = { ...PROFILE, portfolio: "https://ada.example" };
    const base = await planFormSmart([field], profile, BANK, null);
    expect(base.plan.items[0]).toMatchObject({ semanticKey: "portfolio", source: "profile", confidence: 0.88 });

    const accept = await planFormSmart([field], profile, BANK, new FakeProvider({ items: [{ id: "a", canonicalKey: "portfolio", confidence: 0.94, reason: "personal blog link" }] }));
    expect(accept.ai.verified).toBe(1);
    expect(accept.plan.items[0]).toMatchObject({ semanticKey: "portfolio", source: "profile" });
    expect(accept.plan.items[0].reason).toMatch(/AI verified/);
    expect(accept.plan.items[0].confidence).toBeGreaterThanOrEqual(0.94);

    const reject = await planFormSmart([field], profile, BANK, new FakeProvider({ items: [{ id: "a", canonicalKey: null, confidence: 0.7, reason: "unclear" }] }));
    expect(reject.ai.verified).toBe(1);
    expect(reject.plan.items[0]).toMatchObject({ semanticKey: null, value: null, source: "unknown" });
  });

  it("never sends profile values or secrets to the model", async () => {
    const fake = new FakeProvider({ items: [{ id: "a", canonicalKey: null, confidence: 0.2, reason: "unknown" }] });
    const { plan } = await planFormSmart([F("a", "Applicant's favourite cryptographic nonce", { hints: ["nonce"] })], PROFILE, BANK, fake);
    const sent = fake.calls[0].system + "\n" + fake.calls[0].user;
    expect(sent).not.toContain("999888777");
    expect(sent).not.toContain("ada@example.com");
    expect(sent).not.toContain("London");
    expect(fake.calls[0].system).toMatch(/untrusted/i);
    expect(plan.items[0].source).toBe("unknown");
  });
});
