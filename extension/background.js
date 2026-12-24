// MV3 service worker — relays learned answers from content scripts to the
// local dashboard. Only this extension's content scripts can message us.
const API = "http://localhost:3000";

chrome.runtime.onInstalled.addListener(() => console.log("ApplyX autofill agent installed"));

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (msg?.type === "APPLY_AGENT_LEARN" && sender.tab) {
    fetch(`${API}/api/forms/learn`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(msg.payload ?? {}),
    })
      .then((r) => r.json())
      .then((d) => send(d))
      .catch((e) => send({ ok: false, error: String(e) }));
    return true; // async response
  }
  return false;
});
