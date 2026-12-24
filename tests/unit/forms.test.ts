import { describe, expect, it } from "vitest";
import { matchCatalog, planFields, isProfileLearnable, PROFILE_KEYS, type ExtractedField } from "@/lib/forms/match";
import { patternMatches } from "@/agents/answer-matcher";

const BANK = [
  { pattern: "Expected CTC", answer: "12 LPA", category: "PREFERENCE" as const, approved: true },
  { pattern: "gender", answer: "Prefer not to say", category: "LEGAL" as const, approved: true },
];

const F = (id: string, label: string, extra: Partial<ExtractedField> = {}): ExtractedField => ({ id, kind: "text", label, ...extra });

describe("catalog matching is dynamic, not exact-string", () => {
  it("matches punctuation / case / phrasing variants", () => {
    expect(matchCatalog({ label: "E-mail Address" })?.field.key).toBe("email");
    expect(matchCatalog({ label: "Please enter your e-mail address" })?.field.key).toBe("email");
    expect(matchCatalog({ label: "Applicant's Contact Number" })?.field.key).toBe("phone");
    expect(matchCatalog({ label: "Your surname" })?.field.key).toBe("lastName");
    expect(matchCatalog({ label: "Mobile Phone No." })?.field.key).toBe("phone");
    expect(matchCatalog({ label: "LinkedIn profile URL" })?.field.key).toBe("linkedin");
    expect(matchCatalog({ label: "Applicant First Name" })?.field.key).toBe("firstName");
  });
  it("uses autocomplete when the label is opaque", () => {
    expect(matchCatalog({ label: "Field 1", autocomplete: "given-name" })?.field.key).toBe("firstName");
    expect(matchCatalog({ label: "x", autocomplete: "section-a email" })?.field.key).toBe("email");
    expect(matchCatalog({ label: "f", autocomplete: "address-level2" })?.field.key).toBe("city");
  });
  it("uses hints (placeholder/name) when the label is weak", () => {
    expect(matchCatalog({ label: "", hints: ["user_email"] })?.field.key).toBe("email");
    expect(matchCatalog({ label: "Tell us", hints: ["mobile_number"] })?.field.key).toBe("phone");
  });
  it("never maps someone else's details to the candidate", () => {
    expect(matchCatalog({ label: "Emergency contact phone" })).toBeNull();
    expect(matchCatalog({ label: "Reference email address" })).toBeNull();
    expect(matchCatalog({ label: "Reporting manager name" })).toBeNull();
  });
  it("respects context exclusions (job/company vs candidate)", () => {
    expect(matchCatalog({ label: "Company you are applying to" })).toBeNull();
    expect(matchCatalog({ label: "Company website" })).toBeNull();
    expect(matchCatalog({ label: "Current company" })?.field.key).toBe("company");
    expect(matchCatalog({ label: "Current salary" })?.field.key).not.toBe("salary");
  });
});

describe("planFields — profile, bank, needs-you", () => {
  const profile = { firstName: "Ada", email: "ada@example.com", city: "London", experienceYears: "3" };
  const fields: ExtractedField[] = [
    F("f1", "First name"),
    F("f2", "Email address"),
    F("f3", "Current city", { required: true }),
    F("f4", "Expected CTC (LPA)?"),
    F("f5", "What is your gender?", { kind: "select", options: [{ value: "male", label: "Male" }, { value: "pnts", label: "Prefer not to say" }] }),
    F("f6", "Resume / CV", { kind: "file", required: true }),
    F("f7", "Last name"),
    F("f8", "Years of experience"),
    F("f9", "What is your favourite dinosaur?"),
    F("f10", "Emergency contact phone"),
  ];
  const plan = planFields(fields, profile, BANK);

  it("fills profile-backed fields from the profile", () => {
    const it = (id: string) => plan.items.find((x) => x.id === id)!;
    expect(it("f1")).toMatchObject({ semanticKey: "firstName", value: "Ada", source: "profile" });
    expect(it("f2")).toMatchObject({ semanticKey: "email", value: "ada@example.com", source: "profile" });
    expect(it("f3").source).toBe("profile");
    expect(it("f8")).toMatchObject({ semanticKey: "experienceYears", value: "3", source: "profile" });
  });
  it("uses approved answer bank for non-profile canonical fields (salary)", () => {
    const it = plan.items.find((x) => x.id === "f4")!;
    expect(it).toMatchObject({ semanticKey: "salary", value: "12 LPA", source: "answer_bank" });
  });
  it("sensitive fields only use an approved bank answer; otherwise flag", () => {
    const withBank = plan.items.find((x) => x.id === "f5")!;
    expect(withBank).toMatchObject({ source: "answer_bank", value: "Prefer not to say" });
    const noBank = planFields([F("g", "What is your gender?")], profile, []);
    expect(noBank.items[0]).toMatchObject({ semanticKey: "gender", source: "sensitive", value: null });
  });
  it("file inputs are manual, never auto-filled", () => {
    expect(plan.items.find((x) => x.id === "f6")).toMatchObject({ semanticKey: "resume", source: "manual", value: null });
  });
  it("missing profile value → needs-you with semantic key + missingProfile", () => {
    const it = plan.items.find((x) => x.id === "f7")!;
    expect(it).toMatchObject({ semanticKey: "lastName", source: "unknown", value: null, missingProfile: true });
  });
  it("unrecognized + other-person fields → needs-you, nothing guessed", () => {
    expect(plan.items.find((x) => x.id === "f9")).toMatchObject({ semanticKey: null, source: "unknown", value: null });
    expect(plan.items.find((x) => x.id === "f10")).toMatchObject({ value: null, source: "unknown" });
  });
  it("counts add up", () => {
    expect(plan.counts.total).toBe(10);
    expect(plan.counts.auto).toBe(6); // firstName,email,city,experienceYears + salary bank + gender bank
    expect(plan.counts.manual).toBe(1); // resume file
    expect(plan.counts.unknown).toBe(3); // lastName gap + dinosaur + emergency contact
    expect(plan.counts.auto + plan.counts.manual + plan.counts.unknown + plan.counts.sensitive).toBe(10);
  });
});

describe("answer-pattern matching — no false positives on generic words", () => {
  it("does NOT cross-match questions sharing what/your", () => {
    expect(patternMatches("What is your favourite dinosaur?", "What is your gender?")).toBe(false);
    expect(patternMatches("What is your gender?", "What is your favourite dinosaur?")).toBe(false);
    expect(patternMatches("Expected salary", "What is your notice period?")).toBe(false);
    expect(patternMatches("Years of experience", "What is your gender?")).toBe(false);
  });
  it("still matches real paraphrases", () => {
    expect(patternMatches("What is your favourite dinosaur?", "What is your favourite dinosaur?")).toBe(true);
    expect(patternMatches("authorized to work", "Are you legally authorized to work in India?")).toBe(true);
    expect(patternMatches("work authorization", "Are you authorized to work?")).toBe(true);
    expect(patternMatches("require sponsorship", "Will you require visa sponsorship?")).toBe(true);
    expect(patternMatches("Expected CTC", "Expected CTC (LPA)?")).toBe(true);
    expect(patternMatches("willing to relocate", "Are you open to relocation?")).toBe(true);
    expect(patternMatches("gender", "What is your gender?")).toBe(true);
  });
});

describe("learn routing", () => {
  it("core profile fields save to profile; others to answer bank", () => {
    expect(isProfileLearnable("email")).toBe(true);
    expect(isProfileLearnable("city")).toBe(true);
    expect(isProfileLearnable("salary")).toBe(false);
    expect(isProfileLearnable("lastName")).toBe(true);
    expect(isProfileLearnable("ssn")).toBe(false);
    expect(isProfileLearnable(null)).toBe(false);
    expect(PROFILE_KEYS.has("sponsorship")).toBe(true);
  });
});
