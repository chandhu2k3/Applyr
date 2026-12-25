// MV3 service worker — relays learned answers from content scripts to the
// configured ApplyX server (default http://localhost:3000, or your hosted
// Vercel URL set via the popup footer endpoint button). Sends the optional
// x-applyx-key header when an API key is configured.
const DEFAULT_BASE = "http://localhost:3000";

chrome.runtime.onInstalled.addListener(() => console.log("ApplyX autofill agent installed"));

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (msg?.type !== "APPLY_AGENT_LEARN" || !sender.tab) return false;
  chrome.storage.local.get({ apiBase: DEFAULT_BASE, apiKey: "" }, ({ apiBase, apiKey }) => {
    const base = String(apiBase || DEFAULT_BASE).replace(/\/+$/, "");
    const headers = { "content-type": "application/json" };
    if (apiKey) headers["x-applyx-key"] = String(apiKey);
    fetch(`${base}/api/forms/learn`, { method: "POST", headers, body: JSON.stringify(msg.payload ?? {}) })
      .then((r) => r.json())
      .then((d) => send(d))
      .catch((e) => send({ ok: false, error: String(e) }));
  });
  return true; // async response
});
