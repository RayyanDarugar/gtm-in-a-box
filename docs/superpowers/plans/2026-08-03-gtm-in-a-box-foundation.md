# GTM-in-a-Box Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the first demoable end-to-end slice of GTM-in-a-Box — the hive's real playbooks imported into Postgres, behind auth and onboarding, surfaced as a library of 15 GTM jobs each with a per-company AI brief grounded in that job's playbooks.

**Architecture:** Next.js App Router on Vercel with Supabase for Postgres/Auth/Storage. A one-shot idempotent importer converts the `GTM In A Box – Data Collection` spreadsheet into normalized relational data. Retrieval is a curated taxonomy join — no embeddings — so an entire job's playbooks are injected verbatim into a Claude call whose prompt is ordered stable-prefix-first for prompt caching. AI synthesizes and personalizes; human playbooks stay primary source beneath it.

**Tech Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Supabase (`@supabase/supabase-js`) · `@anthropic-ai/sdk` · Zod 4 · Vitest 3 · ExcelJS

**Spec:** `docs/superpowers/specs/2026-08-03-gtm-in-a-box-design.md`

## Global Constraints

- **Model is `claude-sonnet-5`.** Declared once in `lib/prompts/model.ts`. Never hardcode a model string anywhere else.
- **Never pass `temperature`, `top_p`, or `top_k`** to the Anthropic API. Sonnet 5 rejects non-default values with a 400.
- **Never pass a `thinking` parameter.** Sonnet 5 runs adaptive thinking by default.
- **Stream every Anthropic call** with a generous `max_tokens`. `max_tokens` caps thinking plus response text together.
- **`output_config: { effort: 'high' }` on every call path in this plan.** Effort tuning is a later phase.
- **Prompt block order is `system → corpus → org context → task`,** with the `cache_control` breakpoint on the corpus block and nothing volatile before it. This is a correctness requirement, not an optimization.
- **Playbooks with `status = 'needs_review'` must never enter an LLM prompt.** They contain unresolved placeholders.
- **Quarantine and confidence are independent signals — this is deliberate.** `status` becomes `needs_review` when a `[NEED FROM …]` placeholder appears in *any* field, but `confidence` is nulled only when the placeholder is in the **confidence** field itself. A row can therefore be quarantined while retaining a stated confidence of `validated_once`. On the real source data this affects 8 of 10 quarantined rows. Ruled by the project owner on 2026-08-03: the contributor's stated rating is real data and is not discarded because a different field is incomplete. Both facts are true and both are recorded. Do not "fix" this.
- **Normalization happens in the importer, never in the UI.**
- **`SUPABASE_SERVICE_ROLE_KEY` is server-only.** It must never reach a browser bundle.
  - `lib/supabase/server.ts` uses `import 'server-only'` (build-time guard). It is only ever imported from Next.js server code.
  - `lib/supabase/service.ts` **must not** use `import 'server-only'`. That package's `default` export condition throws unconditionally, and `scripts/import.ts` (Task 9) imports `createServiceClient` under `tsx`, outside Next.js — the marker would hard-break the importer. It uses a runtime browser guard instead: `if (typeof window !== 'undefined') throw`. Verified empirically 2026-08-03.
- **Enum values are exactly** — `stage`: `pre_idea_concept` | `early_build_prelaunch` | `launched_early_traction` | `scaling`; `company_type`: `b2b_saas` | `consumer` | `dev_tool_infra` | `other`; `confidence`: `unproven` | `directional` | `validated_once` | `repeated_successfully`.
- **Commit after every task.** Conventional commit prefixes (`feat:`, `test:`, `chore:`).

## Deferred to Plan 2

These are in the spec but out of scope for this plan. Listed so their absence reads as sequencing, not oversight:

- Chat pane and the `/api/chat` route (spec §7.4) — `chats` and `messages` tables are created here so Plan 2 needs no migration.
- Suggested actions (§7.5) — `suggestions` table created here.
- Handoff document export (§7.6).
- Hive directory page (§7.7).
- Contribute form (§7.8).
- Document upload and URL scraping (§7.1) — the `org_context_docs` table and the brief route's `contextDocs` parameter both exist here and simply receive an empty array until Plan 2 populates them.
- Effort sweep (§6.1) — everything stays at `high`.

---

## File Structure

```
app/
  layout.tsx                    root layout, fonts, globals
  globals.css                   brand CSS variables
  page.tsx                      redirect to /dashboard or /sign-in
  (auth)/sign-in/page.tsx
  (auth)/sign-up/page.tsx
  onboarding/page.tsx
  dashboard/page.tsx            library grid (chat pane lands in Plan 2)
  library/[slug]/page.tsx       JTBD card detail
  api/brief/[jtbdId]/route.ts
lib/
  brand.ts                      confidence → token map
  types.ts                      enums + row types, shared everywhere
  supabase/browser.ts           anon client for client components
  supabase/server.ts            anon client for server components/routes
  supabase/service.ts           service-role client, server-only
  import/normalize.ts           pure normalization functions
  import/read-xlsx.ts           XLSX → raw row objects
  import/seed.ts                jtbd, motions, companies, contributors
  import/playbooks.ts           playbooks, playbook_motions, assets
  import/guides.ts              content/guides/*.md → jtbd.guide_md
  prompts/model.ts              model + effort + token constants
  prompts/schemas.ts            Zod schemas + JSON schema for outputs
  prompts/brief.ts              brief prompt assembly (pure)
  retrieval/jtbd.ts             JTBD → playbook selection
scripts/import.ts               CLI entry
supabase/schema.sql
content/guides/                 <jtbd-slug>.md, committed, may be empty
brand-files/                    source XLSX + brand assets (already present)
```

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `.env.example`, `app/layout.tsx`, `app/page.tsx`
- Test: `lib/__tests__/smoke.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: a working `npm test` and `npm run dev`

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/smoke.test.ts`:

```ts
import { describe, expect, it } from 'vitest'

describe('toolchain', () => {
  it('runs vitest with TypeScript', () => {
    const value: string = 'gtm-in-a-box'
    expect(value).toBe('gtm-in-a-box')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `npm` errors because `package.json` does not exist.

- [ ] **Step 3: Write minimal implementation**

Create `package.json`:

```json
{
  "name": "gtm-in-a-box",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "test": "vitest run",
    "test:watch": "vitest",
    "import": "tsx scripts/import.ts"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.110.0",
    "@supabase/ssr": "^0.8.0",
    "@supabase/supabase-js": "^2.110.1",
    "clsx": "^2.1.1",
    "exceljs": "^4.4.0",
    "next": "16.2.10",
    "react": "19.2.4",
    "react-dom": "19.2.4",
    "tailwind-merge": "^3.6.0",
    "zod": "^4.4.3"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "^4",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "tailwindcss": "^4",
    "tsx": "^4.19.2",
    "typescript": "^5",
    "vitest": "^3.2.7"
  }
}
```

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

Create `next.config.ts`:

```ts
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {}

export default nextConfig
```

Create `postcss.config.mjs`:

```js
export default {
  plugins: { '@tailwindcss/postcss': {} },
}
```

Create `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['**/__tests__/**/*.test.ts'],
  },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname) },
  },
})
```

Create `.env.example`:

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
ANTHROPIC_API_KEY=
```

Create `app/layout.tsx`:

```tsx
import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'GTM in a Box',
  description: 'Go-to-market guidance from the super{set} hive.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
```

Create `app/globals.css`:

```css
@import 'tailwindcss';
```

Create `app/page.tsx`:

```tsx
import { redirect } from 'next/navigation'

export default function Home() {
  redirect('/dashboard')
}
```

- [ ] **Step 4: Install and run test to verify it passes**

Run: `npm install && npm test`
Expected: PASS — 1 test passed.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json tsconfig.json next.config.ts postcss.config.mjs vitest.config.ts .env.example app lib
git commit -m "chore: scaffold Next.js 16 + Tailwind 4 + Vitest"
```

---

### Task 2: Brand tokens and fonts

**Files:**
- Create: `lib/brand.ts`
- Modify: `app/globals.css`, `app/layout.tsx`
- Test: `lib/__tests__/brand.test.ts`

**Interfaces:**
- Consumes: Task 1 scaffold
- Produces:
  - `type Confidence` — the canonical union, re-exported by `lib/types.ts` in Task 4
  - `CONFIDENCE_TOKENS: Record<Confidence, { label: string; varName: string }>`
  - `CONFIDENCE_ORDER: Confidence[]` (ascending, weakest first)
  - `confidenceRank(c: Confidence | null): number` — higher is stronger, `-1` for null. Used as the sort key in Tasks 11 and 12.

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/brand.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { CONFIDENCE_ORDER, CONFIDENCE_TOKENS } from '@/lib/brand'

describe('confidence tokens', () => {
  it('covers every confidence level', () => {
    expect(Object.keys(CONFIDENCE_TOKENS).sort()).toEqual(
      ['directional', 'repeated_successfully', 'unproven', 'validated_once'],
    )
  })

  it('orders weakest to strongest', () => {
    expect(CONFIDENCE_ORDER).toEqual([
      'unproven',
      'directional',
      'validated_once',
      'repeated_successfully',
    ])
  })

  it('maps every level to a defined CSS variable name', () => {
    for (const token of Object.values(CONFIDENCE_TOKENS)) {
      expect(token.varName).toMatch(/^--confidence-/)
      expect(token.label.length).toBeGreaterThan(0)
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/brand.test.ts`
Expected: FAIL — `Cannot find module '@/lib/brand'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/brand.ts`:

```ts
export type Confidence =
  | 'unproven'
  | 'directional'
  | 'validated_once'
  | 'repeated_successfully'

/** Weakest to strongest. Used for sorting playbooks — reverse for display. */
export const CONFIDENCE_ORDER: Confidence[] = [
  'unproven',
  'directional',
  'validated_once',
  'repeated_successfully',
]

export const CONFIDENCE_TOKENS: Record<
  Confidence,
  { label: string; varName: string }
> = {
  unproven: { label: 'Unproven', varName: '--confidence-unproven' },
  directional: { label: 'Directional', varName: '--confidence-directional' },
  validated_once: { label: 'Validated once', varName: '--confidence-validated' },
  repeated_successfully: {
    label: 'Repeated successfully',
    varName: '--confidence-repeated',
  },
}

/** Higher is stronger. Used as an ORDER BY key. */
export function confidenceRank(c: Confidence | null): number {
  if (!c) return -1
  return CONFIDENCE_ORDER.indexOf(c)
}
```

Replace `app/globals.css`:

```css
@import 'tailwindcss';

:root {
  /* Ground */
  --navy: #0e3245;
  --surface: #ffffff;
  --surface-subtle: #f8fcff;
  --surface-muted: #f1f9ff;
  --border: #dadad9;
  --ink: #25221d;
  --ink-muted: #55534f;

  /* Accents */
  --persimmon: #ff6f50;
  --golden: #ffce58;
  --biloba: #b7adf0;
  --mint: #91eba8;
  --salmon: #ff9a84;

  /* Semantic — confidence ramp */
  --confidence-unproven: #b6b5b3;
  --confidence-directional: var(--golden);
  --confidence-validated: var(--mint);
  --confidence-repeated: var(--persimmon);

  /* Semantic — coverage gap */
  --gap: var(--salmon);
}

body {
  background: var(--surface-subtle);
  color: var(--ink);
  font-family: var(--font-poppins), system-ui, sans-serif;
}
```

Replace `app/layout.tsx`:

```tsx
import type { Metadata } from 'next'
import { Poppins, Space_Mono } from 'next/font/google'
import './globals.css'

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-poppins',
})

const spaceMono = Space_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-space-mono',
})

export const metadata: Metadata = {
  title: 'GTM in a Box',
  description: 'Go-to-market guidance from the super{set} hive.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${poppins.variable} ${spaceMono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/brand.test.ts`
Expected: PASS — 3 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/brand.ts lib/__tests__/brand.test.ts app/globals.css app/layout.tsx
git commit -m "feat: add super{set} brand tokens and font loading"
```

---

### Task 3: Database schema

**Files:**
- Create: `supabase/schema.sql`

**Interfaces:**
- Consumes: nothing
- Produces: all tables and enums referenced by every later task. Table and column names here are authoritative.

- [ ] **Step 1: Write the schema**

Create `supabase/schema.sql`:

```sql
-- ---------- enums ----------
create type stage_enum as enum (
  'pre_idea_concept', 'early_build_prelaunch', 'launched_early_traction', 'scaling'
);
create type company_type_enum as enum (
  'b2b_saas', 'consumer', 'dev_tool_infra', 'other'
);
create type confidence_enum as enum (
  'unproven', 'directional', 'validated_once', 'repeated_successfully'
);

-- ---------- knowledge base ----------
create table jtbd (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  title       text not null,
  so_that     text not null,
  stage_group text not null,
  sort_order  int not null,
  guide_md    text
);

create table motions (
  slug  text primary key,
  label text not null
);

create table companies (
  slug             text primary key,
  name             text not null,
  stage            stage_enum,
  company_type     company_type_enum,
  one_line_summary text,
  primary_motions  text[] default '{}',
  notes            text
);

create table contributors (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  normalized_name text unique not null,
  email           text,
  bio             text
);

create table playbooks (
  id                uuid primary key default gen_random_uuid(),
  source            text not null check (source in ('sheet', 'in_app')),
  source_hash       text unique,
  status            text not null default 'published'
                      check (status in ('published', 'needs_review')),
  visibility        text not null default 'public',
  contributor_id    uuid references contributors(id),
  company_slug      text references companies(slug),
  jtbd_id           uuid not null references jtbd(id),
  motion_raw        text,
  one_sentence      text not null,
  what_we_tried     text,
  use_when          text,
  do_not_use_when   text,
  desired_outcome   text,
  progress_signals  text,
  inputs_required   text,
  outputs_produced  text,
  what_worked       text,
  what_did_not_work text,
  evidence          text,
  confidence        confidence_enum,
  customization     text,
  owner_reviewed    text,
  open_questions    text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index playbooks_jtbd_idx on playbooks (jtbd_id);
create index playbooks_status_idx on playbooks (status);

create table playbook_motions (
  playbook_id uuid references playbooks(id) on delete cascade,
  motion_slug text references motions(slug),
  primary key (playbook_id, motion_slug)
);

create table assets (
  id          uuid primary key default gen_random_uuid(),
  playbook_id uuid not null references playbooks(id) on delete cascade,
  url         text,
  label       text,
  kind        text not null default 'doc'
                check (kind in ('tool', 'repo', 'template', 'doc', 'site'))
);
create index assets_playbook_idx on assets (playbook_id);

-- ---------- tenants ----------
create table orgs (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  slug           text unique not null,
  description    text,
  problem_solved text,
  icp            text,
  stage          stage_enum,
  company_type   company_type_enum,
  target_motions text[] default '{}',
  invite_code    text unique not null,
  created_at     timestamptz not null default now()
);

create table profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  org_id     uuid not null references orgs(id) on delete cascade,
  full_name  text,
  email      text not null,
  created_at timestamptz not null default now()
);
create index profiles_org_idx on profiles (org_id);

create table org_context_docs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references orgs(id) on delete cascade,
  kind           text not null check (kind in ('upload', 'url')),
  label          text,
  source_url     text,
  storage_path   text,
  extracted_text text not null,
  created_at     timestamptz not null default now()
);

-- ---------- generated ----------
create table briefs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references orgs(id) on delete cascade,
  jtbd_id     uuid not null references jtbd(id),
  content     jsonb not null,
  corpus_hash text not null,
  model       text not null,
  created_at  timestamptz not null default now(),
  unique (org_id, jtbd_id)
);

create table suggestions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid unique not null references orgs(id) on delete cascade,
  content      jsonb not null,
  profile_hash text not null,
  created_at   timestamptz not null default now()
);

create table chats (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references orgs(id) on delete cascade,
  title      text,
  created_at timestamptz not null default now()
);

create table messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references chats(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  citations  jsonb,
  created_at timestamptz not null default now()
);

-- ---------- row level security ----------
alter table jtbd             enable row level security;
alter table motions          enable row level security;
alter table companies        enable row level security;
alter table contributors     enable row level security;
alter table playbooks        enable row level security;
alter table playbook_motions enable row level security;
alter table assets           enable row level security;

create policy kb_read on jtbd             for select to authenticated using (true);
create policy kb_read on motions          for select to authenticated using (true);
create policy kb_read on companies        for select to authenticated using (true);
create policy kb_read on contributors     for select to authenticated using (true);
create policy kb_read on playbooks        for select to authenticated using (true);
create policy kb_read on playbook_motions for select to authenticated using (true);
create policy kb_read on assets           for select to authenticated using (true);

alter table orgs             enable row level security;
alter table profiles         enable row level security;
alter table org_context_docs enable row level security;
alter table briefs           enable row level security;
alter table suggestions      enable row level security;
alter table chats            enable row level security;
alter table messages         enable row level security;

create function current_org_id() returns uuid
  language sql stable security definer set search_path = public as $$
  select org_id from profiles where id = auth.uid()
$$;

create policy own_org on orgs for select to authenticated
  using (id = current_org_id());
create policy own_org_update on orgs for update to authenticated
  using (id = current_org_id());

create policy own_profile on profiles for select to authenticated
  using (org_id = current_org_id());

create policy own_docs on org_context_docs for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_briefs on briefs for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_suggestions on suggestions for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_chats on chats for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_messages on messages for all to authenticated
  using (chat_id in (select id from chats where org_id = current_org_id()))
  with check (chat_id in (select id from chats where org_id = current_org_id()));
```

- [ ] **Step 2: Apply the schema**

Apply via the Supabase dashboard SQL editor, or `supabase db push` if the CLI is linked.

- [ ] **Step 3: Verify it applied**

Run this in the SQL editor:

```sql
select table_name from information_schema.tables
where table_schema = 'public' order by table_name;
```

Expected: exactly these 14 rows — `assets`, `briefs`, `chats`, `companies`, `contributors`, `jtbd`, `messages`, `motions`, `org_context_docs`, `orgs`, `playbook_motions`, `playbooks`, `profiles`, `suggestions`.

- [ ] **Step 4: Commit**

```bash
git add supabase/schema.sql
git commit -m "feat: add Supabase schema with RLS"
```

---

### Task 4: Shared types and Supabase clients

**Files:**
- Create: `lib/types.ts`, `lib/supabase/browser.ts`, `lib/supabase/server.ts`, `lib/supabase/service.ts`
- Test: `lib/__tests__/types.test.ts`

**Interfaces:**
- Consumes: Task 2 (`Confidence`), Task 3 (table names)
- Produces:
  - `Stage`, `CompanyType`, `MotionSlug`, `Confidence`, `PlaybookStatus` types
  - `MOTIONS: { slug: MotionSlug; label: string }[]`
  - `Jtbd`, `Playbook`, `Asset`, `Contributor`, `Org` row interfaces
  - `createBrowserClient()`, `createServerClient()`, `createServiceClient()`

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/types.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { MOTIONS, STAGES, COMPANY_TYPES } from '@/lib/types'

describe('taxonomy constants', () => {
  it('defines every motion seen in the source sheet', () => {
    const slugs = MOTIONS.map((m) => m.slug).sort()
    expect(slugs).toEqual([
      'all',
      'channel-partnership-led',
      'event-field-marketing',
      'foundational',
      'founder-sales-led',
      'inbound-content-led',
      'internal-enablement-ops',
      'other',
      'outbound-sales-led',
      'plg-self-serve',
    ])
  })

  it('defines the four stages and four company types', () => {
    expect(STAGES).toHaveLength(4)
    expect(COMPANY_TYPES).toHaveLength(4)
  })

  it('gives every motion a human label', () => {
    for (const m of MOTIONS) expect(m.label.length).toBeGreaterThan(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/types.test.ts`
Expected: FAIL — `Cannot find module '@/lib/types'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/types.ts`:

```ts
export type { Confidence } from './brand'
import type { Confidence } from './brand'

export type Stage =
  | 'pre_idea_concept'
  | 'early_build_prelaunch'
  | 'launched_early_traction'
  | 'scaling'

export type CompanyType = 'b2b_saas' | 'consumer' | 'dev_tool_infra' | 'other'

export type PlaybookStatus = 'published' | 'needs_review'

export type MotionSlug =
  | 'inbound-content-led'
  | 'outbound-sales-led'
  | 'founder-sales-led'
  | 'plg-self-serve'
  | 'channel-partnership-led'
  | 'event-field-marketing'
  | 'internal-enablement-ops'
  | 'foundational'
  | 'all'
  | 'other'

export const MOTIONS: { slug: MotionSlug; label: string }[] = [
  { slug: 'inbound-content-led', label: 'Inbound / Content-led' },
  { slug: 'outbound-sales-led', label: 'Outbound / Sales-led' },
  { slug: 'founder-sales-led', label: 'Founder-Sales-led' },
  { slug: 'plg-self-serve', label: 'PLG / Self-Serve' },
  { slug: 'channel-partnership-led', label: 'Channel / Partnership-led' },
  { slug: 'event-field-marketing', label: 'Event / Field marketing' },
  { slug: 'internal-enablement-ops', label: 'Internal enablement / ops' },
  { slug: 'foundational', label: 'Foundational' },
  { slug: 'all', label: 'All motions' },
  { slug: 'other', label: 'Other' },
]

export const STAGES: { value: Stage; label: string }[] = [
  { value: 'pre_idea_concept', label: 'Pre-Idea / Concept' },
  { value: 'early_build_prelaunch', label: 'Early Build (pre-launch)' },
  { value: 'launched_early_traction', label: 'Launched / Early Traction' },
  { value: 'scaling', label: 'Scaling' },
]

export const COMPANY_TYPES: { value: CompanyType; label: string }[] = [
  { value: 'b2b_saas', label: 'B2B SaaS' },
  { value: 'consumer', label: 'Consumer' },
  { value: 'dev_tool_infra', label: 'Dev Tool / Infra' },
  { value: 'other', label: 'Other' },
]

export interface Jtbd {
  id: string
  slug: string
  title: string
  so_that: string
  stage_group: string
  sort_order: number
  guide_md: string | null
}

export interface Asset {
  id: string
  playbook_id: string
  url: string | null
  label: string | null
  kind: 'tool' | 'repo' | 'template' | 'doc' | 'site'
}

export interface Contributor {
  id: string
  name: string
  normalized_name: string
  email: string | null
  bio: string | null
}

export interface Playbook {
  id: string
  source: 'sheet' | 'in_app'
  source_hash: string | null
  status: PlaybookStatus
  visibility: string
  contributor_id: string | null
  company_slug: string | null
  jtbd_id: string
  motion_raw: string | null
  one_sentence: string
  what_we_tried: string | null
  use_when: string | null
  do_not_use_when: string | null
  desired_outcome: string | null
  progress_signals: string | null
  inputs_required: string | null
  outputs_produced: string | null
  what_worked: string | null
  what_did_not_work: string | null
  evidence: string | null
  confidence: Confidence | null
  customization: string | null
  owner_reviewed: string | null
  open_questions: string | null
}

/** A playbook joined with the display data a prompt or card needs. */
export interface PlaybookWithRelations extends Playbook {
  contributor: Contributor | null
  assets: Asset[]
  motions: MotionSlug[]
}

export interface Org {
  id: string
  name: string
  slug: string
  description: string | null
  problem_solved: string | null
  icp: string | null
  stage: Stage | null
  company_type: CompanyType | null
  target_motions: string[]
  invite_code: string
}
```

Create `lib/supabase/browser.ts`:

```ts
import { createBrowserClient as create } from '@supabase/ssr'

export function createBrowserClient() {
  return create(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  )
}
```

Create `lib/supabase/server.ts`:

```ts
import 'server-only'
import { createServerClient as create } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function createServerClient() {
  const cookieStore = await cookies()
  return create(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (items) => {
          try {
            for (const { name, value, options } of items) {
              cookieStore.set(name, value, options)
            }
          } catch {
            // called from a Server Component — middleware refreshes the session
          }
        },
      },
    },
  )
}
```

Create `lib/supabase/service.ts`:

```ts
import { createClient } from '@supabase/supabase-js'

/**
 * Service-role client. Bypasses RLS.
 * Used by the importer (Node CLI) and server-only admin paths.
 * NEVER import this into a client component.
 */
export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!key || !url) {
    throw new Error(
      'createServiceClient requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY',
    )
  }
  return createClient(url, key, { auth: { persistSession: false } })
}
```

Add `server-only` to dependencies:

```bash
npm install server-only
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/types.test.ts`
Expected: PASS — 3 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/types.ts lib/supabase lib/__tests__/types.test.ts package.json package-lock.json
git commit -m "feat: add shared types and Supabase clients"
```

---

### Task 5: Importer normalization primitives

This is the highest-value test target in the plan. Every quirk here is a real defect observed in the source spreadsheet.

**Files:**
- Create: `lib/import/normalize.ts`
- Test: `lib/import/__tests__/normalize.test.ts`

**Interfaces:**
- Consumes: Task 4 (`Confidence`, `MotionSlug`)
- Produces:
  - `normalizeConfidence(raw: string | null): { value: Confidence | null; needsReview: boolean }`
  - `splitMotions(raw: string | null): MotionSlug[]`
  - `normalizeName(raw: string | null): string`
  - `extractAssets(raw: string | null): { url: string | null; label: string; kind: AssetKind }[]`
  - `slugify(raw: string): string`
  - `hasPlaceholder(values: (string | null)[]): boolean`
  - `rowHash(values: (string | null)[]): string`

- [ ] **Step 1: Write the failing test**

Create `lib/import/__tests__/normalize.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  extractAssets,
  hasPlaceholder,
  normalizeConfidence,
  normalizeName,
  rowHash,
  slugify,
  splitMotions,
} from '@/lib/import/normalize'

describe('normalizeConfidence', () => {
  it('folds casing variants to one enum value', () => {
    expect(normalizeConfidence('Validated Once').value).toBe('validated_once')
    expect(normalizeConfidence('Validated once').value).toBe('validated_once')
    expect(normalizeConfidence('  validated once  ').value).toBe('validated_once')
  })

  it('handles the remaining levels', () => {
    expect(normalizeConfidence('Unproven').value).toBe('unproven')
    expect(normalizeConfidence('Directional').value).toBe('directional')
    expect(normalizeConfidence('Repeated successfully').value).toBe(
      'repeated_successfully',
    )
  })

  it('flags placeholder text for review instead of guessing', () => {
    const result = normalizeConfidence(
      '[NEED FROM RAYYAN] Marked Unproven pending evidence that it changed a decision.',
    )
    expect(result.needsReview).toBe(true)
    expect(result.value).toBeNull()
  })

  it('returns null for empty input without flagging review', () => {
    expect(normalizeConfidence(null)).toEqual({ value: null, needsReview: false })
    expect(normalizeConfidence('')).toEqual({ value: null, needsReview: false })
  })
})

describe('splitMotions', () => {
  it('splits a comma-separated multi-value cell', () => {
    expect(
      splitMotions('Outbound-Sales-led, Founder-Sales-Led, PLG Self-Serve'),
    ).toEqual(['outbound-sales-led', 'founder-sales-led', 'plg-self-serve'])
  })

  it('maps a single value with trailing whitespace', () => {
    expect(splitMotions('Event/Field marketing ')).toEqual(['event-field-marketing'])
  })

  it('maps unrecognized freetext to other', () => {
    expect(splitMotions('Other: B2C paid + organic (blended)')).toEqual(['other'])
  })

  it('deduplicates repeated values', () => {
    expect(splitMotions('Foundational, Foundational')).toEqual(['foundational'])
  })

  it('returns an empty array for empty input', () => {
    expect(splitMotions(null)).toEqual([])
    expect(splitMotions('   ')).toEqual([])
  })
})

describe('normalizeName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeName('Manav Johar ')).toBe('manav johar')
    expect(normalizeName('Manav  Johar')).toBe('manav johar')
  })

  it('returns an empty string for empty input', () => {
    expect(normalizeName(null)).toBe('')
  })
})

describe('extractAssets', () => {
  it('extracts a bare domain that was never hotlinked', () => {
    const assets = extractAssets('kana-demo-five.vercel.app, Github repo with my skills')
    expect(assets[0].url).toBe('https://kana-demo-five.vercel.app')
    expect(assets.some((a) => a.label.includes('Github repo'))).toBe(true)
  })

  it('extracts a full URL and classifies it', () => {
    const assets = extractAssets('https://app.gohawser.ai/signin')
    expect(assets).toHaveLength(1)
    expect(assets[0].url).toBe('https://app.gohawser.ai/signin')
    expect(assets[0].kind).toBe('tool')
  })

  it('classifies a github URL as a repo', () => {
    expect(extractAssets('https://github.com/acme/skills')[0].kind).toBe('repo')
  })

  it('keeps non-URL prose as a label-only asset', () => {
    const assets = extractAssets('The notion template is to be submitted')
    expect(assets).toHaveLength(1)
    expect(assets[0].url).toBeNull()
    expect(assets[0].label).toBe('The notion template is to be submitted')
  })

  it('returns nothing for empty input', () => {
    expect(extractAssets(null)).toEqual([])
    expect(extractAssets('n/a')).toEqual([])
  })
})

describe('slugify', () => {
  it('produces a stable url-safe slug', () => {
    expect(slugify('Outbound: list building and account research')).toBe(
      'outbound-list-building-and-account-research',
    )
    expect(slugify('Initial GTM strategy & market context')).toBe(
      'initial-gtm-strategy-market-context',
    )
  })
})

describe('hasPlaceholder', () => {
  it('detects the NEED FROM marker anywhere in the row', () => {
    expect(hasPlaceholder(['fine', '[NEED FROM RAYYAN] fix this', null])).toBe(true)
  })

  it('returns false for a clean row', () => {
    expect(hasPlaceholder(['fine', 'also fine', null])).toBe(false)
  })
})

describe('rowHash', () => {
  it('is stable across calls', () => {
    expect(rowHash(['a', 'b', null])).toBe(rowHash(['a', 'b', null]))
  })

  it('changes when any value changes', () => {
    expect(rowHash(['a', 'b', null])).not.toBe(rowHash(['a', 'c', null]))
  })

  it('treats null and empty string identically', () => {
    expect(rowHash(['a', null])).toBe(rowHash(['a', '']))
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/import/__tests__/normalize.test.ts`
Expected: FAIL — `Cannot find module '@/lib/import/normalize'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/import/normalize.ts`:

```ts
import { createHash } from 'node:crypto'
import type { Confidence, MotionSlug } from '@/lib/types'

export type AssetKind = 'tool' | 'repo' | 'template' | 'doc' | 'site'

const PLACEHOLDER = /\[NEED FROM/i

function clean(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim()
}

export function normalizeConfidence(
  raw: string | null,
): { value: Confidence | null; needsReview: boolean } {
  const text = clean(raw)
  if (!text) return { value: null, needsReview: false }
  if (PLACEHOLDER.test(text)) return { value: null, needsReview: true }

  const key = text.toLowerCase()
  if (key.startsWith('unproven')) return { value: 'unproven', needsReview: false }
  if (key.startsWith('directional')) return { value: 'directional', needsReview: false }
  if (key.startsWith('validated once')) {
    return { value: 'validated_once', needsReview: false }
  }
  if (key.startsWith('repeated successfully')) {
    return { value: 'repeated_successfully', needsReview: false }
  }
  return { value: null, needsReview: true }
}

const MOTION_LOOKUP: [RegExp, MotionSlug][] = [
  [/^inbound/i, 'inbound-content-led'],
  [/^outbound/i, 'outbound-sales-led'],
  [/^founder/i, 'founder-sales-led'],
  [/^plg/i, 'plg-self-serve'],
  [/^channel/i, 'channel-partnership-led'],
  [/^event/i, 'event-field-marketing'],
  [/^internal/i, 'internal-enablement-ops'],
  [/^foundational/i, 'foundational'],
  [/^all$/i, 'all'],
]

export function splitMotions(raw: string | null): MotionSlug[] {
  const text = clean(raw)
  if (!text) return []

  // "Other: ..." is a single freetext value, not a comma-separated list.
  if (/^other\b/i.test(text)) return ['other']

  const parts = text.split(',').map(clean).filter(Boolean)
  const slugs = parts.map((part) => {
    const match = MOTION_LOOKUP.find(([re]) => re.test(part))
    return match ? match[1] : ('other' as MotionSlug)
  })
  return [...new Set(slugs)]
}

export function normalizeName(raw: string | null): string {
  return clean(raw).toLowerCase()
}

const URL_RE = /(https?:\/\/[^\s,;]+)|((?:[a-z0-9-]+\.)+(?:com|ai|app|io|dev|co|org|net|vercel\.app)(?:\/[^\s,;]*)?)/gi

function classify(url: string): AssetKind {
  if (/github\.com/i.test(url)) return 'repo'
  if (/notion\.so|docs\.google\.com|drive\.google\.com/i.test(url)) return 'template'
  if (/app\.|\.app\b|signin|login|dashboard/i.test(url)) return 'tool'
  return 'site'
}

export function extractAssets(
  raw: string | null,
): { url: string | null; label: string; kind: AssetKind }[] {
  const text = clean(raw)
  if (!text || /^(n\/a|na|none|tbd)$/i.test(text)) return []

  const out: { url: string | null; label: string; kind: AssetKind }[] = []
  const matches = text.match(URL_RE) ?? []

  for (const match of matches) {
    const url = /^https?:\/\//i.test(match) ? match : `https://${match}`
    out.push({ url, label: match, kind: classify(url) })
  }

  // Whatever prose remains after stripping URLs becomes a label-only asset.
  const remainder = clean(text.replace(URL_RE, '').replace(/[,;]+/g, ' '))
  if (remainder) out.push({ url: null, label: remainder, kind: 'doc' })

  return out
}

export function slugify(raw: string): string {
  return clean(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function hasPlaceholder(values: (string | null)[]): boolean {
  return values.some((v) => v != null && PLACEHOLDER.test(v))
}

export function rowHash(values: (string | null)[]): string {
  const canonical = values.map((v) => clean(v)).join(' ')
  return createHash('sha256').update(canonical).digest('hex')
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/import/__tests__/normalize.test.ts`
Expected: PASS — all tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/import/normalize.ts lib/import/__tests__/normalize.test.ts
git commit -m "feat: add importer normalization primitives"
```

---

### Task 6: XLSX reader

**Files:**
- Create: `lib/import/read-xlsx.ts`
- Test: `lib/import/__tests__/read-xlsx.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `readWorkbook(path: string): Promise<WorkbookData>`
  - `interface WorkbookData { jtbd: RawJtbd[]; companies: RawCompany[]; playbooks: RawPlaybook[] }`
  - `RawPlaybook` has one property per spreadsheet column, all `string | null`

- [ ] **Step 1: Write the failing test**

Create `lib/import/__tests__/read-xlsx.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { readWorkbook } from '@/lib/import/read-xlsx'

const FIXTURE = path.resolve(
  import.meta.dirname,
  '../../../brand-files/GTM In A Box – Data Collection (1).xlsx',
)

describe('readWorkbook', () => {
  it('reads the 15 canonical JTBD categories', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.jtbd).toHaveLength(15)
    expect(wb.jtbd[0].title).toBe('Initial GTM strategy & market context')
    expect(wb.jtbd[0].so_that.length).toBeGreaterThan(0)
  })

  it('reads the reference companies', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.companies.map((c) => c.company_id)).toContain('kana')
    expect(wb.companies.map((c) => c.company_id)).toContain('checksum')
  })

  it('skips the ~967 trailing blank rows in What I Tried', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.playbooks.length).toBeGreaterThan(20)
    expect(wb.playbooks.length).toBeLessThan(200)
    expect(wb.playbooks.every((p) => (p.name ?? '').trim().length > 0)).toBe(true)
  })

  it('skips the header-description row that sits under the real header', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.playbooks.some((p) => p.name === '50')).toBe(false)
  })

  it('populates the long narrative columns', async () => {
    const wb = await readWorkbook(FIXTURE)
    const withStory = wb.playbooks.find((p) => (p.what_we_tried ?? '').length > 200)
    expect(withStory).toBeDefined()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/import/__tests__/read-xlsx.test.ts`
Expected: FAIL — `Cannot find module '@/lib/import/read-xlsx'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/import/read-xlsx.ts`:

```ts
import ExcelJS from 'exceljs'

export interface RawJtbd {
  title: string
  so_that: string
  sort_order: number
}

export interface RawCompany {
  company_id: string
  name: string
  stage: string | null
  type: string | null
  one_line_summary: string | null
  primary_motion: string | null
  notes: string | null
}

export interface RawPlaybook {
  name: string | null
  company_id: string | null
  jtbd: string | null
  motion: string | null
  one_sentence: string | null
  what_we_tried: string | null
  use_when: string | null
  do_not_use_when: string | null
  desired_outcome: string | null
  progress_signals: string | null
  inputs_required: string | null
  outputs_produced: string | null
  what_worked: string | null
  what_did_not_work: string | null
  evidence: string | null
  confidence: string | null
  assets: string | null
  customization: string | null
  owner_reviewed: string | null
  open_questions: string | null
}

export interface WorkbookData {
  jtbd: RawJtbd[]
  companies: RawCompany[]
  playbooks: RawPlaybook[]
}

/** ExcelJS cells may be strings, numbers, or rich-text objects. Flatten to text. */
function cellText(cell: ExcelJS.Cell | undefined): string | null {
  if (!cell) return null
  const v = cell.value
  if (v == null) return null
  if (typeof v === 'string') return v.trim() || null
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object' && 'richText' in v) {
    return (v.richText as { text: string }[]).map((r) => r.text).join('').trim() || null
  }
  if (typeof v === 'object' && 'text' in v) {
    return String((v as { text: unknown }).text).trim() || null
  }
  if (typeof v === 'object' && 'hyperlink' in v) {
    return String((v as { hyperlink: unknown }).hyperlink)
  }
  return String(v).trim() || null
}

export async function readWorkbook(filePath: string): Promise<WorkbookData> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(filePath)

  // ---- Category Config: row 1 is the "Jobs To Be Done" header ----
  const configSheet = wb.getWorksheet('Category Config')
  if (!configSheet) throw new Error('Missing worksheet: Category Config')
  const jtbd: RawJtbd[] = []
  configSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const title = cellText(row.getCell(1))
    const soThat = cellText(row.getCell(2))
    if (!title) return
    jtbd.push({ title, so_that: soThat ?? '', sort_order: jtbd.length + 1 })
  })

  // ---- Companies ----
  const companySheet = wb.getWorksheet('Companies')
  if (!companySheet) throw new Error('Missing worksheet: Companies')
  const companies: RawCompany[] = []
  companySheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const id = cellText(row.getCell(1))
    const name = cellText(row.getCell(2))
    if (!id || !name) return
    companies.push({
      company_id: id,
      name,
      stage: cellText(row.getCell(3)),
      type: cellText(row.getCell(4)),
      one_line_summary: cellText(row.getCell(5)),
      primary_motion: cellText(row.getCell(6)),
      notes: cellText(row.getCell(7)),
    })
  })

  // ---- What I Tried ----
  // Row 1 is the header. Row 2 is a field-description row (its Name cell is "50").
  // Real data starts at row 3, and a row only counts if Name is non-empty.
  const triedSheet = wb.getWorksheet('What I Tried')
  if (!triedSheet) throw new Error('Missing worksheet: What I Tried')
  const playbooks: RawPlaybook[] = []
  triedSheet.eachRow((row, rowNumber) => {
    if (rowNumber <= 2) return
    const name = cellText(row.getCell(1))
    if (!name) return
    playbooks.push({
      name,
      company_id: cellText(row.getCell(2)),
      jtbd: cellText(row.getCell(3)),
      motion: cellText(row.getCell(4)),
      one_sentence: cellText(row.getCell(5)),
      what_we_tried: cellText(row.getCell(6)),
      use_when: cellText(row.getCell(7)),
      do_not_use_when: cellText(row.getCell(8)),
      desired_outcome: cellText(row.getCell(9)),
      progress_signals: cellText(row.getCell(10)),
      inputs_required: cellText(row.getCell(11)),
      outputs_produced: cellText(row.getCell(12)),
      what_worked: cellText(row.getCell(13)),
      what_did_not_work: cellText(row.getCell(14)),
      evidence: cellText(row.getCell(15)),
      confidence: cellText(row.getCell(16)),
      assets: cellText(row.getCell(17)),
      customization: cellText(row.getCell(18)),
      owner_reviewed: cellText(row.getCell(19)),
      open_questions: cellText(row.getCell(20)),
    })
  })

  return { jtbd, companies, playbooks }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/import/__tests__/read-xlsx.test.ts`
Expected: PASS — 5 tests passed.

If the column indices are off, print one row (`console.log(playbooks[0])`) and correct the `getCell(n)` numbers against the header row before proceeding.

- [ ] **Step 5: Commit**

```bash
git add lib/import/read-xlsx.ts lib/import/__tests__/read-xlsx.test.ts
git commit -m "feat: add XLSX reader for the data-collection workbook"
```

---

### Task 7: Seed the taxonomy tables

**Files:**
- Create: `lib/import/seed.ts`
- Test: `lib/import/__tests__/seed.test.ts`

**Interfaces:**
- Consumes: Task 5 (`slugify`, `normalizeName`), Task 6 (`RawJtbd`, `RawCompany`)
- Produces:
  - `STAGE_GROUPS: Record<string, string>` — JTBD title → stage group
  - `UNCATEGORIZED_SLUG = 'uncategorized'`
  - `buildJtbdRows(raw: RawJtbd[]): JtbdSeedRow[]` — includes the synthetic uncategorized row
  - `buildCompanyRows(raw: RawCompany[]): CompanySeedRow[]`
  - `seedTaxonomy(db, wb): Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `lib/import/__tests__/seed.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildCompanyRows, buildJtbdRows, UNCATEGORIZED_SLUG } from '@/lib/import/seed'

const RAW_JTBD = [
  { title: 'Initial GTM strategy & market context', so_that: 'Get oriented', sort_order: 1 },
  { title: 'Measurement', so_that: 'Evaluate if your motion is working', sort_order: 15 },
]

describe('buildJtbdRows', () => {
  it('slugs each title', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows[0].slug).toBe('initial-gtm-strategy-market-context')
  })

  it('assigns a known stage group to every canonical title', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows[0].stage_group).toBe('Foundation')
    expect(rows[1].stage_group).toBe('Measurement')
  })

  it('appends the synthetic uncategorized row at sort_order 999', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    const extra = rows.find((r) => r.slug === UNCATEGORIZED_SLUG)
    expect(extra).toBeDefined()
    expect(extra!.sort_order).toBe(999)
  })

  it('preserves the source ordering for canonical rows', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows[0].sort_order).toBe(1)
    expect(rows[1].sort_order).toBe(15)
  })
})

describe('buildCompanyRows', () => {
  it('maps sheet stage and type strings onto the enums', () => {
    const rows = buildCompanyRows([
      {
        company_id: 'kana',
        name: 'Kana',
        stage: 'Launched/Early Traction',
        type: 'B2B SaaS',
        one_line_summary: 'Agentic marketing platform',
        primary_motion: 'PLG Self-Serve, Inbound/Content-led',
        notes: null,
      },
    ])
    expect(rows[0].stage).toBe('launched_early_traction')
    expect(rows[0].company_type).toBe('b2b_saas')
    expect(rows[0].primary_motions).toEqual(['plg-self-serve', 'inbound-content-led'])
  })

  it('leaves unmapped stage and type as null rather than guessing', () => {
    const rows = buildCompanyRows([
      {
        company_id: 'x',
        name: 'X',
        stage: null,
        type: 'Something Else',
        one_line_summary: null,
        primary_motion: null,
        notes: null,
      },
    ])
    expect(rows[0].stage).toBeNull()
    expect(rows[0].company_type).toBe('other')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/import/__tests__/seed.test.ts`
Expected: FAIL — `Cannot find module '@/lib/import/seed'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/import/seed.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { MOTIONS, type CompanyType, type Stage } from '@/lib/types'
import type { RawCompany, RawJtbd, WorkbookData } from './read-xlsx'
import { slugify, splitMotions } from './normalize'

export const UNCATEGORIZED_SLUG = 'uncategorized'

/** Maps each canonical JTBD title to its stage band. Spec §4.6. */
export const STAGE_GROUPS: Record<string, string> = {
  'Initial GTM strategy & market context': 'Foundation',
  'ICP definition and segmentation': 'Foundation',
  'Buyer and customer discovery': 'Discovery',
  'Positioning and messaging': 'Foundation',
  'Brand and product marketing foundations': 'Foundation',
  'Design-partner sourcing and recruitment': 'Discovery',
  'Early-customer onboarding, feedback, and conversion': 'Discovery',
  'Website and landing pages': 'Presence',
  'Founder-led content and organic storytelling': 'Demand',
  'Social, community, and earned media': 'Demand',
  'Outbound: list building and account research': 'Pipeline',
  'Outbound: messaging and execution': 'Pipeline',
  'Partnerships and business development': 'Partnerships',
  'CRM, data, and lead operations': 'Operations',
  Measurement: 'Measurement',
}

export interface JtbdSeedRow {
  slug: string
  title: string
  so_that: string
  stage_group: string
  sort_order: number
}

export interface CompanySeedRow {
  slug: string
  name: string
  stage: Stage | null
  company_type: CompanyType | null
  one_line_summary: string | null
  primary_motions: string[]
  notes: string | null
}

const STAGE_MAP: Record<string, Stage> = {
  'pre-idea/concept': 'pre_idea_concept',
  'early build (pre-launch)': 'early_build_prelaunch',
  'launched/early traction': 'launched_early_traction',
  scaling: 'scaling',
}

const TYPE_MAP: Record<string, CompanyType> = {
  'b2b saas': 'b2b_saas',
  consumer: 'consumer',
  'dev tool/infra': 'dev_tool_infra',
  other: 'other',
}

export function buildJtbdRows(raw: RawJtbd[]): JtbdSeedRow[] {
  const rows: JtbdSeedRow[] = raw.map((r) => ({
    slug: slugify(r.title),
    title: r.title,
    so_that: r.so_that,
    stage_group: STAGE_GROUPS[r.title] ?? 'Foundation',
    sort_order: r.sort_order,
  }))

  rows.push({
    slug: UNCATEGORIZED_SLUG,
    title: 'Uncategorized',
    so_that: 'Rows whose category was left as "Other" in the source sheet.',
    stage_group: 'Admin',
    sort_order: 999,
  })

  return rows
}

export function buildCompanyRows(raw: RawCompany[]): CompanySeedRow[] {
  return raw.map((r) => ({
    slug: r.company_id,
    name: r.name,
    stage: r.stage ? (STAGE_MAP[r.stage.toLowerCase().trim()] ?? null) : null,
    company_type: r.type ? (TYPE_MAP[r.type.toLowerCase().trim()] ?? 'other') : null,
    one_line_summary: r.one_line_summary,
    primary_motions: splitMotions(r.primary_motion),
    notes: r.notes,
  }))
}

export async function seedTaxonomy(
  db: SupabaseClient,
  wb: WorkbookData,
): Promise<void> {
  const motions = MOTIONS.map((m) => ({ slug: m.slug, label: m.label }))
  const { error: mErr } = await db.from('motions').upsert(motions, { onConflict: 'slug' })
  if (mErr) throw new Error(`seed motions: ${mErr.message}`)

  const { error: jErr } = await db
    .from('jtbd')
    .upsert(buildJtbdRows(wb.jtbd), { onConflict: 'slug' })
  if (jErr) throw new Error(`seed jtbd: ${jErr.message}`)

  const { error: cErr } = await db
    .from('companies')
    .upsert(buildCompanyRows(wb.companies), { onConflict: 'slug' })
  if (cErr) throw new Error(`seed companies: ${cErr.message}`)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/import/__tests__/seed.test.ts`
Expected: PASS — 6 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/import/seed.ts lib/import/__tests__/seed.test.ts
git commit -m "feat: seed jtbd, motions, and companies from the workbook"
```

---

### Task 8: Import playbooks with idempotency

**Files:**
- Create: `lib/import/playbooks.ts`
- Test: `lib/import/__tests__/playbooks.test.ts`

**Interfaces:**
- Consumes: Task 5 (all normalizers), Task 6 (`RawPlaybook`), Task 7 (`UNCATEGORIZED_SLUG`)
- Produces:
  - `buildPlaybookRow(raw: RawPlaybook, jtbdBySlug: Map<string, string>): PreparedPlaybook`
  - `interface PreparedPlaybook { row: {...}; motions: MotionSlug[]; assets: {...}[]; contributorName: string }`
  - `importPlaybooks(db, raws): Promise<{ inserted: number; updated: number; needsReview: number }>`

- [ ] **Step 1: Write the failing test**

Create `lib/import/__tests__/playbooks.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildPlaybookRow } from '@/lib/import/playbooks'
import type { RawPlaybook } from '@/lib/import/read-xlsx'

const JTBD_BY_SLUG = new Map<string, string>([
  ['outbound-list-building-and-account-research', 'jtbd-outbound-id'],
  ['uncategorized', 'jtbd-uncat-id'],
])

function raw(overrides: Partial<RawPlaybook> = {}): RawPlaybook {
  return {
    name: 'Manav Johar ',
    company_id: 'superset',
    jtbd: 'Outbound: list building and account research',
    motion: 'Outbound-Sales-led, Founder-Sales-Led',
    one_sentence: 'Build hyper-targeted lists of stealth founders.',
    what_we_tried: 'Long story here.',
    use_when: 'Early-stage, keyword-defined targets.',
    do_not_use_when: 'Do not rely on Hawser alone for keyword precision.',
    desired_outcome: 'Qualified pipeline.',
    progress_signals: 'Reply rate.',
    inputs_required: 'Harmonic and Hawser access.',
    outputs_produced: 'Enriched list.',
    what_worked: 'Harmonic first.',
    what_did_not_work: 'Over-constraining the query.',
    evidence: 'List sizes.',
    confidence: 'Validated Once',
    assets: 'https://app.gohawser.ai/signin',
    customization: 'Swap the ICP.',
    owner_reviewed: 'Manav, July 30',
    open_questions: 'Can we merge lists?',
    ...overrides,
  }
}

describe('buildPlaybookRow', () => {
  it('resolves the JTBD slug to an id', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.row.jtbd_id).toBe('jtbd-outbound-id')
  })

  it('routes a literal Other category to the uncategorized bucket', () => {
    const prepared = buildPlaybookRow(raw({ jtbd: 'Other' }), JTBD_BY_SLUG)
    expect(prepared.row.jtbd_id).toBe('jtbd-uncat-id')
  })

  it('normalizes confidence and marks the row published', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.row.confidence).toBe('validated_once')
    expect(prepared.row.status).toBe('published')
  })

  it('quarantines a row containing a placeholder', () => {
    const prepared = buildPlaybookRow(
      raw({ confidence: '[NEED FROM RAYYAN] Marked Unproven pending evidence.' }),
      JTBD_BY_SLUG,
    )
    expect(prepared.row.status).toBe('needs_review')
    expect(prepared.row.confidence).toBeNull()
  })

  it('splits multi-value motions and preserves the raw string', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.motions).toEqual(['outbound-sales-led', 'founder-sales-led'])
    expect(prepared.row.motion_raw).toBe('Outbound-Sales-led, Founder-Sales-Led')
  })

  it('extracts assets', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.assets[0].url).toBe('https://app.gohawser.ai/signin')
  })

  it('normalizes the contributor name for dedup', () => {
    expect(buildPlaybookRow(raw(), JTBD_BY_SLUG).contributorName).toBe('manav johar')
  })

  it('produces a stable source_hash for identical input', () => {
    const a = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    const b = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(a.row.source_hash).toBe(b.row.source_hash)
  })

  it('changes source_hash when any field changes', () => {
    const a = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    const b = buildPlaybookRow(raw({ evidence: 'different' }), JTBD_BY_SLUG)
    expect(a.row.source_hash).not.toBe(b.row.source_hash)
  })

  it('always marks the source as sheet', () => {
    expect(buildPlaybookRow(raw(), JTBD_BY_SLUG).row.source).toBe('sheet')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/import/__tests__/playbooks.test.ts`
Expected: FAIL — `Cannot find module '@/lib/import/playbooks'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/import/playbooks.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Confidence, MotionSlug, PlaybookStatus } from '@/lib/types'
import type { RawPlaybook } from './read-xlsx'
import { UNCATEGORIZED_SLUG } from './seed'
import {
  extractAssets,
  hasPlaceholder,
  normalizeConfidence,
  normalizeName,
  rowHash,
  slugify,
  splitMotions,
  type AssetKind,
} from './normalize'

export interface PreparedPlaybook {
  row: {
    source: 'sheet'
    source_hash: string
    status: PlaybookStatus
    company_slug: string | null
    jtbd_id: string
    motion_raw: string | null
    one_sentence: string
    what_we_tried: string | null
    use_when: string | null
    do_not_use_when: string | null
    desired_outcome: string | null
    progress_signals: string | null
    inputs_required: string | null
    outputs_produced: string | null
    what_worked: string | null
    what_did_not_work: string | null
    evidence: string | null
    confidence: Confidence | null
    customization: string | null
    owner_reviewed: string | null
    open_questions: string | null
  }
  motions: MotionSlug[]
  assets: { url: string | null; label: string; kind: AssetKind }[]
  contributorName: string
  contributorDisplayName: string
}

export function buildPlaybookRow(
  raw: RawPlaybook,
  jtbdBySlug: Map<string, string>,
): PreparedPlaybook {
  const slug = slugify(raw.jtbd ?? '')
  const jtbdId = jtbdBySlug.get(slug) ?? jtbdBySlug.get(UNCATEGORIZED_SLUG)
  if (!jtbdId) {
    throw new Error(
      `No JTBD id for "${raw.jtbd}" and no uncategorized fallback seeded.`,
    )
  }

  const confidence = normalizeConfidence(raw.confidence)
  const allValues = Object.values(raw) as (string | null)[]
  const needsReview = confidence.needsReview || hasPlaceholder(allValues)

  return {
    row: {
      source: 'sheet',
      source_hash: rowHash(allValues),
      status: needsReview ? 'needs_review' : 'published',
      company_slug: raw.company_id,
      jtbd_id: jtbdId,
      motion_raw: raw.motion,
      one_sentence: raw.one_sentence ?? '(no summary provided)',
      what_we_tried: raw.what_we_tried,
      use_when: raw.use_when,
      do_not_use_when: raw.do_not_use_when,
      desired_outcome: raw.desired_outcome,
      progress_signals: raw.progress_signals,
      inputs_required: raw.inputs_required,
      outputs_produced: raw.outputs_produced,
      what_worked: raw.what_worked,
      what_did_not_work: raw.what_did_not_work,
      evidence: raw.evidence,
      confidence: confidence.value,
      customization: raw.customization,
      owner_reviewed: raw.owner_reviewed,
      open_questions: raw.open_questions,
    },
    motions: splitMotions(raw.motion),
    assets: extractAssets(raw.assets),
    contributorName: normalizeName(raw.name),
    contributorDisplayName: (raw.name ?? '').trim(),
  }
}

export async function importPlaybooks(
  db: SupabaseClient,
  raws: RawPlaybook[],
): Promise<{ inserted: number; updated: number; needsReview: number }> {
  const { data: jtbdRows, error: jErr } = await db.from('jtbd').select('id, slug')
  if (jErr) throw new Error(`load jtbd: ${jErr.message}`)
  const jtbdBySlug = new Map<string, string>(
    (jtbdRows ?? []).map((r) => [r.slug as string, r.id as string]),
  )

  const prepared = raws.map((r) => buildPlaybookRow(r, jtbdBySlug))

  // ---- contributors ----
  const uniqueContributors = new Map<string, string>()
  for (const p of prepared) {
    if (p.contributorName) uniqueContributors.set(p.contributorName, p.contributorDisplayName)
  }
  const contributorRows = [...uniqueContributors].map(([normalized, display]) => ({
    normalized_name: normalized,
    name: display,
  }))
  if (contributorRows.length) {
    const { error } = await db
      .from('contributors')
      .upsert(contributorRows, { onConflict: 'normalized_name' })
    if (error) throw new Error(`upsert contributors: ${error.message}`)
  }
  const { data: contribRows, error: cErr } = await db
    .from('contributors')
    .select('id, normalized_name')
  if (cErr) throw new Error(`load contributors: ${cErr.message}`)
  const contributorIds = new Map<string, string>(
    (contribRows ?? []).map((r) => [r.normalized_name as string, r.id as string]),
  )

  // ---- existing hashes, to report inserted vs updated ----
  const { data: existing, error: eErr } = await db
    .from('playbooks')
    .select('source_hash')
    .eq('source', 'sheet')
  if (eErr) throw new Error(`load existing: ${eErr.message}`)
  const existingHashes = new Set((existing ?? []).map((r) => r.source_hash as string))

  const rows = prepared.map((p) => ({
    ...p.row,
    contributor_id: contributorIds.get(p.contributorName) ?? null,
    updated_at: new Date().toISOString(),
  }))

  const { data: upserted, error: uErr } = await db
    .from('playbooks')
    .upsert(rows, { onConflict: 'source_hash' })
    .select('id, source_hash')
  if (uErr) throw new Error(`upsert playbooks: ${uErr.message}`)

  const idByHash = new Map<string, string>(
    (upserted ?? []).map((r) => [r.source_hash as string, r.id as string]),
  )

  // ---- child rows: delete then reinsert, so re-running is exact ----
  const playbookIds = [...idByHash.values()]
  if (playbookIds.length) {
    await db.from('playbook_motions').delete().in('playbook_id', playbookIds)
    await db.from('assets').delete().in('playbook_id', playbookIds)
  }

  const motionRows = prepared.flatMap((p) => {
    const id = idByHash.get(p.row.source_hash)
    if (!id) return []
    return p.motions.map((m) => ({ playbook_id: id, motion_slug: m }))
  })
  if (motionRows.length) {
    const { error } = await db.from('playbook_motions').insert(motionRows)
    if (error) throw new Error(`insert playbook_motions: ${error.message}`)
  }

  const assetRows = prepared.flatMap((p) => {
    const id = idByHash.get(p.row.source_hash)
    if (!id) return []
    return p.assets.map((a) => ({ playbook_id: id, ...a }))
  })
  if (assetRows.length) {
    const { error } = await db.from('assets').insert(assetRows)
    if (error) throw new Error(`insert assets: ${error.message}`)
  }

  const inserted = prepared.filter((p) => !existingHashes.has(p.row.source_hash)).length
  return {
    inserted,
    updated: prepared.length - inserted,
    needsReview: prepared.filter((p) => p.row.status === 'needs_review').length,
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/import/__tests__/playbooks.test.ts`
Expected: PASS — 10 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/import/playbooks.ts lib/import/__tests__/playbooks.test.ts
git commit -m "feat: import playbooks with content-hash idempotency"
```

---

### Task 9: Guides loader and importer CLI

**Files:**
- Create: `lib/import/guides.ts`, `scripts/import.ts`, `content/guides/.gitkeep`
- Test: `lib/import/__tests__/guides.test.ts`

**Interfaces:**
- Consumes: Tasks 6–8
- Produces:
  - `loadGuides(dir: string): Promise<Map<string, string>>` — slug → markdown
  - `applyGuides(db, guides): Promise<number>`
  - `npm run import -- <path-to-xlsx>`

- [ ] **Step 1: Write the failing test**

Create `lib/import/__tests__/guides.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadGuides } from '@/lib/import/guides'

describe('loadGuides', () => {
  it('maps each markdown file to its jtbd slug', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'guides-'))
    await writeFile(path.join(dir, 'website-and-landing-pages.md'), '# Landing pages')
    const guides = await loadGuides(dir)
    expect(guides.get('website-and-landing-pages')).toBe('# Landing pages')
  })

  it('ignores non-markdown files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'guides-'))
    await writeFile(path.join(dir, '.gitkeep'), '')
    await writeFile(path.join(dir, 'notes.txt'), 'ignore me')
    expect((await loadGuides(dir)).size).toBe(0)
  })

  it('returns an empty map when the directory does not exist', async () => {
    const guides = await loadGuides(path.join(tmpdir(), 'definitely-not-here'))
    expect(guides.size).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/import/__tests__/guides.test.ts`
Expected: FAIL — `Cannot find module '@/lib/import/guides'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/import/guides.ts`:

```ts
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'

/** Reads content/guides/<slug>.md into a slug → markdown map. Missing dir is fine. */
export async function loadGuides(dir: string): Promise<Map<string, string>> {
  const guides = new Map<string, string>()
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return guides
  }
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue
    const slug = entry.replace(/\.md$/, '')
    guides.set(slug, await readFile(path.join(dir, entry), 'utf8'))
  }
  return guides
}

export async function applyGuides(
  db: SupabaseClient,
  guides: Map<string, string>,
): Promise<number> {
  let applied = 0
  for (const [slug, md] of guides) {
    const { error, count } = await db
      .from('jtbd')
      .update({ guide_md: md }, { count: 'exact' })
      .eq('slug', slug)
    if (error) throw new Error(`apply guide ${slug}: ${error.message}`)
    if (count) applied += count
  }
  return applied
}
```

Create `content/guides/.gitkeep` (empty file).

Create `scripts/import.ts`:

```ts
import path from 'node:path'
import { createServiceClient } from '@/lib/supabase/service'
import { readWorkbook } from '@/lib/import/read-xlsx'
import { seedTaxonomy } from '@/lib/import/seed'
import { importPlaybooks } from '@/lib/import/playbooks'
import { applyGuides, loadGuides } from '@/lib/import/guides'

async function main() {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: npm run import -- <path-to-xlsx>')
    process.exit(1)
  }

  const db = createServiceClient()

  console.log(`Reading ${file}`)
  const wb = await readWorkbook(path.resolve(file))
  console.log(
    `  ${wb.jtbd.length} categories, ${wb.companies.length} companies, ${wb.playbooks.length} playbooks`,
  )

  console.log('Seeding taxonomy')
  await seedTaxonomy(db, wb)

  console.log('Importing playbooks')
  const result = await importPlaybooks(db, wb.playbooks)
  console.log(
    `  ${result.inserted} inserted, ${result.updated} updated, ${result.needsReview} quarantined for review`,
  )

  console.log('Applying guides')
  const guides = await loadGuides(path.resolve('content/guides'))
  const applied = await applyGuides(db, guides)
  console.log(`  ${applied} guides applied (${guides.size} files found)`)

  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
```

Load env vars for the CLI by installing `dotenv` and adding the import:

```bash
npm install dotenv
```

Add to the top of `scripts/import.ts`:

```ts
import 'dotenv/config'
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/import/__tests__/guides.test.ts`
Expected: PASS — 3 tests passed.

- [ ] **Step 5: Run the real import and verify idempotency**

Run: `npm run import -- "brand-files/GTM In A Box – Data Collection (1).xlsx"`
Expected: reports ~34 playbooks inserted, ~2 quarantined.

Run the identical command a second time.
Expected: **0 inserted**, all updated. Then confirm in the SQL editor:

```sql
select count(*) from playbooks;
select status, count(*) from playbooks group by status;
```

The total must be unchanged between the two runs. If it doubled, `source_hash` is not stable — fix `rowHash` before proceeding.

- [ ] **Step 6: Commit**

```bash
git add lib/import/guides.ts lib/import/__tests__/guides.test.ts scripts/import.ts content/guides/.gitkeep package.json package-lock.json
git commit -m "feat: add guides loader and importer CLI"
```

---

### Task 10: Model configuration and output schemas

**Files:**
- Create: `lib/prompts/model.ts`, `lib/prompts/schemas.ts`
- Test: `lib/prompts/__tests__/schemas.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `MODEL`, `EFFORT`, `MAX_TOKENS`
  - `briefSchema` (Zod), `briefJsonSchema` (JSON Schema for `output_config.format`), `type Brief`

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/schemas.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { briefJsonSchema, briefSchema } from '@/lib/prompts/schemas'
import { EFFORT, MAX_TOKENS, MODEL } from '@/lib/prompts/model'

describe('model config', () => {
  it('pins Sonnet 5', () => {
    expect(MODEL).toBe('claude-sonnet-5')
  })

  it('uses high effort on every path in this phase', () => {
    for (const value of Object.values(EFFORT)) expect(value).toBe('high')
  })

  it('gives the brief enough room for thinking plus output', () => {
    expect(MAX_TOKENS.brief).toBeGreaterThanOrEqual(8000)
  })
})

describe('briefSchema', () => {
  const valid = {
    what_it_is: 'Building a target account list.',
    why_now: 'You are pre-launch with no pipeline.',
    hive_learnings: [{ point: 'TheirStack beat keyword search', playbook_id: 'pb-1' }],
    avoid: [{ point: 'Hawser drops hard keywords', playbook_id: 'pb-2' }],
    first_steps: ['Pick two lookalike accounts', 'Pull their stack', 'Search on it'],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran this at Checksum' }],
  }

  it('accepts a well-formed brief', () => {
    expect(briefSchema.parse(valid)).toEqual(valid)
  })

  it('rejects a learning without a playbook citation', () => {
    const bad = { ...valid, hive_learnings: [{ point: 'unsourced claim' }] }
    expect(() => briefSchema.parse(bad)).toThrow()
  })

  it('requires at least one first step', () => {
    expect(() => briefSchema.parse({ ...valid, first_steps: [] })).toThrow()
  })

  it('allows empty learnings for a zero-coverage job', () => {
    expect(() =>
      briefSchema.parse({ ...valid, hive_learnings: [], avoid: [] }),
    ).not.toThrow()
  })
})

describe('briefJsonSchema', () => {
  it('sets additionalProperties false, as structured outputs require', () => {
    expect(briefJsonSchema.additionalProperties).toBe(false)
  })

  it('declares every top-level field as required', () => {
    expect(briefJsonSchema.required).toEqual([
      'what_it_is',
      'why_now',
      'hive_learnings',
      'avoid',
      'first_steps',
      'who_to_talk_to',
    ])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/schemas.test.ts`
Expected: FAIL — `Cannot find module '@/lib/prompts/schemas'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/prompts/model.ts`:

```ts
/**
 * The single source of truth for model selection.
 * Sonnet 5 notes:
 *  - adaptive thinking is on by default; do NOT pass a `thinking` param
 *  - temperature / top_p / top_k are rejected with a 400; never pass them
 *  - always stream; max_tokens caps thinking + response text together
 */
export const MODEL = 'claude-sonnet-5' as const

export type CallPath = 'brief' | 'chat' | 'suggestions' | 'classify' | 'handoff'

/** Effort per call path. Phase 4 sweeps these; keep them uniform until then. */
export const EFFORT: Record<CallPath, 'low' | 'medium' | 'high' | 'xhigh' | 'max'> = {
  brief: 'high',
  chat: 'high',
  suggestions: 'high',
  classify: 'high',
  handoff: 'high',
}

export const MAX_TOKENS: Record<CallPath, number> = {
  brief: 8000,
  chat: 8000,
  suggestions: 4000,
  classify: 2000,
  handoff: 12000,
}
```

Create `lib/prompts/schemas.ts`:

```ts
import { z } from 'zod'

const citedPoint = z.object({
  point: z.string().min(1),
  playbook_id: z.string().min(1),
})

export const briefSchema = z.object({
  what_it_is: z.string().min(1),
  why_now: z.string().min(1),
  hive_learnings: z.array(citedPoint),
  avoid: z.array(citedPoint),
  first_steps: z.array(z.string().min(1)).min(1),
  who_to_talk_to: z.array(
    z.object({ contributor: z.string().min(1), why: z.string().min(1) }),
  ),
})

export type Brief = z.infer<typeof briefSchema>

/**
 * Hand-written JSON Schema for `output_config.format`.
 * Structured outputs require `additionalProperties: false` on every object
 * and do not support string/array length constraints — so `minItems` and
 * `minLength` live only in the Zod schema, which validates the response.
 */
export const briefJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'what_it_is',
    'why_now',
    'hive_learnings',
    'avoid',
    'first_steps',
    'who_to_talk_to',
  ],
  properties: {
    what_it_is: { type: 'string' },
    why_now: { type: 'string' },
    hive_learnings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['point', 'playbook_id'],
        properties: { point: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    avoid: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['point', 'playbook_id'],
        properties: { point: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    first_steps: { type: 'array', items: { type: 'string' } },
    who_to_talk_to: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['contributor', 'why'],
        properties: { contributor: { type: 'string' }, why: { type: 'string' } },
      },
    },
  },
} as const
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/schemas.test.ts`
Expected: PASS — 9 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/prompts/model.ts lib/prompts/schemas.ts lib/prompts/__tests__/schemas.test.ts
git commit -m "feat: add model config and brief output schema"
```

---

### Task 11: Brief prompt assembly

The prompt block ordering asserted here is a correctness requirement from the spec, not a performance tweak. These tests are the guard against a silent 10× cost regression.

**Files:**
- Create: `lib/prompts/brief.ts`
- Test: `lib/prompts/__tests__/brief.test.ts`

**Interfaces:**
- Consumes: Task 2 (`confidenceRank`), Task 4 (`Jtbd`, `Org`, `PlaybookWithRelations`)
- Produces:
  - `BRIEF_SYSTEM: string`
  - `serializeCorpus(jtbd: Jtbd, playbooks: PlaybookWithRelations[]): string`
  - `corpusHash(jtbd: Jtbd, playbooks: PlaybookWithRelations[]): string` — takes `jtbd` because `serializeCorpus` embeds `title`, `so_that`, and `guide_md` in the corpus; without it, a guide landing after a brief was generated would leave that brief stale but marked fresh. Hashes published playbooks only, matching what `serializeCorpus` emits.
  - `buildBriefRequest(args): { system; messages }` — Anthropic message params

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/brief.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildBriefRequest, corpusHash, serializeCorpus } from '@/lib/prompts/brief'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

const jtbd: Jtbd = {
  id: 'j1',
  slug: 'outbound-list-building',
  title: 'Outbound: list building and account research',
  so_that: 'Build a target list worth sending to',
  stage_group: 'Pipeline',
  sort_order: 11,
  guide_md: null,
}

function pb(over: Partial<PlaybookWithRelations> = {}): PlaybookWithRelations {
  return {
    id: 'pb-1',
    source: 'sheet',
    source_hash: 'h1',
    status: 'published',
    visibility: 'public',
    contributor_id: 'c1',
    company_slug: 'checksum',
    jtbd_id: 'j1',
    motion_raw: 'Outbound-Sales-led',
    one_sentence: 'Find companies by tech stack.',
    what_we_tried: 'TheirStack search then Apollo qualification.',
    use_when: 'You sell into a stack-defined segment.',
    do_not_use_when: 'When volume is high — build agentic infra instead.',
    desired_outcome: 'Warm leads.',
    progress_signals: 'Qualified count.',
    inputs_required: 'TheirStack access.',
    outputs_produced: 'Qualified list.',
    what_worked: 'Stack-first search.',
    what_did_not_work: 'Pure keyword search.',
    evidence: '248 rejections analyzed.',
    confidence: 'directional',
    customization: 'Swap the stack.',
    owner_reviewed: 'Thomas, July 28',
    open_questions: null,
    contributor: {
      id: 'c1',
      name: 'Thomas Zang',
      normalized_name: 'thomas zang',
      email: null,
      bio: null,
    },
    assets: [],
    motions: ['outbound-sales-led'],
    ...over,
  }
}

const org: Org = {
  id: 'o1',
  name: 'Majordomo',
  slug: 'majordomo',
  description: 'LLM observability and spend control.',
  problem_solved: 'Teams cannot see token spend.',
  icp: 'Platform engineers.',
  stage: 'pre_idea_concept',
  company_type: 'dev_tool_infra',
  target_motions: ['plg-self-serve'],
  invite_code: 'ABC123',
}

describe('serializeCorpus', () => {
  it('orders playbooks by confidence, strongest first', () => {
    const text = serializeCorpus(jtbd, [
      pb({ id: 'weak', confidence: 'unproven' }),
      pb({ id: 'strong', confidence: 'repeated_successfully' }),
    ])
    expect(text.indexOf('strong')).toBeLessThan(text.indexOf('weak'))
  })

  it('breaks confidence ties by id so serialization is deterministic', () => {
    const a = serializeCorpus(jtbd, [pb({ id: 'b' }), pb({ id: 'a' })])
    const b = serializeCorpus(jtbd, [pb({ id: 'a' }), pb({ id: 'b' })])
    expect(a).toBe(b)
  })

  it('includes the playbook id so the model can cite it', () => {
    expect(serializeCorpus(jtbd, [pb()])).toContain('pb-1')
  })

  it('includes the do-not-use guidance', () => {
    expect(serializeCorpus(jtbd, [pb()])).toContain('build agentic infra instead')
  })

  it('includes the human guide when one exists', () => {
    const withGuide = { ...jtbd, guide_md: '# How to build a list' }
    expect(serializeCorpus(withGuide, [pb()])).toContain('# How to build a list')
  })

  it('states the gap explicitly when there are no playbooks', () => {
    expect(serializeCorpus(jtbd, [])).toMatch(/no playbooks/i)
  })
})

describe('corpusHash', () => {
  it('is stable regardless of input ordering', () => {
    expect(corpusHash([pb({ id: 'a' }), pb({ id: 'b' })])).toBe(
      corpusHash([pb({ id: 'b' }), pb({ id: 'a' })]),
    )
  })

  it('changes when a playbook changes', () => {
    expect(corpusHash([pb()])).not.toBe(corpusHash([pb({ evidence: 'new' })]))
  })
})

describe('buildBriefRequest', () => {
  const req = buildBriefRequest({ jtbd, playbooks: [pb()], org, contextDocs: [] })
  const blocks = req.messages[0].content as { type: string; text: string; cache_control?: unknown }[]

  it('puts the corpus in the first content block', () => {
    expect(blocks[0].text).toContain('pb-1')
  })

  it('puts the cache breakpoint on the corpus block and nowhere else', () => {
    expect(blocks[0].cache_control).toEqual({ type: 'ephemeral' })
    for (const block of blocks.slice(1)) {
      expect(block.cache_control).toBeUndefined()
    }
  })

  it('puts org context strictly after the breakpoint', () => {
    const orgBlockIndex = blocks.findIndex((b) => b.text.includes('Majordomo'))
    expect(orgBlockIndex).toBeGreaterThan(0)
  })

  it('keeps the org name out of the cached prefix', () => {
    expect(blocks[0].text).not.toContain('Majordomo')
  })

  it('excludes needs_review playbooks from the corpus', () => {
    const withQuarantined = buildBriefRequest({
      jtbd,
      playbooks: [pb(), pb({ id: 'pb-bad', status: 'needs_review' })],
      org,
      contextDocs: [],
    })
    const corpus = (withQuarantined.messages[0].content as { text: string }[])[0].text
    expect(corpus).not.toContain('pb-bad')
  })

  it('sends the system prompt as a frozen string', () => {
    expect(typeof req.system).toBe('string')
    expect(req.system).toContain('cite')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/brief.test.ts`
Expected: FAIL — `Cannot find module '@/lib/prompts/brief'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/prompts/brief.ts`:

```ts
import { createHash } from 'node:crypto'
import { confidenceRank } from '@/lib/brand'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

/**
 * Frozen. Nothing dynamic may enter this string — it is the cache prefix.
 */
export const BRIEF_SYSTEM = `You are the GTM guide for the super{set} hive.

You write a short, specific brief for one go-to-market job, addressed to one
early-stage founder, grounded ONLY in the playbooks supplied to you.

Rules:
1. Ground every claim about what worked in a supplied playbook and cite its id.
2. If no playbooks were supplied for this job, say so plainly in what_it_is and
   why_now, return empty hive_learnings and avoid arrays, and make first_steps
   general best practice clearly framed as not yet hive-validated.
3. Never restate a playbook's specifics as if they were general advice. The
   reader sees the full playbooks beneath your brief; your job is to synthesize
   and personalize, not to paraphrase.
4. Respect each playbook's "do not use when". If it excludes this company's
   situation, say so rather than recommending it.
5. Rank by confidence. Repeated successfully outranks validated once, which
   outranks directional, which outranks unproven. When you lean on weaker
   evidence, say that you are.
6. Be concrete and brief. first_steps are actions this founder can take this
   week, not principles.`

function fmt(label: string, value: string | null): string {
  return value ? `${label}: ${value}\n` : ''
}

function sortPlaybooks(playbooks: PlaybookWithRelations[]): PlaybookWithRelations[] {
  return [...playbooks].sort((a, b) => {
    const diff = confidenceRank(b.confidence) - confidenceRank(a.confidence)
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
}

export function serializeCorpus(
  jtbd: Jtbd,
  playbooks: PlaybookWithRelations[],
): string {
  const parts: string[] = [
    `# Job to be done: ${jtbd.title}`,
    `So that: ${jtbd.so_that}`,
    '',
  ]

  if (jtbd.guide_md) {
    parts.push('## Hive guide', jtbd.guide_md, '')
  }

  const published = sortPlaybooks(playbooks.filter((p) => p.status === 'published'))

  if (published.length === 0) {
    parts.push(
      '## Playbooks',
      'There are no playbooks for this job yet. Nobody in the hive has documented it.',
    )
    return parts.join('\n')
  }

  parts.push('## Playbooks')
  for (const p of published) {
    parts.push(
      `### playbook_id: ${p.id}`,
      `Contributor: ${p.contributor?.name ?? 'unknown'}`,
      `Company: ${p.company_slug ?? 'unknown'}`,
      `Confidence: ${p.confidence ?? 'unstated'}`,
      `Summary: ${p.one_sentence}`,
      fmt('What we tried', p.what_we_tried),
      fmt('Use this when', p.use_when),
      fmt('Do NOT use this when', p.do_not_use_when),
      fmt('Desired outcome', p.desired_outcome),
      fmt('Signals of progress', p.progress_signals),
      fmt('Inputs required', p.inputs_required),
      fmt('Outputs produced', p.outputs_produced),
      fmt('What worked', p.what_worked),
      fmt('What did not work', p.what_did_not_work),
      fmt('Evidence', p.evidence),
      fmt('Customization', p.customization),
      p.assets.length
        ? `Assets: ${p.assets.map((a) => a.url ?? a.label).join(', ')}\n`
        : '',
      '',
    )
  }

  return parts.join('\n')
}

export function corpusHash(playbooks: PlaybookWithRelations[]): string {
  const canonical = sortPlaybooks(playbooks)
    .map((p) => `${p.id}:${p.source_hash ?? ''}:${p.status}`)
    .join('|')
  return createHash('sha256').update(canonical).digest('hex')
}

function serializeOrg(org: Org, contextDocs: string[]): string {
  const parts = [
    '# The company you are advising',
    `Name: ${org.name}`,
    fmt('What they do', org.description),
    fmt('Problem they solve', org.problem_solved),
    fmt('ICP', org.icp),
    fmt('Stage', org.stage),
    fmt('Company type', org.company_type),
    org.target_motions.length
      ? `GTM motions they have in mind: ${org.target_motions.join(', ')}`
      : '',
  ]
  if (contextDocs.length) {
    parts.push('', '# Additional context they supplied', ...contextDocs)
  }
  return parts.filter(Boolean).join('\n')
}

export function buildBriefRequest(args: {
  jtbd: Jtbd
  playbooks: PlaybookWithRelations[]
  org: Org
  contextDocs: string[]
}) {
  const corpus = serializeCorpus(args.jtbd, args.playbooks)
  const orgBlock = serializeOrg(args.org, args.contextDocs)
  const task = `Write the brief for "${args.jtbd.title}" for ${args.org.name}. Return only the structured object.`

  return {
    system: BRIEF_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          // STABLE — cached across every org viewing this job.
          { type: 'text' as const, text: corpus, cache_control: { type: 'ephemeral' as const } },
          // VOLATILE — must stay after the breakpoint.
          { type: 'text' as const, text: orgBlock },
          { type: 'text' as const, text: task },
        ],
      },
    ],
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/brief.test.ts`
Expected: PASS — 15 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/prompts/brief.ts lib/prompts/__tests__/brief.test.ts
git commit -m "feat: add brief prompt assembly with cache-safe block ordering"
```

---

### Task 12: Retrieval

**Files:**
- Create: `lib/retrieval/jtbd.ts`
- Test: `lib/retrieval/__tests__/jtbd.test.ts`

**Interfaces:**
- Consumes: Task 4 (`Jtbd`, `PlaybookWithRelations`)
- Produces:
  - `PLAYBOOK_SELECT: string` — the PostgREST select string with joins
  - `mapPlaybookRow(row: unknown): PlaybookWithRelations`
  - `getJtbdList(db): Promise<(Jtbd & { playbook_count: number; top_confidence: Confidence | null })[]>`
  - `getJtbdBySlug(db, slug): Promise<Jtbd | null>`
  - `getPlaybooksForJtbd(db, jtbdId): Promise<PlaybookWithRelations[]>`

- [ ] **Step 1: Write the failing test**

Create `lib/retrieval/__tests__/jtbd.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { mapPlaybookRow, PLAYBOOK_SELECT } from '@/lib/retrieval/jtbd'

describe('PLAYBOOK_SELECT', () => {
  it('joins contributor, assets, and motions', () => {
    expect(PLAYBOOK_SELECT).toContain('contributors')
    expect(PLAYBOOK_SELECT).toContain('assets')
    expect(PLAYBOOK_SELECT).toContain('playbook_motions')
  })
})

describe('mapPlaybookRow', () => {
  const row = {
    id: 'pb-1',
    source: 'sheet',
    source_hash: 'h',
    status: 'published',
    visibility: 'public',
    contributor_id: 'c1',
    company_slug: 'checksum',
    jtbd_id: 'j1',
    motion_raw: 'Outbound-Sales-led',
    one_sentence: 'Find companies by stack.',
    what_we_tried: null,
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: 'directional',
    customization: null,
    owner_reviewed: null,
    open_questions: null,
    contributors: { id: 'c1', name: 'Thomas Zang', normalized_name: 'thomas zang', email: null, bio: null },
    assets: [{ id: 'a1', playbook_id: 'pb-1', url: 'https://x.com', label: 'x', kind: 'site' }],
    playbook_motions: [{ motion_slug: 'outbound-sales-led' }],
  }

  it('flattens the joined contributor', () => {
    expect(mapPlaybookRow(row).contributor?.name).toBe('Thomas Zang')
  })

  it('flattens motions to a slug array', () => {
    expect(mapPlaybookRow(row).motions).toEqual(['outbound-sales-led'])
  })

  it('keeps assets as an array', () => {
    expect(mapPlaybookRow(row).assets).toHaveLength(1)
  })

  it('tolerates a missing contributor join', () => {
    const orphan = { ...row, contributors: null }
    expect(mapPlaybookRow(orphan).contributor).toBeNull()
  })

  it('tolerates missing motion and asset joins', () => {
    const bare = { ...row, assets: null, playbook_motions: null }
    expect(mapPlaybookRow(bare).assets).toEqual([])
    expect(mapPlaybookRow(bare).motions).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/retrieval/__tests__/jtbd.test.ts`
Expected: FAIL — `Cannot find module '@/lib/retrieval/jtbd'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/retrieval/jtbd.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { confidenceRank } from '@/lib/brand'
import type {
  Confidence,
  Contributor,
  Jtbd,
  MotionSlug,
  PlaybookWithRelations,
} from '@/lib/types'
import { UNCATEGORIZED_SLUG } from '@/lib/import/seed'

export const PLAYBOOK_SELECT = `
  *,
  contributors ( id, name, normalized_name, email, bio ),
  assets ( id, playbook_id, url, label, kind ),
  playbook_motions ( motion_slug )
`

export function mapPlaybookRow(row: unknown): PlaybookWithRelations {
  const r = row as Record<string, unknown>
  return {
    ...(r as unknown as PlaybookWithRelations),
    contributor: (r.contributors as Contributor | null) ?? null,
    assets: (r.assets as PlaybookWithRelations['assets'] | null) ?? [],
    motions: (((r.playbook_motions as { motion_slug: MotionSlug }[] | null) ?? []).map(
      (m) => m.motion_slug,
    )),
  }
}

export type JtbdSummary = Jtbd & {
  playbook_count: number
  top_confidence: Confidence | null
}

/** All library-visible jobs with coverage stats. Excludes the admin bucket. */
export async function getJtbdList(db: SupabaseClient): Promise<JtbdSummary[]> {
  const { data: jtbdRows, error } = await db
    .from('jtbd')
    .select('*')
    .neq('slug', UNCATEGORIZED_SLUG)
    .order('sort_order')
  if (error) throw new Error(`getJtbdList: ${error.message}`)

  const { data: pbRows, error: pErr } = await db
    .from('playbooks')
    .select('jtbd_id, confidence')
    .eq('status', 'published')
  if (pErr) throw new Error(`getJtbdList playbooks: ${pErr.message}`)

  // Count every published playbook, but collect confidences separately —
  // a playbook with no stated confidence still counts as coverage.
  const counts = new Map<string, number>()
  const confidencesByJtbd = new Map<string, Confidence[]>()
  for (const p of pbRows ?? []) {
    const key = p.jtbd_id as string
    counts.set(key, (counts.get(key) ?? 0) + 1)
    if (p.confidence) {
      confidencesByJtbd.set(key, [
        ...(confidencesByJtbd.get(key) ?? []),
        p.confidence as Confidence,
      ])
    }
  }

  return (jtbdRows ?? []).map((j) => {
    const id = j.id as string
    const top = (confidencesByJtbd.get(id) ?? []).reduce<Confidence | null>(
      (best, c) => (confidenceRank(c) > confidenceRank(best) ? c : best),
      null,
    )
    return {
      ...(j as Jtbd),
      playbook_count: counts.get(id) ?? 0,
      top_confidence: top,
    }
  })
}

export async function getJtbdBySlug(
  db: SupabaseClient,
  slug: string,
): Promise<Jtbd | null> {
  const { data, error } = await db.from('jtbd').select('*').eq('slug', slug).maybeSingle()
  if (error) throw new Error(`getJtbdBySlug: ${error.message}`)
  return (data as Jtbd) ?? null
}

/** Published playbooks only. needs_review rows must never reach a prompt. */
export async function getPlaybooksForJtbd(
  db: SupabaseClient,
  jtbdId: string,
): Promise<PlaybookWithRelations[]> {
  const { data, error } = await db
    .from('playbooks')
    .select(PLAYBOOK_SELECT)
    .eq('jtbd_id', jtbdId)
    .eq('status', 'published')
  if (error) throw new Error(`getPlaybooksForJtbd: ${error.message}`)
  return (data ?? []).map(mapPlaybookRow)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/retrieval/__tests__/jtbd.test.ts`
Expected: PASS — 6 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/retrieval/jtbd.ts lib/retrieval/__tests__/jtbd.test.ts
git commit -m "feat: add JTBD retrieval with published-only playbook selection"
```

---

### Task 13: Auth pages and session middleware

**Files:**
- Create: `middleware.ts`, `app/(auth)/sign-in/page.tsx`, `app/(auth)/sign-up/page.tsx`, `app/(auth)/actions.ts`
- Test: `lib/__tests__/invite-code.test.ts`
- Create: `lib/invite-code.ts`

**Interfaces:**
- Consumes: Task 4 (Supabase clients)
- Produces: `generateInviteCode(): string`; authenticated sessions with a `profiles` row

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/invite-code.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { generateInviteCode } from '@/lib/invite-code'

describe('generateInviteCode', () => {
  it('returns 8 uppercase alphanumeric characters', () => {
    expect(generateInviteCode()).toMatch(/^[A-Z0-9]{8}$/)
  })

  it('omits characters that are easy to misread aloud', () => {
    const sample = Array.from({ length: 200 }, generateInviteCode).join('')
    expect(sample).not.toMatch(/[O0I1L]/)
  })

  it('is not trivially repeating', () => {
    const codes = new Set(Array.from({ length: 100 }, generateInviteCode))
    expect(codes.size).toBeGreaterThan(90)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/invite-code.test.ts`
Expected: FAIL — `Cannot find module '@/lib/invite-code'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/invite-code.ts`:

```ts
import { randomInt } from 'node:crypto'

// No O, 0, I, 1, or L — invite codes get read out loud.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export function generateInviteCode(length = 8): string {
  let out = ''
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)]
  return out
}
```

Create `middleware.ts`:

```ts
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC_PATHS = ['/sign-in', '/sign-up']

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          for (const { name, value } of items) request.cookies.set(name, value)
          response = NextResponse.next({ request })
          for (const { name, value, options } of items) {
            response.cookies.set(name, value, options)
          }
        },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()
  const { pathname } = request.nextUrl

  if (!user && !PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    const url = request.nextUrl.clone()
    url.pathname = '/sign-in'
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg)$).*)'],
}
```

Create `app/(auth)/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { generateInviteCode } from '@/lib/invite-code'
import { slugify } from '@/lib/import/normalize'

export async function signIn(formData: FormData) {
  const supabase = await createServerClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email')),
    password: String(formData.get('password')),
  })
  if (error) return { error: error.message }
  redirect('/dashboard')
}

export async function signUp(formData: FormData) {
  const email = String(formData.get('email'))
  const password = String(formData.get('password'))
  const fullName = String(formData.get('full_name') ?? '')
  const companyName = String(formData.get('company_name') ?? '').trim()
  const inviteCode = String(formData.get('invite_code') ?? '').trim().toUpperCase()

  if (!companyName && !inviteCode) {
    return { error: 'Enter a company name to create a workspace, or an invite code to join one.' }
  }

  const supabase = await createServerClient()
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) return { error: error.message }
  const userId = data.user?.id
  if (!userId) return { error: 'Sign-up did not return a user.' }

  // Bootstrap runs on the service client by necessity: RLS on orgs and
  // profiles keys off current_org_id(), which reads the profiles row that
  // does not exist yet. Looking up an invite code through the anon client
  // would also require a permissive orgs SELECT policy, which would expose
  // every tenant's ICP and positioning to every signed-up user.
  const admin = createServiceClient()
  let orgId: string

  if (inviteCode) {
    const { data: org, error: findErr } = await admin
      .from('orgs')
      .select('id')
      .eq('invite_code', inviteCode)
      .maybeSingle()
    if (findErr || !org) return { error: 'That invite code does not match a workspace.' }
    orgId = org.id as string
  } else {
    const { data: org, error: createErr } = await admin
      .from('orgs')
      .insert({
        name: companyName,
        slug: `${slugify(companyName)}-${generateInviteCode(4).toLowerCase()}`,
        invite_code: generateInviteCode(),
      })
      .select('id')
      .single()
    if (createErr || !org) return { error: createErr?.message ?? 'Could not create workspace.' }
    orgId = org.id as string
  }

  const { error: profileErr } = await admin
    .from('profiles')
    .insert({ id: userId, org_id: orgId, email, full_name: fullName })
  if (profileErr) return { error: profileErr.message }

  redirect(inviteCode ? '/dashboard' : '/onboarding')
}

export async function signOut() {
  const supabase = await createServerClient()
  await supabase.auth.signOut()
  redirect('/sign-in')
}
```

Create `app/(auth)/sign-in/page.tsx`:

```tsx
import { signIn } from '../actions'

export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">GTM in a Box</h1>
      <form action={signIn} className="flex flex-col gap-3">
        <input name="email" type="email" required placeholder="Email"
          className="rounded border border-[var(--border)] p-3" />
        <input name="password" type="password" required placeholder="Password"
          className="rounded border border-[var(--border)] p-3" />
        <button type="submit"
          className="rounded bg-[var(--navy)] p-3 font-medium text-white">
          Sign in
        </button>
      </form>
      <a href="/sign-up" className="text-sm underline">Create an account</a>
    </main>
  )
}
```

Create `app/(auth)/sign-up/page.tsx`:

```tsx
import { signUp } from '../actions'

export default function SignUpPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">Create your workspace</h1>
      <form action={signUp} className="flex flex-col gap-3">
        <input name="full_name" placeholder="Your name"
          className="rounded border border-[var(--border)] p-3" />
        <input name="email" type="email" required placeholder="Email"
          className="rounded border border-[var(--border)] p-3" />
        <input name="password" type="password" required minLength={8} placeholder="Password"
          className="rounded border border-[var(--border)] p-3" />
        <input name="company_name" placeholder="Company name (to start a new workspace)"
          className="rounded border border-[var(--border)] p-3" />
        <p className="text-center text-sm text-[var(--ink-muted)]">or</p>
        <input name="invite_code" placeholder="Invite code (to join your co-founder)"
          className="rounded border border-[var(--border)] p-3 uppercase" />
        <button type="submit"
          className="rounded bg-[var(--navy)] p-3 font-medium text-white">
          Continue
        </button>
      </form>
      <a href="/sign-in" className="text-sm underline">I already have an account</a>
    </main>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/invite-code.test.ts`
Expected: PASS — 3 tests passed.

- [ ] **Step 5: Verify the flow manually**

Run `npm run dev`, visit `/sign-up`, create an account with a company name.
Expected: redirect to `/onboarding`. Confirm a row exists in both `orgs` and `profiles`.

- [ ] **Step 6: Commit**

```bash
git add middleware.ts app/\(auth\) lib/invite-code.ts lib/__tests__/invite-code.test.ts
git commit -m "feat: add email/password auth with org creation and invite codes"
```

---

### Task 14: Onboarding

**Files:**
- Create: `app/onboarding/page.tsx`, `app/onboarding/actions.ts`
- Test: `lib/__tests__/org-profile.test.ts`
- Create: `lib/org-profile.ts`

**Interfaces:**
- Consumes: Task 4 (`STAGES`, `COMPANY_TYPES`, `MOTIONS`), Task 13 (session)
- Produces: `parseOnboarding(formData: FormData): OnboardingInput`; a fully populated `orgs` row

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/org-profile.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseOnboarding } from '@/lib/org-profile'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

describe('parseOnboarding', () => {
  it('collects multi-select motions', () => {
    const parsed = parseOnboarding(
      fd([
        ['description', 'LLM observability'],
        ['target_motions', 'plg-self-serve'],
        ['target_motions', 'inbound-content-led'],
      ]),
    )
    expect(parsed.target_motions).toEqual(['plg-self-serve', 'inbound-content-led'])
  })

  it('accepts a sparse profile — everything but the org is optional', () => {
    const parsed = parseOnboarding(fd([]))
    expect(parsed.description).toBeNull()
    expect(parsed.stage).toBeNull()
    expect(parsed.target_motions).toEqual([])
  })

  it('rejects a stage value that is not in the enum', () => {
    expect(parseOnboarding(fd([['stage', 'series_z']])).stage).toBeNull()
  })

  it('rejects a motion slug that is not in the taxonomy', () => {
    expect(parseOnboarding(fd([['target_motions', 'not-a-motion']])).target_motions).toEqual([])
  })

  it('trims free text and treats blank as null', () => {
    expect(parseOnboarding(fd([['icp', '   ']])).icp).toBeNull()
    expect(parseOnboarding(fd([['icp', '  Platform engineers ']])).icp).toBe(
      'Platform engineers',
    )
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/org-profile.test.ts`
Expected: FAIL — `Cannot find module '@/lib/org-profile'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/org-profile.ts`:

```ts
import {
  COMPANY_TYPES,
  MOTIONS,
  STAGES,
  type CompanyType,
  type MotionSlug,
  type Stage,
} from './types'

export interface OnboardingInput {
  description: string | null
  problem_solved: string | null
  icp: string | null
  stage: Stage | null
  company_type: CompanyType | null
  target_motions: MotionSlug[]
}

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length ? trimmed : null
}

export function parseOnboarding(form: FormData): OnboardingInput {
  const stageRaw = text(form, 'stage')
  const typeRaw = text(form, 'company_type')
  const validMotions = new Set(MOTIONS.map((m) => m.slug))

  return {
    description: text(form, 'description'),
    problem_solved: text(form, 'problem_solved'),
    icp: text(form, 'icp'),
    stage: STAGES.some((s) => s.value === stageRaw) ? (stageRaw as Stage) : null,
    company_type: COMPANY_TYPES.some((c) => c.value === typeRaw)
      ? (typeRaw as CompanyType)
      : null,
    target_motions: form
      .getAll('target_motions')
      .filter((v): v is string => typeof v === 'string')
      .filter((v) => validMotions.has(v as MotionSlug)) as MotionSlug[],
  }
}
```

Create `app/onboarding/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { parseOnboarding } from '@/lib/org-profile'

export async function saveOnboarding(formData: FormData) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .single()
  if (!profile) redirect('/sign-in')

  const { error } = await supabase
    .from('orgs')
    .update(parseOnboarding(formData))
    .eq('id', profile.org_id)
  if (error) return { error: error.message }

  redirect('/dashboard')
}
```

Create `app/onboarding/page.tsx`:

```tsx
import { COMPANY_TYPES, MOTIONS, STAGES } from '@/lib/types'
import { saveOnboarding } from './actions'

export default function OnboardingPage() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-5xl font-semibold">Tell us about your company</h1>
      <p className="mt-3 text-[var(--ink-muted)]">
        Everything here is optional. The more you share, the more specific the guidance —
        but you can start with nothing and fill it in later.
      </p>

      <form action={saveOnboarding} className="mt-8 flex flex-col gap-5">
        <label className="flex flex-col gap-2">
          <span className="font-semibold">What does your product do?</span>
          <textarea name="description" rows={3}
            className="rounded border border-[var(--border)] p-3" />
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">What problem does it solve?</span>
          <textarea name="problem_solved" rows={3}
            className="rounded border border-[var(--border)] p-3" />
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">Who do you sell to?</span>
          <textarea name="icp" rows={2}
            className="rounded border border-[var(--border)] p-3" />
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">Stage</span>
          <select name="stage" defaultValue=""
            className="rounded border border-[var(--border)] p-3">
            <option value="">Not sure yet</option>
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">Company type</span>
          <select name="company_type" defaultValue=""
            className="rounded border border-[var(--border)] p-3">
            <option value="">Not sure yet</option>
            {COMPANY_TYPES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">GTM motions you have in mind</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {MOTIONS.filter((m) => !['all', 'other'].includes(m.slug)).map((m) => (
              <label key={m.slug} className="flex items-center gap-2">
                <input type="checkbox" name="target_motions" value={m.slug} />
                <span>{m.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <button type="submit"
          className="rounded bg-[var(--navy)] p-3 font-medium text-white">
          Go to my library
        </button>
      </form>
    </main>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/org-profile.test.ts`
Expected: PASS — 5 tests passed.

- [ ] **Step 5: Commit**

```bash
git add app/onboarding lib/org-profile.ts lib/__tests__/org-profile.test.ts
git commit -m "feat: add company onboarding with sparse-input tolerance"
```

---

### Task 15: Brief API route

**Files:**
- Create: `app/api/brief/[jtbdId]/route.ts`, `lib/anthropic.ts`
- Test: `lib/__tests__/anthropic.test.ts`

**Interfaces:**
- Consumes: Tasks 10–12
- Produces:
  - `getAnthropicClient()`
  - `briefRequestParams(args)` — the full params object sent to `messages.stream`
  - `POST /api/brief/[jtbdId]` → `{ brief: Brief; cached: boolean; stale: boolean }`

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/anthropic.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { briefRequestParams } from '@/lib/anthropic'

const args = {
  system: 'SYSTEM',
  messages: [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: 'CORPUS', cache_control: { type: 'ephemeral' as const } },
        { type: 'text' as const, text: 'ORG' },
      ],
    },
  ],
}

describe('briefRequestParams', () => {
  const params = briefRequestParams(args) as Record<string, unknown>

  it('uses the pinned model', () => {
    expect(params.model).toBe('claude-sonnet-5')
  })

  it('never sends sampling parameters — Sonnet 5 rejects them', () => {
    expect(params.temperature).toBeUndefined()
    expect(params.top_p).toBeUndefined()
    expect(params.top_k).toBeUndefined()
  })

  it('never sends a thinking parameter — adaptive is the default', () => {
    expect(params.thinking).toBeUndefined()
  })

  it('requests high effort and the structured brief format', () => {
    const oc = params.output_config as Record<string, unknown>
    expect(oc.effort).toBe('high')
    expect((oc.format as Record<string, unknown>).type).toBe('json_schema')
  })

  it('allocates enough max_tokens for thinking plus output', () => {
    expect(params.max_tokens).toBeGreaterThanOrEqual(8000)
  })

  it('passes the message blocks through untouched so caching is preserved', () => {
    expect(params.messages).toBe(args.messages)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: FAIL — `Cannot find module '@/lib/anthropic'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/anthropic.ts`:

```ts
import Anthropic from '@anthropic-ai/sdk'
import { EFFORT, MAX_TOKENS, MODEL } from './prompts/model'
import { briefJsonSchema } from './prompts/schemas'

let client: Anthropic | null = null

export function getAnthropicClient(): Anthropic {
  if (!client) client = new Anthropic()
  return client
}

/**
 * Builds the exact params object for a brief call.
 * Deliberately omits temperature / top_p / top_k (400 on Sonnet 5) and
 * `thinking` (adaptive is the default). Always streamed by the caller.
 */
export function briefRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.brief,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.brief,
      format: { type: 'json_schema' as const, schema: briefJsonSchema },
    },
  }
}
```

Create `app/api/brief/[jtbdId]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, briefRequestParams } from '@/lib/anthropic'
import { buildBriefRequest, corpusHash } from '@/lib/prompts/brief'
import { briefSchema } from '@/lib/prompts/schemas'
import { MODEL } from '@/lib/prompts/model'
import { getPlaybooksForJtbd } from '@/lib/retrieval/jtbd'
import type { Jtbd, Org } from '@/lib/types'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ jtbdId: string }> },
) {
  const { jtbdId } = await params
  const force = new URL(request.url).searchParams.get('regenerate') === '1'

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()
  const { data: jtbd } = await supabase
    .from('jtbd').select('*').eq('id', jtbdId).single<Jtbd>()
  if (!org || !jtbd) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const playbooks = await getPlaybooksForJtbd(supabase, jtbdId)
  const hash = corpusHash(jtbd, playbooks)

  if (!force) {
    const { data: cached } = await supabase
      .from('briefs')
      .select('content, corpus_hash')
      .eq('org_id', org.id)
      .eq('jtbd_id', jtbdId)
      .maybeSingle()
    if (cached) {
      return NextResponse.json({
        brief: cached.content,
        cached: true,
        stale: cached.corpus_hash !== hash,
      })
    }
  }

  const { data: docs } = await supabase
    .from('org_context_docs').select('extracted_text').eq('org_id', org.id)

  const request_ = buildBriefRequest({
    jtbd,
    playbooks,
    org,
    contextDocs: (docs ?? []).map((d) => d.extracted_text as string),
  })

  const stream = getAnthropicClient().messages.stream(briefRequestParams(request_))
  const message = await stream.finalMessage()

  if (message.stop_reason === 'refusal') {
    return NextResponse.json({ error: 'The model declined this request.' }, { status: 422 })
  }

  const textBlock = message.content.find((b) => b.type === 'text')
  if (!textBlock || textBlock.type !== 'text') {
    return NextResponse.json({ error: 'No brief returned.' }, { status: 502 })
  }

  const parsed = briefSchema.safeParse(JSON.parse(textBlock.text))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Brief failed validation.', issues: parsed.error.issues },
      { status: 502 },
    )
  }

  await supabase.from('briefs').upsert(
    {
      org_id: org.id,
      jtbd_id: jtbdId,
      content: parsed.data,
      corpus_hash: hash,
      model: MODEL,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'org_id,jtbd_id' },
  )

  return NextResponse.json({ brief: parsed.data, cached: false, stale: false })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: PASS — 6 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/anthropic.ts lib/__tests__/anthropic.test.ts app/api
git commit -m "feat: add brief generation API with caching and validation"
```

---

### Task 16: Library grid

**Files:**
- Create: `app/dashboard/page.tsx`, `components/ConfidenceBadge.tsx`, `components/JtbdCard.tsx`
- Modify: `app/page.tsx`

**Interfaces:**
- Consumes: Task 2 (`CONFIDENCE_TOKENS`), Task 12 (`getJtbdList`, `JtbdSummary`)
- Produces: `/dashboard` rendering all 15 jobs grouped by stage band

- [ ] **Step 1: Write the components**

Create `components/ConfidenceBadge.tsx`:

```tsx
import { CONFIDENCE_TOKENS } from '@/lib/brand'
import type { Confidence } from '@/lib/types'

export function ConfidenceBadge({ level }: { level: Confidence | null }) {
  if (!level) return null
  const token = CONFIDENCE_TOKENS[level]
  return (
    <span
      className="rounded-full px-2 py-0.5 font-[family-name:var(--font-space-mono)] text-xs"
      style={{ backgroundColor: `var(${token.varName})`, color: 'var(--ink)' }}
    >
      {token.label}
    </span>
  )
}
```

Create `components/JtbdCard.tsx`:

```tsx
import Link from 'next/link'
import { ConfidenceBadge } from './ConfidenceBadge'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'

export function JtbdCard({ jtbd }: { jtbd: JtbdSummary }) {
  const empty = jtbd.playbook_count === 0

  return (
    <Link
      href={`/library/${jtbd.slug}`}
      className="flex flex-col gap-3 rounded-lg border p-5 transition hover:shadow-md"
      style={{
        borderColor: empty ? 'var(--gap)' : 'var(--border)',
        background: 'var(--surface)',
      }}
    >
      <h3 className="text-xl font-semibold">{jtbd.title}</h3>
      <p className="text-sm text-[var(--ink-muted)]">{jtbd.so_that}</p>

      <div className="mt-auto flex items-center gap-2 pt-2">
        {empty ? (
          <span
            className="rounded-full px-2 py-0.5 font-[family-name:var(--font-space-mono)] text-xs"
            style={{ backgroundColor: 'var(--gap)' }}
          >
            Nobody has run this yet
          </span>
        ) : (
          <>
            <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
              {jtbd.playbook_count} playbook{jtbd.playbook_count === 1 ? '' : 's'}
            </span>
            <ConfidenceBadge level={jtbd.top_confidence} />
          </>
        )}
      </div>
    </Link>
  )
}
```

Create `app/dashboard/page.tsx`:

```tsx
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { JtbdCard } from '@/components/JtbdCard'

export default async function DashboardPage() {
  const supabase = await createServerClient()
  const jtbds = await getJtbdList(supabase)

  const groups = new Map<string, typeof jtbds>()
  for (const j of jtbds) {
    groups.set(j.stage_group, [...(groups.get(j.stage_group) ?? []), j])
  }

  return (
    <main className="mx-auto max-w-6xl p-8">
      <header className="mb-10">
        <h1 className="text-5xl font-semibold">Your GTM library</h1>
        <p className="mt-3 text-[var(--ink-muted)]">
          Fifteen jobs, backed by what the hive has actually run. Open one to see how it
          applies to you.
        </p>
      </header>

      {[...groups].map(([group, items]) => (
        <section key={group} className="mb-10">
          <h2 className="mb-4 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
            {group}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((j) => (
              <JtbdCard key={j.id} jtbd={j} />
            ))}
          </div>
        </section>
      ))}
    </main>
  )
}
```

- [ ] **Step 2: Verify it renders**

Run `npm run dev` and visit `/dashboard` while signed in.
Expected: 15 cards across the stage bands. *Positioning and messaging* and *Early-customer onboarding, feedback, and conversion* render with the salmon gap border and "Nobody has run this yet."

- [ ] **Step 3: Verify the counts against the database**

```sql
select j.title, count(p.id) from jtbd j
left join playbooks p on p.jtbd_id = j.id and p.status = 'published'
group by j.title order by count(p.id) desc;
```

Expected: the counts match what the cards display.

- [ ] **Step 4: Commit**

```bash
git add app/dashboard components app/page.tsx
git commit -m "feat: add library grid with coverage and confidence badges"
```

---

### Task 17: JTBD card detail

**Files:**
- Create: `app/library/[slug]/page.tsx`, `components/BriefPanel.tsx`, `components/PlaybookCard.tsx`

**Interfaces:**
- Consumes: Tasks 11, 12, 15, 16
- Produces: the three-layer card — human guide, AI brief, verbatim playbooks

- [ ] **Step 1: Write the playbook component**

Create `components/PlaybookCard.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { ConfidenceBadge } from './ConfidenceBadge'
import type { PlaybookWithRelations } from '@/lib/types'

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div className="mt-3">
      <div className="font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
        {label}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm">{value}</p>
    </div>
  )
}

export function PlaybookCard({ playbook }: { playbook: PlaybookWithRelations }) {
  const [open, setOpen] = useState(false)

  return (
    <article className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
      <button onClick={() => setOpen(!open)} className="w-full text-left">
        <div className="flex flex-wrap items-center gap-2">
          <ConfidenceBadge level={playbook.confidence} />
          <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
            {playbook.contributor?.name ?? 'Unknown'} · {playbook.company_slug ?? '—'}
          </span>
        </div>
        <h4 className="mt-2 text-lg font-semibold">{playbook.one_sentence}</h4>
      </button>

      {open && (
        <div className="mt-4 border-t border-[var(--border)] pt-2">
          <Field label="What we tried" value={playbook.what_we_tried} />
          <Field label="Use this when" value={playbook.use_when} />
          <Field label="Do NOT use this when" value={playbook.do_not_use_when} />
          <Field label="What worked" value={playbook.what_worked} />
          <Field label="What did not work" value={playbook.what_did_not_work} />
          <Field label="Inputs required" value={playbook.inputs_required} />
          <Field label="Outputs produced" value={playbook.outputs_produced} />
          <Field label="Evidence" value={playbook.evidence} />
          <Field label="Customize it by" value={playbook.customization} />
          <Field label="Open questions" value={playbook.open_questions} />
          <Field label="Owner and last reviewed" value={playbook.owner_reviewed} />

          {playbook.assets.length > 0 && (
            <div className="mt-4">
              <div className="font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
                Tools and assets
              </div>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {playbook.assets.map((a) => (
                  <li key={a.id}>
                    {a.url ? (
                      <a href={a.url} target="_blank" rel="noreferrer" className="underline">
                        {a.label || a.url}
                      </a>
                    ) : (
                      <span>{a.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
```

- [ ] **Step 2: Write the brief panel**

Create `components/BriefPanel.tsx`:

```tsx
'use client'

import { useEffect, useState } from 'react'
import type { Brief } from '@/lib/prompts/schemas'

export function BriefPanel({ jtbdId, orgName }: { jtbdId: string; orgName: string }) {
  const [brief, setBrief] = useState<Brief | null>(null)
  const [stale, setStale] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function load(regenerate = false) {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/brief/${jtbdId}${regenerate ? '?regenerate=1' : ''}`,
        { method: 'POST' },
      )
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not generate the brief.')
      setBrief(json.brief)
      setStale(Boolean(json.stale))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jtbdId])

  return (
    <section
      className="rounded-lg border-2 p-6"
      style={{ borderColor: 'var(--navy)', background: 'var(--surface)' }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">For {orgName}</h2>
        <button
          onClick={() => load(true)}
          disabled={loading}
          className="font-[family-name:var(--font-space-mono)] text-xs underline disabled:opacity-50"
        >
          {loading ? 'Working…' : 'Regenerate'}
        </button>
      </div>

      {stale && (
        <p className="mt-2 text-sm" style={{ color: 'var(--persimmon)' }}>
          New playbooks have landed since this was written. Regenerate to include them.
        </p>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      {loading && !brief && <p className="mt-4 text-sm text-[var(--ink-muted)]">Reading the hive…</p>}

      {brief && (
        <div className="mt-4 flex flex-col gap-5">
          <p>{brief.what_it_is}</p>
          <p>{brief.why_now}</p>

          {brief.hive_learnings.length > 0 && (
            <div>
              <h3 className="font-semibold">What the hive learned</h3>
              <ul className="mt-2 list-disc pl-5">
                {brief.hive_learnings.map((l, i) => (
                  <li key={i}>
                    {l.point}{' '}
                    <a href={`#playbook-${l.playbook_id}`}
                      className="font-[family-name:var(--font-space-mono)] text-xs underline">
                      source
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {brief.avoid.length > 0 && (
            <div>
              <h3 className="font-semibold">What to avoid</h3>
              <ul className="mt-2 list-disc pl-5">
                {brief.avoid.map((a, i) => (
                  <li key={i}>
                    {a.point}{' '}
                    <a href={`#playbook-${a.playbook_id}`}
                      className="font-[family-name:var(--font-space-mono)] text-xs underline">
                      source
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="font-semibold">Start here</h3>
            <ol className="mt-2 list-decimal pl-5">
              {brief.first_steps.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </div>

          {brief.who_to_talk_to.length > 0 && (
            <div>
              <h3 className="font-semibold">Who to talk to</h3>
              <ul className="mt-2 list-disc pl-5">
                {brief.who_to_talk_to.map((w, i) => (
                  <li key={i}><strong>{w.contributor}</strong> — {w.why}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
```

- [ ] **Step 3: Write the page**

Create `app/library/[slug]/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdBySlug, getPlaybooksForJtbd } from '@/lib/retrieval/jtbd'
import { BriefPanel } from '@/components/BriefPanel'
import { PlaybookCard } from '@/components/PlaybookCard'
import type { Org } from '@/lib/types'

export default async function LibraryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const supabase = await createServerClient()

  const jtbd = await getJtbdBySlug(supabase, slug)
  if (!jtbd) notFound()

  const { data: { user } } = await supabase.auth.getUser()
  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user!.id).single()
  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile!.org_id).single<Org>()

  const playbooks = await getPlaybooksForJtbd(supabase, jtbd.id)

  return (
    <main className="mx-auto max-w-4xl p-8">
      <Link href="/dashboard"
        className="font-[family-name:var(--font-space-mono)] text-xs underline">
        ← Library
      </Link>

      <header className="mt-4 mb-8">
        <h1 className="text-5xl font-semibold">{jtbd.title}</h1>
        <p className="mt-3 text-[var(--ink-muted)]">{jtbd.so_that}</p>
      </header>

      {/* Layer 1 — human guide */}
      {jtbd.guide_md && (
        <section className="mb-8 rounded-lg bg-[var(--surface-muted)] p-6">
          <pre className="whitespace-pre-wrap font-[family-name:var(--font-poppins)] text-sm">
            {jtbd.guide_md}
          </pre>
        </section>
      )}

      {/* Layer 2 — personalized AI brief */}
      <BriefPanel jtbdId={jtbd.id} orgName={org?.name ?? 'your company'} />

      {/* Layer 3 — verbatim playbooks */}
      <section className="mt-10">
        <h2 className="mb-4 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          {playbooks.length > 0
            ? `${playbooks.length} playbook${playbooks.length === 1 ? '' : 's'} from the hive`
            : 'No playbooks yet'}
        </h2>

        {playbooks.length === 0 ? (
          <div className="rounded-lg border-2 p-6" style={{ borderColor: 'var(--gap)' }}>
            <p className="font-semibold">Nobody in the hive has documented this job yet.</p>
            <p className="mt-2 text-sm text-[var(--ink-muted)]">
              The brief above is general guidance, not hive-validated experience. If you run
              this, contribute what you learned so the next founder gets the real thing.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {playbooks.map((p) => (
              <div key={p.id} id={`playbook-${p.id}`}>
                <PlaybookCard playbook={p} />
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
```

- [ ] **Step 4: Verify the full slice end to end**

Run `npm run dev`. Sign in, complete onboarding, open a job with playbooks (e.g. *Outbound: list building and account research*).

Expected:
1. The brief generates and renders with citations that jump to the playbooks below.
2. Every source link resolves to a playbook on the page.
3. Playbooks expand to show all fields including `Do NOT use this when`.
4. Opening a zero-coverage job (*Positioning and messaging*) shows the gap state and a brief that openly says nobody has run this.
5. Reloading the page returns the cached brief instantly, with no second API call.

- [ ] **Step 5: Verify prompt caching is actually working**

Open the same job from two different org accounts. In the Vercel/server logs, confirm the second call reports a non-zero `cache_read_input_tokens`. If it is zero, something volatile leaked into the corpus block — check `serializeCorpus` for org-specific content.

- [ ] **Step 6: Commit**

```bash
git add app/library components/BriefPanel.tsx components/PlaybookCard.tsx
git commit -m "feat: add JTBD detail with guide, personalized brief, and playbooks"
```

---

## Definition of Done

- [ ] `npm test` passes with every test in the plan green
- [ ] `npm run import -- "brand-files/GTM In A Box – Data Collection (1).xlsx"` run twice produces an identical row count
- [ ] ~34 playbooks and 15 library jobs visible in the database, with quarantined rows excluded from the library
- [ ] A new user can sign up, onboard, open a job, and read a brief that cites real playbooks
- [ ] Two orgs opening the same job produce a cache read on the second call
- [ ] Zero-coverage jobs render honestly rather than improvising hive knowledge
