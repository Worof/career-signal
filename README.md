# CareerSignal

**Measure the opportunities behind your visibility.**

[![CI](https://github.com/Worof/careersignal/actions/workflows/ci.yml/badge.svg)](https://github.com/Worof/careersignal/actions/workflows/ci.yml)
[![E2E](https://github.com/Worof/careersignal/actions/workflows/e2e.yml/badge.svg)](https://github.com/Worof/careersignal/actions/workflows/e2e.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

CareerSignal is a career-intelligence SaaS for people using LinkedIn to find work. Likes and impressions don't tell you
whether the right people are watching, so CareerSignal compares **who your content actually reaches** with **who you want
to reach** (roles, industries, companies, seniority, locations) and tracks the **opportunities** that follow.

> **Product hypothesis (to be tested with real users):** for job seekers, audience relevance and qualified professional
> interactions are more useful performance signals than engagement alone. Engagement is not treated as meaningless — it's
> interpreted in the context of each user's goals.

## What it does

| Module | Highlights |
|---|---|
| **Auth & onboarding** | Supabase Auth (SSR), protected routes, resumable 7-step onboarding that can't create duplicate profiles |
| **Analytics import** | Manual entry (nullable metrics — *missing ≠ 0*), screenshot upload with AI extraction **and a mandatory review step**, CSV importer designed (not yet exposed) |
| **Dashboard** | Visibility · Audience fit · Professional intent · Career outcomes, period-over-period comparison, 7 charts, honest empty states |
| **Audience Intelligence** | Per-dimension match against your targets, per-period (never merged), data-coverage indicator, visible matching assumptions |
| **Career Audience Fit Score** | Pure TypeScript, configurable weights + synonyms, renormalised over available dimensions, low-confidence/insufficient-data states |
| **Content Intelligence** | Posts with per-period metric snapshots, per-post audience fit, deterministic data-grounded takeaways |
| **Opportunity tracker** | Lightweight CRM, pipeline view, filters, DB-recorded status history, user-reported attribution |
| **AI insights** | Provider-independent, structured JSON + Zod validation, **number guard rejects statistics not in the input**, persisted with model + prompt version |
| **Settings** | Profile/avatar, scoring weights & synonyms, safe account deletion |

### Principles baked into the code
- **No fabricated data.** Missing metrics are `NULL` and render as "—" / "unavailable". Demo data exists only as an opt-in SQL function.
- **AI never does arithmetic.** All scores and comparisons are deterministic, unit-tested functions. AI explains; it doesn't calculate.
- **The app works with no AI key.** Manual entry, CRUD, dashboards and the Fit Score are independent of any provider.
- **No scraping.** No cookies, hidden endpoints or browser automation. An official-API seam exists but is disabled.
- **Attribution is user-reported.** CareerSignal never claims a post *caused* an interview.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS · Supabase (Postgres, Auth, Storage, RLS) · Recharts ·
Zod · Vitest · Playwright · Vercel. A single modular monolith — no microservices.

## Quick start

**Prerequisites:** Node 20.9+ (22 recommended), Docker (for local Supabase), a GitHub account.

```bash
git clone https://github.com/Worof/careersignal.git
cd careersignal
npm install

# 1. Start local Supabase (applies supabase/migrations automatically)
npx supabase start            # prints API URL + publishable/anon key

# 2. Configure the app
cp .env.example .env.local    # then paste the URL and key from step 1

# 3. Run
npm run dev                   # http://localhost:3000
```

Local email confirmation is disabled in `supabase/config.toml`, so you can sign up and use the app immediately.

### Real LinkedIn data (no scraping)

LinkedIn does **not** offer a public API for personal profile views or audience demographics, and scraping breaks its terms. CareerSignal uses the routes that exist:

| Route | What you get | Setup |
|---|---|---|
| **Import LinkedIn's export** (`/analytics/import`) | Impressions, members reached, daily engagement, top posts **and audience demographics** (job titles, industries, locations, seniority, companies) | None. On LinkedIn: *Analytics → Export*, then drop the `.xlsx`. You review every value; the file isn't stored |
| **Continue with LinkedIn** | Sign in with your LinkedIn identity (name/email/photo). Identity only — no analytics | Self-serve, see below |
| **Official Member Post Analytics API** | Impressions, members reached, reactions, comments, reposts for any period, pulled automatically | **Needs LinkedIn to approve your app** for the Community Management API (scope `r_member_postAnalytics`). Off until then |

Be aware: the export parser looks for recognisable tables because LinkedIn's layout varies by account and changes over time. It was tested against a synthetic file in LinkedIn's described layout, **not yet a real export** — the review screen shows what was found, and anything missed can be fixed by hand.

**Enable "Continue with LinkedIn"** (about 10 minutes):
1. https://www.linkedin.com/developers/apps → *Create app* (needs a LinkedIn Page; create a free one if you have none).
2. *Products* tab → add **Sign In with LinkedIn using OpenID Connect** (instant approval).
3. *Auth* tab → copy the **Client ID** and **Client Secret**; under *Authorized redirect URLs* add `https://<your-ref>.supabase.co/auth/v1/callback`.
4. Supabase dashboard → **Authentication → Providers → LinkedIn (OIDC)** → enable, paste the id/secret, save.
5. Vercel → set `LINKEDIN_LOGIN_ENABLED=true` and redeploy. The button appears on the sign-in and sign-up pages.

**Enable the official analytics API** (after approval): in the same LinkedIn app, request **Community Management API** access (Products tab) and wait for approval — it is reviewed by LinkedIn. Then add the redirect URL `https://<your-domain>/api/linkedin/callback`, set `LINKEDIN_API_ENABLED=true`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` (see `.env.example`) and redeploy. Settings → *LinkedIn data* then shows **Connect LinkedIn** and **Sync**. Tokens are stored AES-256-GCM-encrypted; the key lives only in Vercel. This connector's calls follow LinkedIn's documentation but have **not** been run against an approved app.

### Optional: demo data (development only)
Everything in `supabase/seed.sql` is fictional and labelled `DEMO DATA`. It is never inserted automatically:

```sql
-- Supabase Studio → SQL editor (http://127.0.0.1:54323), after signing up:
select public.seed_demo_data('<your-user-uuid>');
```

The scenario: engagement **declining** across three periods while audience relevance and qualified interactions **increase**.

### Optional: AI features (free options)
Everything except screenshot reading and AI insights works with no AI at all. To enable them for **free**, add at least one key to `.env.local`:

| Provider | Cost | Reads screenshots? | Get a key |
|---|---|---|---|
| **Google Gemini** (recommended) | Free tier, no card | ✅ | https://aistudio.google.com/apikey → `GEMINI_API_KEY` |
| **Groq** | Free tier, no card, very fast | ❌ text only (insights) | https://console.groq.com/keys → `GROQ_API_KEY` |
| **OpenRouter** `:free` models | Free tier | only if you pick a vision model | `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` |
| **Ollama** (your own computer) | Free, private, offline | ✅ with a vision model | `OLLAMA_BASE_URL=http://localhost:11434` — local development only |
| Anthropic | Paid | ✅ | `ANTHROPIC_API_KEY` |

Providers are tried in order (`AI_PROVIDER=gemini,groq` to choose); if one hits its free-tier rate limit the next answers. Text-only providers are skipped for screenshots.
Free-tier model names change — if you see "model not found", pick a current free model in the provider's console and set `GEMINI_MODEL` / `GROQ_MODEL`.
**Privacy:** Google may use Gemini free-tier content to improve its products. Insights send only aggregate numbers, but a screenshot is sent as-is — for sensitive images use Ollama.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ✅ | Publishable/anon key — safe in the browser because RLS protects every table and bucket |
| `SUPABASE_SERVICE_ROLE_KEY` | ❌ | **Server only.** Used solely by `/api/account/delete`. Omit to disable account deletion |
| `NEXT_PUBLIC_SITE_URL` | ❌ | Used for auth e-mail redirects |
| `GEMINI_API_KEY` · `GROQ_API_KEY` · `OPENROUTER_API_KEY` · `OLLAMA_BASE_URL` · `ANTHROPIC_API_KEY` | ❌ | Any one enables insights; an image-capable one enables screenshot extraction. See *AI features* |
| `AI_PROVIDER` | ❌ | Optional comma-separated order, e.g. `gemini,groq` |
| `LINKEDIN_LOGIN_ENABLED` | ❌ | Shows "Continue with LinkedIn" once the provider is enabled in Supabase |
| `LINKEDIN_API_ENABLED` · `LINKEDIN_CLIENT_ID` · `LINKEDIN_CLIENT_SECRET` · `TOKEN_ENCRYPTION_KEY` | ❌ | Official analytics API; needs LinkedIn approval |

## Scripts

```bash
npm run dev          # dev server
npm run check        # lint + typecheck + unit tests
npm test             # Vitest unit tests
npm run test:e2e     # Playwright (public specs run without a backend)
npm run build        # production build
npm run db:reset     # re-apply migrations + seed to the local DB
```

Database isolation tests (real Postgres, two users):

```bash
npx supabase start
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/database/rls_isolation.sql
```

## Deploying

1. **Supabase (production):** create a *separate* project from development. Run `supabase link --project-ref <ref>` then
   `supabase db push`, or use the manual **Deploy · production migrations** workflow. In *Authentication → URL configuration*, add your Vercel URL and
   `https://<your-domain>/auth/callback` + `/reset-password`. **Turn email confirmations ON.**
2. **Vercel:** import the repo. Add the env vars above to **Production**, **Preview** and **Development** separately (use the dev Supabase project for Preview).
   Every PR gets a preview deployment; `main` deploys to production.
3. **GitHub:** protect `main` (require the `CI` checks). Create a `production` environment with required reviewers and add the secrets
   `SUPABASE_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` for the migration workflow.

```
GitHub repo → local dev (dev Supabase) → push → Vercel preview + CI → QA → merge to main → Vercel production
                                                                         └─ manual: migrations to prod Supabase
```

## Project structure

```
app/            Next.js routes: (marketing) (auth) (onboarding) (dashboard) api/ auth/
components/     ui/ layout/ forms/ analytics/ audience/ content/ opportunities/ insights/ dashboard/
lib/
  calculations/ engagement · audience-fit · conversion · trends · aggregate · content-insights  (pure, tested)
  services/     data access + orchestration (analytics, audience, content, opportunity, upload, insight, report)
  ai/           provider interface · Gemini / OpenAI-compatible (Groq, OpenRouter, Ollama) / Anthropic · fallback chain · prompts · number guard
  supabase/     browser / server / middleware / admin clients
  validations/  Zod schemas      integrations/ official-LinkedIn seam (disabled)
supabase/       migrations/ · seed.sql (demo, opt-in) · tests/database/rls_isolation.sql
tests/          unit/ · e2e/      docs/ architecture, schema, security, roadmap
```

## Verification status — read this

What has actually been run, and what hasn't:

| Check | Status |
|---|---|
| ESLint (0 errors) · `tsc --strict` (0 errors) | ✅ run |
| Unit tests — calculations, validation, AI guards, upload sniffing, privacy boundary | ✅ 130 passing |
| Production build (`next build`), with **and without** env vars set | ✅ run |
| SQL migrations applied to a real **PostgreSQL 16** (with stubbed `auth`/`storage` schemas) | ✅ run |
| RLS isolation test: two users, cross-user reads/writes/FK-injection/ownership transfer/anon/storage — plus mutation checks proving the test fails when a policy is removed | ✅ run |
| Built server smoke test: public pages 200, 8 protected routes redirect, API routes 401 anonymous, security headers | ✅ run |
| **Playwright E2E** | ⚠️ written, **not executed** by the author (no browser available) — runs in CI |
| **Real Supabase Auth / Storage / email flows**, Supabase CLI `db reset` | ⚠️ not executed — covered by the CI `database` and `full-journey` jobs |
| **AI calls with a real key** (vision extraction, insights) | ⚠️ not executed — logic is unit-tested against a fake provider |
| Vercel deployment | ⚠️ not executed |

Treat the first CI run as the real integration test and expect to fix small things.

## Known limitations
- One career-goal set per user (`unique(user_id)`); multiple saved goal sets are a later feature.
- The LinkedIn export importer is verified only against a synthetic file; the official-API connector is verified only against mocked responses.
- Dashboard visibility totals use only *profile analytics* and *search appearances* snapshots so per-post and demographic uploads never double-count.
  "Members reached" summed across periods can count the same person more than once.
- LinkedIn audience data is aggregated and partial; every audience view says so.
- Screenshot uploads are limited to 4 MB (Vercel's request-body limit). Rate limits are database-backed (20 uploads / 10 insights per hour).
- Component tests cover shared UI primitives and the Fit card; page-level behaviour is covered by Playwright (CI).

## Documentation
[`docs/PRODUCT_REQUIREMENTS.md`](docs/PRODUCT_REQUIREMENTS.md) · [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
[`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) · [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) ·
[`docs/SECURITY.md`](docs/SECURITY.md) · [`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md)

## License
[MIT](LICENSE) © 2026 Worof Ahmed. CareerSignal is independent and not affiliated with or endorsed by LinkedIn.
