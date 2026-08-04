# GTM-in-a-Box

Go-to-market guidance for early-stage super{set} / Signal founders, built from what the hive has actually run.

A founder signs up, describes their company, and gets a library of 15 GTM jobs. Each one shows a brief personalized to them, grounded only in real playbooks contributed by interns across the portfolio — with citations back to the person who ran it.

**Status:** Phase 1 complete (Tasks 1–17). Chat, suggested actions, handoff export, hive directory, and the contribute form are Phase 2.

---

## ⚠️ Outstanding migration — do this first

The live database is missing one column. Until it exists, **brief caching silently fails and every card click pays for a full model generation.**

Run in the Supabase SQL editor:

```sql
ALTER TABLE briefs ADD COLUMN profile_hash text NOT NULL DEFAULT '';
```

Why: `app/api/brief/[jtbdId]/route.ts` both reads and writes `profile_hash`. Without the column, the cache read errors (so it looks like a miss) and the cache write errors (so nothing is ever stored). The caching logic itself is correct and needs no change.

Verify: load a card twice. The second load should return `cached: true` and make no Anthropic call.

---

## Setup

```bash
npm install
cp .env.example .env.local     # then fill in the four keys
```

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project settings |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project settings |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase project settings — **server-only, never expose** |
| `ANTHROPIC_API_KEY` | console.anthropic.com |

Apply `supabase/schema.sql` in the Supabase SQL editor, then the migration above.

```bash
npm run dev     # http://localhost:3000
npm test        # 103 tests
npm run build
```

## Importing the knowledge base

The source of truth during Phase 1 is the data-collection spreadsheet in `brand-files/`.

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

## Docs

- `docs/superpowers/specs/` — the design spec
- `docs/superpowers/plans/` — the Phase 1 implementation plan
