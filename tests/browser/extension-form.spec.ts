import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CONTENT = readFileSync(join(process.cwd(), "extension", "content.js"), "utf8");

type ExField = { id: string; kind: string; label: string; options?: Array<{ value: string; label: string }> };

test("extension engine reads a generic React form, fills it, and React state commits", async ({ page }) => {
  await page.goto("/mock-forms/generic");
  await page.addScriptTag({ content: CONTENT });

  const fields: ExField[] = await page.evaluate(() => (window as unknown as { __applyx: { extractFields: () => { fields: ExField[] } } }).__applyx.extractFields().fields);
  expect(fields.length).toBeGreaterThanOrEqual(14);

  const find = (re: RegExp) => fields.find((f) => re.test(f.label))!;
  // Extraction understands field kinds + group labels from legend/fieldset.
  expect(find(/first name/i).kind).toBe("text");
  expect(find(/email address/i).kind).toBe("email");
  expect(find(/mobile number/i).kind).toBe("tel");
  expect(find(/country/i).kind).toBe("select");
  expect(find(/legally authorized/i).kind).toBe("radio");
  expect(find(/^skills$/i).kind).toBe("checkbox");
  expect(find(/tell us about yourself/i).kind).toBe("textarea");
  expect(find(/graduation year/i).kind).toBe("number");
  expect(find(/resume/i).kind).toBe("file");

  const items = [
    { id: find(/first name/i).id, value: "Test" },
    { id: find(/last name/i).id, value: "Candidate" },
    { id: find(/email address/i).id, value: "ext@example.com" },
    { id: find(/mobile number/i).id, value: "+91 99999 00000" },
    { id: find(/current city/i).id, value: "Hyderabad" },
    { id: find(/country/i).id, value: "India" },
    { id: find(/graduation year/i).id, value: "2027" },
    { id: find(/legally authorized/i).id, value: "Yes", kind: "radio", options: find(/legally authorized/i).options },
    { id: find(/willing to relocate/i).id, value: "Yes" },
    { id: find(/^skills$/i).id, value: "React, Python", kind: "checkbox", options: find(/^skills$/i).options },
    { id: find(/expected ctc/i).id, value: "12 LPA" },
    { id: find(/tell us about yourself/i).id, value: "Built things with React." },
  ];

  const results = await page.evaluate((plan) => (window as unknown as { __applyx: { applyPlan: (p: unknown) => Record<string, { ok: boolean; reason?: string; filledValue?: string }> } }).__applyx.applyPlan(plan), items);
  for (const it of items) expect(results[it.id]?.ok, `${it.id}: ${results[it.id]?.reason ?? ""}`).toBe(true);

  // Native + controlled React inputs both read back.
  await expect(page.getByLabel("First name")).toHaveValue("Test");
  await expect(page.getByLabel("Email address")).toHaveValue("ext@example.com");
  await expect(page.getByLabel("Country")).toHaveValue("India");
  await expect(page.getByLabel("Yes").first()).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "React" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Python" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Node.js" })).not.toBeChecked();
  await expect(page.getByLabel("Tell us about yourself")).toHaveValue("Built things with React.");
  await expect(page.getByLabel("Expected CTC")).toHaveValue("12 LPA");

  // React state actually committed: submit shows the serialized state.
  await page.getByRole("button", { name: /submit application/i }).click();
  await expect(page.getByText(/received your form/i)).toBeVisible();
  const summary = await page.locator("pre").innerText();
  expect(summary).toContain('"first": "Test"');
  expect(summary).toContain('"workAuth": "Yes"');
  expect(summary).toContain('"interests"');
  expect(summary).toContain("React");
  expect(summary).toContain("Python");
});

test("unknown field stays empty, gets flagged, and the user's answer is learned", async ({ page }) => {
  await page.goto("/mock-forms/generic");
  await page.addScriptTag({ content: CONTENT });

  const fields: ExField[] = await page.evaluate(() => (window as unknown as { __applyx: { extractFields: () => { fields: ExField[] } } }).__applyx.extractFields().fields);
  const dino = fields.find((f) => /favourite dinosaur/i.test(f.label))!;
  const first = fields.find((f) => /first name/i.test(f.label))!;
  // Plan fills known field; unknown field is simply not in the fill list.
  await page.evaluate((plan) => (window as unknown as { __applyx: { applyPlan: (p: unknown) => unknown } }).__applyx.applyPlan(plan), [{ id: first.id, value: "Test" }]);

  const dinoInput = page.getByLabel(/favourite dinosaur/i);
  await expect(dinoInput).toHaveValue("");
  const outline = await dinoInput.evaluate((el) => (el as HTMLElement).style.outline);
  expect(outline).toContain("dashed");

  // User answers the flagged field inline → content engine emits a learn payload.
  await dinoInput.fill("T-Rex");
  await dinoInput.dispatchEvent("change");
  const learned = await page.evaluate(() => (window as unknown as { __applyxLastLearn?: { label: string; value: string } }).__applyxLastLearn);
  expect(learned?.label).toMatch(/favourite dinosaur/i);
  expect(learned?.value).toBe("T-Rex");
  const outlineAfter = await dinoInput.evaluate((el) => (el as HTMLElement).style.outline);
  expect(outlineAfter).toContain("solid");
});
