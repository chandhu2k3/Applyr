// Verifies the unpacked extension loads cleanly in Chromium (manifest + service worker).
import { chromium } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

async function main() {
  const ext = resolve("extension");
  const profile = mkdtempSync(join(tmpdir(), "applyx-ext-"));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
    console.log("SERVICE_WORKER:", sw.url());
    const id = sw.url().split("/")[2];
    console.log("EXTENSION_ID:", id);
    const popup = await context.newPage();
    const errors = [];
    popup.on("pageerror", (e) => errors.push(String(e)));
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.waitForTimeout(800);
    console.log("POPUP_TITLE_BRAND:", await popup.locator("b").first().innerText());
    console.log("POPUP_PAGE_ERRORS:", errors.length ? errors.join(" | ") : "none");
  } finally {
    await context?.close();
  }
}
main().catch((e) => { console.error("EXTENSION_LOAD_FAILED:", e?.message || e); process.exit(1); });
