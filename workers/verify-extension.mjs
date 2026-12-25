// Real-extension E2E: loads unpacked extension in Chromium, opens the actual
// popup against the generic React form, autofills, answers a "needs you"
// field, verifies learning, then cleans up the test answer.
import { chromium } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

async function main() {
  const ext = resolve("extension");
  const profile = mkdtempSync(join(tmpdir(), "applyx-ext-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
    const id = sw.url().split("/")[2];
    console.log("EXT_ID:", id);

    const formPage = await context.newPage();
    await formPage.goto("http://localhost:3000/mock-forms/generic");
    await formPage.waitForTimeout(700);

    const tabId = await sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((t) => t.url && t.url.includes("mock-forms/generic"))?.id;
    });
    console.log("FORM_TAB_ID:", tabId);
    if (!tabId) throw new Error("could not find form tab");

    const popup = await context.newPage();
    const errors = [];
    popup.on("pageerror", (e) => errors.push(String(e)));
    await popup.goto(`chrome-extension://${id}/popup.html?tabId=${tabId}`);
    await popup.waitForFunction(() => /fields found/i.test(document.getElementById("formMeta")?.textContent ?? "") && (document.getElementById("chips")?.textContent ?? "").trim().length > 0, null, { timeout: 12000 });
    console.log("POPUP_META:", await popup.locator("#formMeta").innerText());
    console.log("CHIPS:", (await popup.locator("#chips").innerText()).replace(/\n/g, " | "));
    console.log("VERDICT_1:", (await popup.locator("#verdict").innerText()).slice(0, 120));

    await popup.locator("#cta").click();
    await popup.waitForFunction(() => /Filled \d+/.test(document.getElementById("verdict")?.textContent ?? ""), null, { timeout: 12000 });
    console.log("VERDICT_2:", (await popup.locator("#verdict").innerText()).slice(0, 160));
    console.log("NEED_COUNT:", await popup.locator("#needCount").innerText());

    const first = await formPage.getByLabel("First name").inputValue();
    const email = await formPage.getByLabel("Email address").inputValue();
    console.log("FORM_VALUES:", JSON.stringify({ firstName: first, email }));

    // Fill the dinosaur field through the popup "Needs you" card, learn + refill.
    const dinoInput = popup.locator("#needBody label", { hasText: /favourite dinosaur/i }).locator("input");
    console.log("DINO_IN_NEEDS:", await dinoInput.count());
    await dinoInput.fill("T-Rex");
    await popup.locator("#needSave").click();
    await popup.waitForFunction(() => /Learned \d+/.test(document.getElementById("verdict")?.textContent ?? ""), null, { timeout: 20000 });
    console.log("VERDICT_3:", (await popup.locator("#verdict").innerText()).slice(0, 180));
    console.log("DINO_ON_FORM:", await formPage.getByLabel(/favourite dinosaur/i).inputValue());

    console.log("POPUP_ERRORS:", errors.length ? errors.join(" | ") : "none");

    // Learn-by-typing path: user edits a flagged field directly on the page →
    // content script → background service worker → /api/forms/learn.
    const about = formPage.getByLabel(/tell us about yourself/i);
    await about.fill("I build things with React.");
    await about.dispatchEvent("change");
    await formPage.waitForTimeout(1500);
    const answersBg = await (await fetch("http://localhost:3000/api/answers")).json();
    const bgLearned = answersBg.answers.find((a) => /tell us about yourself/i.test(a.pattern));
    console.log("BG_LEARNED:", bgLearned ? bgLearned.answer : "MISSING");
    if (bgLearned) await fetch(`http://localhost:3000/api/answers?id=${bgLearned.id}`, { method: "DELETE" });

    // Clean up the popup-learned test answer.
    const answers = await (await fetch("http://localhost:3000/api/answers")).json();
    const dino = answers.answers.find((a) => /dinosaur/i.test(a.pattern));
    if (dino) {
      await fetch(`http://localhost:3000/api/answers?id=${dino.id}`, { method: "DELETE" });
      console.log("CLEANED_TEST_ANSWER:", dino.pattern);
    }
  } finally {
    await context.close();
  }
}
main().catch((e) => { console.error("EXTENSION_E2E_FAILED:", e?.message || e); process.exit(1); });
