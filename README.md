# GTM-in-a-Box

Go-to-market guidance for early-stage super{set} / Signal founders, built from what the hive has actually run.

A founder signs up, describes their company, and gets a library of 15 GTM jobs. Each one shows a brief personalized to them, grounded only in real playbooks contributed by interns across the portfolio — with citations back to the person who ran it.

**Status:** Phases 1 and 2 complete — library, personalized briefs, chat, suggested actions, hive directory, the contribute form, and owner review of proposed categories. Handoff export and document ingestion are Phase 2c.

## Setup

```bash
npm install
cp .env.example .env.local     # then fill in the keys below
```

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project settings |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project settings |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase project settings — **server-only, never expose** |
| `ANTHROPIC_API_KEY` | console.anthropic.com |
| `ADMIN_EMAILS` | Comma-separated. Who may review category proposals at `/admin/proposals`. |

`ADMIN_EMAILS` fails closed: unset or blank means nobody is an admin, including you.

For a fresh database, apply `supabase/schema.sql` — it already reflects every migration. For an existing one, apply the files in `supabase/migrations/` in date order; they are **not** re-runnable, so a second paste will error and roll back.

```bash
npm run dev     # http://localhost:3000
npm test        # 204 tests
npm run build
```

## Importing the knowledge base

The spreadsheet in `brand-files/` is upstream; contributions made in the app live alongside it and are never overwritten by a re-import.

```bash
npm run import -- "$(ls brand-files/*.xlsx | head -1)"
```

Use the glob — the filename contains a non-breaking space and typing the path by hand will fail.

The importer is **idempotent**: re-run it freely as the Google Form fills up. Unchanged rows update in place, new rows insert, and rows edited in the sheet are reconciled (the superseded copy is deleted). User contributions (`source = 'in_app'`) are never touched.

Current state: 15 categories, 9 companies, 34 playbooks — **24 published, 10 quarantined**.

### Quarantine

A playbook containing `[NEED FROM …]` anywhere is imported with `status = 'needs_review'` and is excluded from the library, from every prompt, and from reads by non-service clients (enforced in RLS, not just application code). This keeps unfinished placeholder text from reaching a founder as validated knowledge.

**10 of 34 playbooks are currently quarantined**, which leaves 5 of 15 categories with no live coverage:

- Positioning and messaging *(no playbooks at all)*
- Early-customer onboarding, feedback, and conversion *(no playbooks at all)*
- Buyer and customer discovery *(1, quarantined)*
- Founder-led content and organic storytelling *(3, all quarantined)*
- CRM, data, and lead operations *(1, quarantined)*

Filling the `[NEED FROM …]` fields in the sheet and re-importing restores three of these.

## Guides

Human-written per-function guides go in `content/guides/<jtbd-slug>.md` and are picked up by the importer into `jtbd.guide_md`. They render above the AI brief on a card. A missing guide is not an error — the card simply shows brief + playbooks.

## Contributions

Founders contribute playbooks and propose new categories at `/contribute`.

Contributed playbooks are `source = 'in_app'` with a null `source_hash`, which is what keeps them outside the importer's reconciliation delete — a re-import can never touch them. Proposed categories land as `status = 'proposed'` and are invisible in the library, chat, suggestions, and briefs until approved at `/admin/proposals`.

Two things are deliberate and easy to undo by accident:

- **`jtbd.proposal_rationale` is not `guide_md`.** `guide_md` is public — it renders on the card and goes into every brief. The rationale is written for the reviewer, so it lives in its own column and is cleared on approval.
- **The seed importer marks every row `status = 'published'` explicitly.** The upsert conflicts on `slug`; without it, a sheet category matching a pending proposal would leave that row `proposed` and silently swallow every playbook filed under it.

## Architecture

| | |
|---|---|
| Framework | Next.js 16 (App Router), React 19, Tailwind 4 |
| Data | Supabase — Postgres, Auth, RLS |
| Model | `claude-sonnet-5` via `@anthropic-ai/sdk` |

**Retrieval is a curated taxonomy join, not vector search.** Each playbook is tagged to exactly one of the 15 jobs, so opening a card injects that job's playbooks in full. At this corpus size a whole job fits trivially in context, citations are exact rather than chunk-level, and ranking stays a deliberate `confidence` ordering instead of a similarity score.

**Prompt block order is load-bearing.** `system → corpus → org context → task`, with the `cache_control` breakpoint on the corpus. The corpus is identical for every company viewing the same job, so it caches across all tenants — measured at 10,450 tokens read from cache on a repeat call. Putting anything company-specific before the breakpoint drops the hit rate to zero with no error and no failing test. `lib/prompts/__tests__/brief.test.ts` guards this.

```
lib/import/      XLSX → normalized rows → Postgres (idempotent)
lib/prompts/     model config, output schemas, prompt assembly
lib/retrieval/   JTBD → playbook selection (published only)
lib/supabase/    browser / server / service-role clients
app/api/brief/   per-company brief generation, cached per (org, jtbd)
```

## Gotchas

- **`lib/supabase/service.ts` must not import `server-only`.** That package throws unconditionally outside Next.js and would break the `tsx`-run importer CLI. It uses a runtime browser guard instead.
- **Supabase's built-in email service rate-limits signups hourly.** For test accounts, use the admin API (`admin.auth.admin.createUser`) rather than burning the quota.
- **Cold brief generation takes ~70 seconds.** `maxDuration` is set to 300. Pre-warm any category you plan to demo.
- **React 19 resets a form on every submission**, before the action runs. Any form using `useActionState` must echo the submission back via `lib/form-values.ts` and set it as `defaultValue`, or a failed submit returns a blank form. `submittedValues` drops `password` unconditionally.

## Using it from Claude

The app ships an MCP server at `/api/mcp`, so a founder can contribute playbooks and
manage company context from their own Claude session. See [docs/mcp.md](docs/mcp.md) for
minting a token, connecting, and the tool reference.

## Deploying to Vercel

`vercel.json` pins the framework to `nextjs`. Without it, a project whose Framework Preset is set to anything else fails after a *successful* build with:

```
Error: No Output Directory named "public" found after the Build completed.
```

That error is misleading — the build worked. Next.js emits to `.next`, and a static preset was looking for `public/`. This repo has no `public/` directory and does not need one.

**Set these environment variables in Vercel → Project Settings → Environment Variables**, or the deploy will build fine and then fail at runtime:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — mark it as **not** exposed to the browser
- `ANTHROPIC_API_KEY`
- `ADMIN_EMAILS`

Brief generation can take ~70s cold; the route sets `maxDuration = 300`. Confirm your Vercel plan allows a function duration that long.

## Docs

- `docs/superpowers/specs/` — the design spec
- `docs/superpowers/plans/` — the implementation plans, one per phase
