// ApplyX popup — universal form autofill.
// Flow: EXTRACT_FIELDS (content) → POST /api/forms/plan → Autofill (APPLY_PLAN)
// → anything unfilled is "Needs you" → user answers → POST /api/forms/learn
// → re-plan → fill. Every answer the user types on a flagged page field is
// learned via the background worker too.
const DEFAULT_BASE = "http://localhost:3000";
const $ = (id) => document.getElementById(id);

let baseUrl = DEFAULT_BASE;
let apiKey = "";
let tabId = null;
let fields = [];
let pageInfo = { url: "", title: "" };
let plan = null;
let failed = new Map();

function serverBase() {
  return (baseUrl || DEFAULT_BASE).replace(/\/+$/, "");
}

function renderEndpoint() {
  $("endpointBtn").textContent = serverBase().replace(/^https?:\/\//, "");
  $("endpointBtn").title = `Server: ${serverBase()} — click to change`;
}

async function loadConfig() {
  try {
    const cfg = await chrome.storage.local.get({ apiBase: DEFAULT_BASE, apiKey: "" });
    baseUrl = String(cfg.apiBase || DEFAULT_BASE);
    apiKey = String(cfg.apiKey || "");
  } catch {
    baseUrl = DEFAULT_BASE;
    apiKey = "";
  }
  renderEndpoint();
}

function openDash(path = "") {
  const key = apiKey ? `?key=${encodeURIComponent(apiKey)}` : "";
  chrome.tabs.create({ url: `${serverBase()}${path}${key}` });
}
$("gear").onclick = () => openDash("/settings");
$("openDash").onclick = (e) => { e.preventDefault(); openDash(); };

$("endpointBtn").onclick = () => {
  $("cfgBase").value = serverBase();
  $("cfgKey").value = apiKey;
  $("cfgMsg").textContent = "";
  $("cfgCard").style.display = "block";
};
$("cfgCancel").onclick = () => { $("cfgCard").style.display = "none"; };
$("cfgSave").onclick = async () => {
  baseUrl = $("cfgBase").value.trim() || DEFAULT_BASE;
  apiKey = $("cfgKey").value.trim();
  try {
    await chrome.storage.local.set({ apiBase: baseUrl, apiKey });
  } catch { /* storage unavailable in tests */ }
  renderEndpoint();
  $("cfgMsg").textContent = "Saved — reconnecting…";
  await loadPlan();
  if ($("cfgMsg").textContent === "Saved — reconnecting…") $("cfgMsg").textContent = "Saved.";
};

async function api(path, body) {
  const headers = {
    ...(body ? { "content-type": "application/json" } : {}),
    ...(apiKey ? { "x-applyx-key": apiKey } : {}),
  };
  const r = await fetch(`${serverBase()}/api${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error("Unauthorized — add the API key under server settings (click the endpoint in the footer).");
  if (!r.ok || d.ok === false) throw new Error(d.error || `dashboard error ${r.status}`);
  return d;
}

async function sendToTab(msg) {
  return chrome.tabs.sendMessage(tabId, msg);
}

function updateCost(ai) {
  if (!ai) return;
  $("cost").textContent = ai.used
    ? `AI: ${ai.calls} call${ai.calls > 1 ? "s" : ""} · ${ai.provider}`
    : "0 AI calls · deterministic";
}

function setVerdict(html, cls = "muted") {
  $("verdict").innerHTML = `<span class="${cls}">${html}</span>`;
}

function needsItems() {
  if (!plan) return [];
  return plan.items.filter((it) => it.source === "manual" || it.value === null || failed.has(it.id));
}

function render() {
  const c = plan.counts;
  const needs = needsItems();
  const needsReal = needs.filter((it) => it.source !== "manual").length;
  const ch = [];
  ch.push(`<span class="chip auto">${c.auto} ready</span>`);
  if (needsReal > 0) ch.push(`<span class="chip need">${needsReal} needs you</span>`);
  if (c.manual) ch.push(`<span class="chip manual">${c.manual} manual</span>`);
  $("chips").innerHTML = ch.join("");

  const fillable = plan.items.filter((it) => it.value !== null && it.source !== "manual");
  const cta = $("cta");
  cta.disabled = fillable.length === 0;
  cta.className = "";
  cta.textContent = fillable.length > 0 ? `Autofill ${fillable.length} field${fillable.length > 1 ? "s" : ""}` : "Nothing to autofill yet";

  renderNeeds(needs);
}

function renderNeeds(needs) {
  const card = $("needCard"), body = $("needBody");
  if (needs.length === 0) { card.style.display = "none"; return; }
  card.style.display = "block";
  $("needCount").textContent = `${needs.length} field${needs.length > 1 ? "s" : ""}`;
  body.innerHTML = "";
  for (const it of needs) {
    if (it.source === "manual") {
      body.insertAdjacentHTML("beforeend", `<div class="manual">${esc(it.label)} — ${esc(it.reason || "attach manually")}</div>`);
      continue;
    }
    const tag = it.source === "sensitive" ? "SENSITIVE · NEVER GUESSED" : it.missingProfile ? `PROFILE GAP · ${it.semanticKey || ""}` : failed.has(it.id) ? `COULD NOT FILL${failed.get(it.id) ? " · " + failed.get(it.id) : ""}` : "NOT RECOGNIZED YET";
    const kind = it.kind;
    const safeLabel = esc(it.label);
    body.insertAdjacentHTML(
      "beforeend",
      `<label><span class="tag">${esc(tag)}</span><span>${safeLabel}</span><input data-id="${esc(it.id)}" placeholder="${it.source === "sensitive" ? "Answer once — stored as approved answer" : "Type your answer"}" ${kind === "checkbox" ? 'placeholder="Yes / No"' : ""} /></label>`
    );
  }
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function loadPlan() {
  setVerdict("Reading form…");
  try {
    const ext = await sendToTab({ type: "EXTRACT_FIELDS" });
    fields = ext?.fields ?? [];
    pageInfo = { url: ext?.url ?? "", title: ext?.title ?? "" };
    if (fields.length === 0) {
      $("formTitle").textContent = "No form fields found here";
      $("formMeta").textContent = "Open a page with a form, then click the ApplyX icon again.";
      $("chips").innerHTML = "";
      $("cta").disabled = true;
      $("cta").textContent = "Nothing to autofill";
      $("needCard").style.display = "none";
      setVerdict("Nothing on this page looks like a form field (inputs, selects, textareas).");
      return;
    }
    $("formTitle").textContent = ext.title || "Untitled page";
    $("formMeta").textContent = `${fields.length} field${fields.length > 1 ? "s" : ""} found · ${new URL(ext.url).hostname}`;
    const planResp = await api("/forms/plan", { url: ext.url, title: ext.title, fields });
    plan = planResp.plan;
    updateCost(planResp.ai);
    failed.clear();
    render();
    setVerdict("Review the fields above, then <b>Autofill</b>. I only fill fields I can answer from your profile or approved answers.");
  } catch (e) {
    const raw = String(e?.message || e);
    const msg = /Receiving end does not exist|Could not establish connection/i.test(raw)
      ? "Reload this page (Ctrl+R), then click ApplyX again — the page was open before the extension was installed/reloaded."
      : /Cannot access a chrome|chrome:\/\//i.test(raw)
        ? "Chrome blocks extensions on this page. Open a normal website (http/https) and try again."
        : /Failed to fetch|NetworkError|Load failed|ERR_CONNECTION_REFUSED/i.test(raw)
          ? `Could not reach the server at ${esc(serverBase())} — if local, run <code>npm run dev</code>; if hosted, set the URL via the endpoint in the footer. (${esc(raw)})`
          : `Could not analyze this form: ${esc(raw)}`;
    $("formTitle").textContent = "Couldn't read this page";
    $("formMeta").textContent = "";
    $("chips").innerHTML = "";
    $("cta").disabled = true;
    $("cta").textContent = "Nothing to autofill";
    setVerdict(msg, "err");
  }
}

async function autofill() {
  if (!plan) return;
  const items = plan.items.filter((it) => it.value !== null && it.source !== "manual");
  if (items.length === 0) return;
  const cta = $("cta");
  cta.disabled = true;
  cta.textContent = "Filling…";
  try {
    const res = await sendToTab({ type: "APPLY_PLAN", items });
    const results = res?.results ?? {};
    failed.set && failed.clear();
    for (const it of items) {
      const r = results[it.id];
      if (r && !r.ok) failed.set(it.id, r.reason || "could not fill");
    }
    const okCount = items.filter((it) => results[it.id]?.ok).length;
    render();
    const needs = needsItems();
    setVerdict(
      needs.length === 0
        ? `<span class="ok">✓ Filled ${okCount} field${okCount > 1 ? "s" : ""}. Nothing else needed on this form.</span>`
        : `✓ Filled ${okCount} field${okCount > 1 ? "s" : ""}. <b>${needs.length}</b> still need${needs.length === 1 ? "s" : ""} you — fill ${needs.length === 1 ? "it" : "them"} below and I'll remember.`
    );
  } catch (e) {
    setVerdict(`Fill failed: ${esc(String(e?.message || e))}`, "err");
    render();
  }
}

async function saveAndFill() {
  const msg = $("needMsg");
  const body = $("needBody");
  const entries = [];
  body.querySelectorAll("input[data-id]").forEach((inp) => {
    const v = inp.value.trim();
    if (!v) return;
    const item = plan.items.find((i) => i.id === inp.dataset.id);
    if (item) entries.push({ item, value: v });
  });
  if (entries.length === 0) { msg.textContent = "Type at least one answer first."; return; }
  $("needSave").disabled = true;
  msg.textContent = "Saving your answers…";
  let saved = 0;
  try {
    for (const { item, value } of entries) {
      await api("/forms/learn", { label: item.label, value, semanticKey: item.semanticKey ?? null, kind: item.kind, url: pageInfo.url });
      saved++;
    }
    msg.textContent = `Saved ${saved} answer${saved > 1 ? "s" : ""}. Re-checking the form…`;
    // Re-plan with the same fields (values now come from profile / answer bank).
    const replan = await api("/forms/plan", { url: pageInfo.url, title: pageInfo.title, fields });
    plan = replan.plan;
    updateCost(replan.ai);
    failed.clear();
    render();
    const items = plan.items.filter((it) => it.value !== null && it.source !== "manual");
    const res = await sendToTab({ type: "APPLY_PLAN", items });
    const results = res?.results ?? {};
    const still = [];
    for (const [id, r] of Object.entries(results)) if (!r.ok) { failed.set(id, r.reason || "could not fill"); still.push(id); }
    render();
    const remaining = needsItems();
    msg.textContent = "";
    setVerdict(
      remaining.length === 0
        ? `<span class="ok">✓ Learned ${saved} answer${saved > 1 ? "s" : ""} and filled the form. Next time it fills itself.</span>`
        : `Learned ${saved}. ${remaining.length} field${remaining.length > 1 ? "s" : ""} still need${remaining.length === 1 ? "s" : ""} you.`
    );
  } catch (e) {
    msg.textContent = `Could not save: ${String(e?.message || e)}`;
  } finally {
    $("needSave").disabled = false;
  }
}

$("cta").onclick = autofill;
$("needSave").onclick = saveAndFill;

(async function init() {
  try {
    await loadConfig();
    // Debug/test seam: popup.html?tabId=123 drives a specific tab.
    // Real action-popup URLs have no query string.
    const forced = new URLSearchParams(location.search).get("tabId");
    if (forced) {
      tabId = Number(forced);
    } else {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tab.id;
    }
    await loadPlan();
  } catch (e) {
    setVerdict(`Couldn't connect to this tab: ${esc(String(e?.message || e))}`, "err");
  }
  // Re-read if the user comes back to the popup after editing the page.
  window.addEventListener("focus", () => { if (tabId && fields.length === 0) loadPlan(); });
})();
