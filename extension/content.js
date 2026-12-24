// ApplyX — page-side form engine.
// Reads ANY form: labels, aria, autocomplete, placeholders, radio/checkbox
// groups, selects, textareas, contenteditable. Fills with values supplied by
// the dashboard plan (trusted data only). Flags what it could not fill and
// watches those fields so a user's answer is learned the moment they type it.
(() => {
  const registry = new Map(); // fieldId -> { kind, elements }
  let seq = 0;

  // ---------- text helpers ----------
  function clean(s) {
    return (s ?? "")
      .replace(/[\u200B-\u200F\uFEFF]/g, "")
      .replace(/\s*[\(\[](required|optional|\*)\s*[\)\]]\s*$/i, "")
      .replace(/[*\u26A1\u2022\u00B7\u203C!]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function norm(s) {
    return clean(s).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9+#]+/g, " ").trim();
  }
  function trimLen(s, n) { return (s ?? "").slice(0, n); }

  // ---------- visibility ----------
  function isVisible(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (el.disabled || el.getAttribute("aria-hidden") === "true") return false;
    if (el instanceof HTMLInputElement && el.type === "hidden") return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  // ---------- label discovery ----------
  function textOf(node) {
    if (!node) return "";
    const c = node.cloneNode(true);
    c.querySelectorAll("input,select,textarea,button,option,script,style,svg").forEach((n) => n.remove());
    return (c.textContent || "").replace(/\s+/g, " ").trim();
  }

  function labelFor(el) {
    const parts = [];
    if (el.id) {
      document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => parts.push(textOf(l)));
    }
    const wrap = el.closest("label");
    if (wrap) parts.push(textOf(wrap));
    const aria = el.getAttribute("aria-label");
    if (aria) parts.push(aria);
    const lb = el.getAttribute("aria-labelledby");
    if (lb) lb.split(/\s+/).forEach((id) => { const n = document.getElementById(id); if (n) parts.push(textOf(n)); });
    const fs = el.closest("fieldset");
    if (fs) {
      const legend = fs.querySelector("legend");
      if (legend) parts.push(textOf(legend));
    }
    const roleLabel = el.getAttribute("data-label") || el.getAttribute("title");
    if (roleLabel) parts.push(roleLabel);
    for (const p of parts) {
      const c = clean(p);
      if (c && c.length <= 220) return c;
    }
    return "";
  }

  function hintsFor(el, label) {
    const hints = [];
    if (el.getAttribute("aria-label")) hints.push(el.getAttribute("aria-label"));
    if (el.getAttribute("placeholder")) hints.push(el.getAttribute("placeholder"));
    if (el.getAttribute("name")) hints.push(el.getAttribute("name"));
    if (el.id) hints.push(el.id);
    if (el.getAttribute("autocomplete") && el.getAttribute("autocomplete") !== "off") hints.push(el.getAttribute("autocomplete"));
    return Array.from(new Set(hints.map((h) => clean(h)).filter((h) => h && h !== label))).slice(0, 6);
  }

  function kindOf(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === "select") return "select";
    if (tag === "textarea") return "textarea";
    if (el.isContentEditable) return "contenteditable";
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      if (t === "email") return "email";
      if (t === "tel") return "tel";
      if (t === "number") return "number";
      if (t === "date") return "date";
      if (t === "url") return "url";
      if (t === "file") return "file";
      if (t === "radio") return "radio";
      if (t === "checkbox") return "checkbox";
      if (["password", "search", "text"].includes(t)) return "text";
      return "text";
    }
    return "unknown";
  }

  function isRequired(el) {
    return Boolean(el.required || el.getAttribute("aria-required") === "true");
  }

  function optionLabelFor(el) {
    return labelFor(el) || el.getAttribute("aria-label") || el.value || "";
  }

  // ---------- extraction ----------
  function extractFields() {
    registry.clear();
    seq = 0;
    const nextId = () => `f${++seq}`;
    const out = [];
    const scan = "input,select,textarea,[contenteditable='true'],textarea";
    const els = Array.from(document.querySelectorAll("input,select,textarea,[contenteditable='true']"));
    const seenRadio = new Set();
    const seenCheckGroup = new Set();
    const checkGroupCounts = {};

    // Pre-count checkbox groups by name so we can treat multi-checkbox sets as groups.
    els.forEach((el) => {
      if (el instanceof HTMLInputElement && el.type === "checkbox" && el.name) {
        checkGroupCounts[el.name] = (checkGroupCounts[el.name] || 0) + 1;
      }
    });

    for (const el of els) {
      if (el instanceof HTMLInputElement) {
        const t = (el.getAttribute("type") || "text").toLowerCase();
        if (["hidden", "submit", "button", "reset", "image"].includes(t)) continue;
      }
      if (!isVisible(el)) continue;

      const tag = el.tagName.toLowerCase();
      const type = el instanceof HTMLInputElement ? (el.getAttribute("type") || "text").toLowerCase() : "";

      // Radio groups: one field per name.
      if (type === "radio") {
        const groupKey = el.name || `__radio_${out.length}`;
        if (seenRadio.has(groupKey)) continue;
        seenRadio.add(groupKey);
        const radios = els.filter((x) => x instanceof HTMLInputElement && x.type === "radio" && (x.name || "") === (el.name || "") && isVisible(x));
        if (radios.length === 0) radios.push(el);
        const fieldId = nextId();
        const fs = radios[0].closest("fieldset");
        const legend = clean(fs?.querySelector("legend")?.textContent ?? "") || clean(fs?.getAttribute("aria-label") ?? "");
        const label = legend || clean(el.name || "");
        const options = radios.map((r) => ({ value: r.value, label: (optionLabelFor(r) || r.value).slice(0, 120) }));
        radios.forEach((r) => r.setAttribute("data-applyx-id", fieldId));
        registry.set(fieldId, { kind: "radio", elements: radios, label });
        out.push({ id: fieldId, kind: "radio", label: trimLen(label, 240), hints: hintsFor(el, label), name: trimLen(el.name || "", 120), required: radios.some(isRequired) || Boolean(radios[0].closest("fieldset")?.querySelector("[required]")), options });
        continue;
      }

      // Checkbox groups: same name with 2+ checkboxes → one multi-select field.
      if (type === "checkbox" && el.name && checkGroupCounts[el.name] > 1) {
        if (seenCheckGroup.has(el.name)) continue;
        seenCheckGroup.add(el.name);
        const boxes = els.filter((x) => x instanceof HTMLInputElement && x.type === "checkbox" && x.name === el.name && isVisible(x));
        const fieldId = nextId();
        const fs = boxes[0].closest("fieldset");
        const legend = clean(fs?.querySelector("legend")?.textContent ?? "") || clean(fs?.getAttribute("aria-label") ?? "");
        const label = legend || clean(el.name);
        const options = boxes.map((b) => ({ value: b.value || "on", label: (optionLabelFor(b) || b.value || "on").slice(0, 120) }));
        boxes.forEach((b) => b.setAttribute("data-applyx-id", fieldId));
        registry.set(fieldId, { kind: "checkbox-group", elements: boxes, label });
        out.push({ id: fieldId, kind: "checkbox", label: trimLen(label, 240), hints: hintsFor(el, label), name: trimLen(el.name, 120), required: boxes.some(isRequired), options });
        continue;
      }

      const label = labelFor(el) || clean(el.getAttribute("placeholder") || "") || clean(el.getAttribute("name") || "");
      const fieldId = nextId();
      el.setAttribute("data-applyx-id", fieldId);
      registry.set(fieldId, { kind: "single", elements: [el], label });

      const field = {
        id: fieldId,
        kind: kindOf(el),
        label: trimLen(label, 240),
        hints: hintsFor(el, label),
        name: trimLen(el.getAttribute("name") || "", 120),
        placeholder: trimLen(clean(el.getAttribute("placeholder") || ""), 200),
        autocomplete: trimLen(el.getAttribute("autocomplete") || "", 80),
        required: isRequired(el),
      };
      if (type === "checkbox") field.kind = "checkbox";
      if (tag === "select") {
        field.options = Array.from(el.options)
          .filter((o) => o.value !== "" || clean(o.textContent) !== "")
          .slice(0, 200)
          .map((o) => ({ value: trimLen(o.value, 200), label: trimLen(clean(o.textContent) || o.value, 200) }));
      }
      if (!field.label && field.placeholder) field.label = field.placeholder;
      if (!field.label) field.label = "";
      out.push(field);
    }
    return { url: location.href, title: document.title, fields: out.slice(0, 300) };
  }

  // ---------- value setter (React/Vue-safe) ----------
  function nativeSet(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
  }
  function fire(el, type) {
    el.dispatchEvent(new Event(type, { bubbles: true }));
  }
  function fireInput(el) {
    fire(el, "input");
    fire(el, "change");
  }

  function normalizeOption(s) {
    return norm(s).replace(/\b(yes|true|agree|agreed)\b/g, "yes").replace(/\b(no|false|not|never)\b/g, "no");
  }

  function pickOption(options, value) {
    if (!Array.isArray(options) || options.length === 0) return null;
    const v = norm(value);
    if (!v) return null;
    // 1. exact match on value or label
    let hit = options.find((o) => norm(o.value) === v || norm(o.label) === v);
    if (hit) return hit;
    // 2. contain on label/value
    hit = options.find((o) => {
      const l = norm(o.label), val = norm(o.value);
      return (l && (l.includes(v) || v.includes(l))) || (val && (val.includes(v) || v.includes(val)));
    });
    if (hit) return hit;
    // 3. yes/no semantics (v is free text like "Yes, authorized")
    const yn = /^(yes|y|true|agree|authorized|authorised|eligible|willing|open|ok|okay)\b/i.test(trimLen(value, 30)) ? "yes" : /^(no|n|false|not|unable|unwilling|none|prefer not)\b/i.test(trimLen(value, 30)) ? "no" : null;
    if (yn) {
      hit = options.find((o) => normalizeOption(o.label).split(" ").includes(yn) || normalizeOption(o.value) === yn);
      if (hit) return hit;
    }
    // 4. token overlap
    const vt = v.split(" ").filter((w) => w.length >= 3);
    let best = null, bestScore = 0;
    for (const o of options) {
      const ot = norm(o.label + " " + o.value).split(" ").filter((w) => w.length >= 3);
      const score = vt.filter((w) => ot.some((x) => x === w || x.startsWith(w) || w.startsWith(x))).length;
      if (score > bestScore) { best = o; bestScore = score; }
    }
    return bestScore >= Math.max(1, Math.ceil(vt.length * 0.5)) ? best : null;
  }

  // ---------- filling ----------
  function fillOne(item) {
    const reg = registry.get(item.id) || findByIdFallback(item.id);
    if (!reg) return { ok: false, reason: "Field no longer on the page" };
    if (reg.kind === "radio") {
      const picked = pickOption(reg.elements.map((r) => ({ value: r.value, label: optionLabelFor(r) })), item.value);
      if (!picked) return { ok: false, reason: "No matching choice for: " + item.value };
      const target = reg.elements.find((r) => r.value === picked.value && optionLabelFor(r) === picked.label) || reg.elements.find((r) => r.value === picked.value);
      if (!target) return { ok: false, reason: "Choice not found on page" };
      if (!target.checked) target.click();
      if (!target.checked) { target.checked = true; fireInput(target); }
      return { ok: true, filledValue: picked.label };
    }
    if (reg.kind === "checkbox-group") {
      const wanted = String(item.value).split(/[,;]+/).map((s) => norm(s)).filter(Boolean);
      const pickedOpts = reg.elements.map((b) => ({ el: b, value: b.value || "on", label: optionLabelFor(b) || b.value || "on" }))
        .filter((o) => {
          const l = norm(o.label), vv = norm(o.value);
          return wanted.some((w) => l === w || vv === w || (w.length >= 3 && (l.includes(w) || w.includes(l))));
        });
      if (pickedOpts.length === 0) return { ok: false, reason: "No matching choices for: " + item.value };
      pickedOpts.forEach((o) => { if (!o.el.checked) o.el.click(); });
      return { ok: true, filledValue: pickedOpts.map((o) => o.label).join(", ") };
    }

    const el = reg.elements[0];
    const kind = kindOf(el);
    let value = String(item.value);

    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      const on = /^(yes|y|true|on|1|agree|checked|i agree|accept)/i.test(trimLen(value, 30));
      if (on !== el.checked) el.click();
      return { ok: true, filledValue: on ? "checked" : "unchecked" };
    }
    if (kind === "select") {
      const opts = Array.from(el.options).map((o) => ({ value: o.value, label: clean(o.textContent) || o.value }));
      const picked = pickOption(opts, value);
      if (!picked) return { ok: false, reason: "No matching option for: " + trimLen(value, 60) };
      nativeSet(el, picked.value);
      fireInput(el);
      return { ok: true, filledValue: picked.label };
    }
    if (kind === "date") {
      let v = value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        const d = new Date(value);
        if (isNaN(d.getTime())) return { ok: false, reason: "Not a date: " + trimLen(value, 40) };
        v = d.toISOString().slice(0, 10);
      }
      nativeSet(el, v);
      fireInput(el);
      return { ok: true, filledValue: v };
    }
    if (kind === "number") {
      const n = String(value).match(/-?\d+(\.\d+)?/);
      if (!n) return { ok: false, reason: "Not a number: " + trimLen(value, 40) };
      nativeSet(el, n[0]);
      fireInput(el);
      return { ok: true, filledValue: n[0] };
    }
    if (kind === "contenteditable") {
      el.textContent = value;
      fireInput(el);
      return { ok: true, filledValue: value };
    }
    nativeSet(el, value);
    fireInput(el);
    el.dispatchEvent(new Event("blur", { bubbles: false }));
    return { ok: true, filledValue: value };
  }

  function findByIdFallback(id) {
    const els = Array.from(document.querySelectorAll(`[data-applyx-id="${CSS.escape(id)}"]`));
    if (els.length === 0) return null;
    const first = els[0];
    if (first instanceof HTMLInputElement && first.type === "radio") return { kind: "radio", elements: els };
    if (first instanceof HTMLInputElement && first.type === "checkbox" && els.length > 1) return { kind: "checkbox-group", elements: els };
    return { kind: "single", elements: [first] };
  }

  // ---------- highlighting + learn-on-edit ----------
  const watched = new WeakSet();
  function mark(el, state) {
    if (!(el instanceof HTMLElement)) return;
    if (state === "ok") { el.style.outline = "1px solid #059669"; el.style.outlineOffset = "1px"; }
    else if (state === "needs") { el.style.outline = "2px dashed #D97706"; el.style.outlineOffset = "2px"; }
    else if (state === "learned") { el.style.outline = "1px solid #2563EB"; el.style.outlineOffset = "1px"; }
  }
  function markField(id, state) {
    const reg = registry.get(id) || findByIdFallback(id);
    if (reg) reg.elements.forEach((el) => mark(el, state === "needs" && reg.kind === "radio" ? "needs" : state));
  }

  function sendLearn(payload) {
    window.__applyxLastLearn = payload; // test seam; harmless in isolated world
    try {
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: "APPLY_AGENT_LEARN", payload }, () => void chrome.runtime.lastError);
      }
    } catch { /* isolated test context */ }
  }

  // Learn the moment the user gives a value for a field we flagged.
  function watchField(item) {
    const reg = registry.get(item.id) || findByIdFallback(item.id);
    if (!reg) return;
    const learnFrom = (el) => {
      let value = "";
      if (reg.kind === "radio") {
        const checked = reg.elements.find((r) => r.checked);
        if (!checked) return;
        value = optionLabelFor(checked);
      } else if (reg.kind === "checkbox-group") {
        value = reg.elements.filter((b) => b.checked).map((b) => optionLabelFor(b)).join(", ");
        if (!value) return;
      } else if (el instanceof HTMLInputElement && el.type === "checkbox") {
        value = el.checked ? "Yes" : "No";
      } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        value = (el.value ?? "").trim();
        if (!value) return;
      } else {
        value = (el.textContent ?? "").trim();
        if (!value) return;
      }
      markField(item.id, "learned");
      sendLearn({ label: item.label, value: value.slice(0, 2000), semanticKey: item.semanticKey ?? null, kind: item.kind, url: location.href });
    };
    for (const el of reg.elements) {
      if (watched.has(el)) continue;
      watched.add(el);
      el.addEventListener("change", () => learnFrom(el));
    }
  }

  // ---------- public operations ----------
  function applyPlan(items) {
    const results = {};
    for (const item of items || []) {
      try {
        const r = fillOne(item);
        results[item.id] = r;
        markField(item.id, r.ok ? "ok" : "needs");
        if (!r.ok) watchField(item);
      } catch (e) {
        results[item.id] = { ok: false, reason: e instanceof Error ? e.message : String(e) };
        markField(item.id, "needs");
        watchField(item);
      }
    }
    // Values that were blank/unknown (not in `items`) get flagged + watched.
    for (const id of registry.keys()) {
      if (!(id in results)) { markField(id, "needs"); watchField({ id, label: registry.get(id)?.label ?? "" }); }
    }
    return results;
  }

  // ---------- messaging ----------
  function onMessage(msg, _sender, send) {
    if (msg?.type === "EXTRACT_FIELDS" || msg?.type === "APPLY_AGENT_ANALYZE") {
      const data = extractFields();
      send(data);
      return;
    }
    if (msg?.type === "APPLY_PLAN") {
      send({ results: applyPlan(msg.items || []) });
      return;
    }
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener(onMessage);
  }

  // Test/bridge seam (isolated world only — never touches page globals in Chrome).
  window.__applyx = { extractFields, applyPlan, pickOption };
})();
