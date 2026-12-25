# ApplyX — Autonomous Job Application Agent (V1, free-first, single-user)

> BLOCK > GUESS · PAUSE > FABRICATE · VERIFY > ASSUME · LOCAL/FREE > PAID when reasonable

## Current phase — Extension Form Autofill (production)

**Click the extension on ANY page with a form → it reads the fields, understands what they mean, fills from your trusted data, flags what it doesn't know, and learns any answer you type.**

### How the extension works
1. `extension/content.js` extracts fields from the live DOM: text, email, tel, number, date, url, textarea, select, radio groups, checkbox groups, single checkboxes, contenteditable, file inputs. Labels come from `label[for]`, wrapping labels, `aria-label`, `aria-labelledby`, `fieldset > legend`, placeholders, titles; plus `autocomplete` and `name` hints. Groups (radio / checkbox sets) are collapsed into one field with options.
2. `POST /api/forms/plan` (`lib/forms/match.ts` + `lib/forms/catalog.ts`) decides what each field means:
   - **31-field canonical catalog** (identity, contact, location, links, work, education, preferences, documents, sensitive) with aliases + regex patterns + autocomplete tokens.
   - **Dynamic matching**: normalized tokens, alias phrases, fuzzy token overlap (guards against single-generic-word false hits), autocomplete shortcuts, context exclusions ("Company website", "Current salary", "Company you are applying to" don't become candidate facts), and **other-person guard** (references, emergency contacts, managers never get your data).
   - Value priority: **profile** → **approved answer bank** → *needs you*. **Sensitive** fields (gender, DOB, veteran, disability, race, nationality, SSN/IDs) are never guessed — only an approved bank answer fills them. **File** fields are manual for now.
3. `content.js` applies the plan with React/Vue-safe native setters + real `input`/`change`/`blur` events; picks select/radio/checkbox options with a yes/no-aware option matcher. Filled fields get a green outline, needs-you fields an amber dashed outline.
4. **Needs you**: the popup lists every unfilled field with an input. Typing values and pressing **Save & fill** calls `POST /api/forms/learn` and re-plans/re-fills. Typing directly into an amber field on the page is also captured the moment it changes (via the background worker) and learned.
5. `POST /api/forms/learn` routes the value: core profile fields (`PROFILE_KEYS`) → profile; everything else → approved answer-bank entry keyed by the field label. **One answer = remembered forever.**
6. `extension/background.js` relays learn events from content scripts to the local dashboard.

### Dynamic understanding + optional AI agent
`agents/form-agent.ts` wraps the deterministic planner. The AI provider is called only for (a) unrecognized field labels → classify into the fixed catalog, or (b) low-confidence fuzzy matches → independent verification. Guarantees: the model can only return a catalog key (never a value); responses are Zod-validated (invalid → deterministic plan kept); human-data guards (other-person fields, context exclusions, sensitive bank-only) are re-applied after the model; prompts contain field labels only, never profile values or secrets. Configure free local AI with `OLLAMA_MODEL=llama3.2`, or cloud via `OPENAI_API_KEY` (+ optional `OPENAI_MODEL`, `OPENAI_BASE_URL`). Both empty → 0 AI calls, deterministic only. The popup footer shows `AI: N calls · provider` when the agent is used.

### Try it
- Load `extension/` unpacked at `chrome://extensions` (Developer mode → Load unpacked → reload button after updates).
- Start the dashboard: `npm run dev` → http://localhost:3000
- Test form: http://localhost:3000/mock-forms/generic (React-controlled inputs + unknown field + sensitive + file).

## Previous phases
- [x] Foundation: Next.js 14 + TS + Tailwind, routes, Supabase schema, storage abstraction, policy/resume/validation/state-machine, file/Supabase store, CRUD APIs, persisted kill switch, run logging
- [x] Intelligence: page/job analyzers, candidate matcher (documented weighted decision model in `lib/decision/metrics.ts`), resume parser/selector, answer-bank matcher, rate limits
- [x] Browser agent: local Playwright `BrowserExecutor`, ATS adapters, application + verification agents, multi-step loop, mock ATS, `apply:local` CLI
- [x] Extension form autofill (this phase) — see above

## Tests
`npm test` → unit (65) · `npm run test:browser` → Playwright e2e (8, includes the React-controlled generic form + extension engine + mock ATS flows). `npm run build`, `npm run typecheck`.

## Deploying (Vercel + Supabase, free tier) — use it without your laptop running

Hosted deployment covers **extension autofill, dashboard, profile, answer bank, policies, tracking and logs**. The Playwright job-application runner (`/api/apply`, `npm run apply:local`) stays local — Vercel serverless cannot drive a browser; hosted `/api/apply` returns 501 by design.

1. **Supabase (data)** — create a free project → SQL Editor → run `supabase/migrations/0001_init.sql` then `0002_profile_extras.sql` → Settings → API: copy Project URL, anon key, service_role key. Storage → new **private** bucket named `resumes`.
2. **Vercel** — Add New Project → import the GitHub repo (Next.js auto-detected) → Environment Variables:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (switches the store to Supabase)
   - `STORAGE_PROVIDER=supabase`, `SUPABASE_STORAGE_BUCKET=resumes` (resume files in Supabase Storage, not the ephemeral serverless disk)
   - `APPLYX_API_KEY=<a long random string>` (recommended — protects your personal data on the public URL)
   - Optional local AI host if you use one: `OLLAMA_MODEL` / `OPENAI_API_KEY` (skip for ₹0 deterministic mode)
   Deploy → note `https://<project>.vercel.app`.
3. **Open the dashboard once** at `https://<project>.vercel.app/dashboard?key=<APPLYX_API_KEY>` — sets an access cookie. Every `/api/*` request still needs `x-applyx-key` (extension sends it).
4. **Point the extension at it** — `chrome://extensions` → reload ApplyX → click the endpoint in the popup footer (shows `localhost:3000`) → enter `https://<project>.vercel.app` + the API key → **Save & reconnect**. Now it works even when your local server is off.

> Security model: single-user. `APPLYX_API_KEY` is the only gate; use a long random value, keep the Vercel URL private, rotate the key in Vercel env if leaked. Profile/answer data lives in your Supabase project.

## Run (₹0 dev)
1. Copy `.env.example` → `.env` (Supabase optional — file store `data/` is the default; set Supabase + service key for hosted persistence).
2. `npm install`, `npm run dev` → http://localhost:3000
3. Load `extension/` unpacked in Chrome.

## Cost rules
Deterministic mappings first; AI hook reserved for genuinely ambiguous labels (`lib/ai`, stub now). Evidence retention default 30d. Files → local `./data/files` now, R2 later via `StorageAdapter`. No job discovery yet (next phase after this extension is production-hardened).
