# GTM-in-a-Box — Design Spec

**Date:** 2026-08-03
**Author:** Rayyan Darugar (+ Claude)
**Status:** Approved for implementation planning

---

## 1. Problem & Users

**User:** a founder or co-founder at a very early-stage company in the super{set} / Signal portfolio.

**Problem:** they don't know what they don't know about go-to-market. They sink time into work that is inefficient, already solved by someone else in the hive, or simply not the right thing to be doing at their stage.

**Solution:** a guided library of what the hive has actually done — real playbooks with real evidence — personalized to the founder's company by an LLM, with citations back to the person who ran it.

**Framing:** "startup tour guide" / "startup starter kit." This is one wedge of an eventual super{set}-wide knowledge base; a legal wedge and others are expected to land in the same shell later, selected by a top-level nav switch. Nothing in this design should make that harder, but nothing in this build implements it either.

**Success criteria:**

1. A founder completes onboarding and immediately sees a ranked set of GTM motions relevant to their stage and company type.
2. Opening any motion produces guidance grounded in real hive work, with visible attribution and confidence.
3. The founder can export a handoff document that makes their own Claude useful on that motion.
4. A hive member can contribute a new playbook without leaving the app.

---

## 2. Scope

### In scope

- Company onboarding and context capture (form + document upload + URL scrape)
- Library of 15 canonical Jobs-To-Be-Done, each backed by real playbooks
- Per-company AI brief for each JTBD, cached with regeneration
- Chat, grounded in the same corpus, with citations
- Suggested actions ranked by company stage / type / motion
- Handoff markdown export (portable `.md` that doubles as a Claude Skill)
- Hive directory (who to talk to about what), derived from playbook data
- In-app contribution of new playbooks
- Idempotent importer from the `GTM In A Box – Data Collection` XLSX

### Explicitly out of scope

Deferred by explicit decision, recorded here so they are not silently dropped:

- **HubSpot / CRM integrations** — future spec.
- **Folding in Hawser** — to be presented to Vivek as a future decision. Different databases, architecture, and access requirements.
- **Agentic actions** — the app advises and generates documents. It does not execute GTM actions on the user's behalf.
- **Content visibility gating** — signup is open and all knowledge-base content is readable by any signed-up user. A dormant `visibility` column exists in the schema so a gate can be added later without a migration, but no gating logic is built.
- **Vector / embedding-based retrieval** — see §5.

---

## 3. Stack

| Layer | Choice | Rationale |
|---|---|---|
| Framework | Next.js 16 (App Router), React 19 | Matches the MethodMarketing project |
| Styling | Tailwind 4 + shadcn | Same |
| Database / Auth / Storage | Supabase | Same |
| Hosting | Vercel | Same |
| LLM | `claude-sonnet-5` via `@anthropic-ai/sdk` | See §6 |
| Validation | Zod | Every API boundary and structured-output shape |
| Testing | Vitest | Same |

Matching MethodMarketing's stack exactly is deliberate: there is a six-day deadline and no budget for learning new tooling.

### Environment variables

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY      # importer + server-side admin only, never client
ANTHROPIC_API_KEY
```

---

## 4. Data Model

### 4.1 Two meanings of "company"

The source spreadsheet uses `company_id` to mean *the portfolio company a playbook came from* (kana, checksum, sandfox). The application also needs *the tenant company that signed up*. These are different entities and get different tables: `companies` (knowledge base) and `orgs` (tenants).

### 4.2 Tenant tables

```sql
orgs
  id                uuid pk
  name              text not null
  slug              text unique not null
  description       text            -- what the product is
  problem_solved    text
  icp               text
  stage             stage_enum      -- matches the sheet's Stage values
  company_type      company_type_enum
  target_motions    text[]          -- slugs into `motions`
  invite_code       text unique not null
  created_at        timestamptz default now()

profiles
  id                uuid pk references auth.users(id)
  org_id            uuid references orgs(id) not null
  full_name         text
  email             text not null
  created_at        timestamptz default now()

org_context_docs
  id                uuid pk
  org_id            uuid references orgs(id) not null
  kind              text not null   -- 'upload' | 'url'
  label             text
  source_url        text
  storage_path      text            -- Supabase Storage path for uploads
  extracted_text    text not null
  created_at        timestamptz default now()
```

`stage_enum`: `pre_idea_concept`, `early_build_prelaunch`, `launched_early_traction`, `scaling`.
`company_type_enum`: `b2b_saas`, `consumer`, `dev_tool_infra`, `other`.

Both enums mirror the values already in use in the spreadsheet's `Companies` tab so imported reference companies and signed-up tenants are directly comparable.

### 4.3 Knowledge base tables

```sql
jtbd
  id                uuid pk
  slug              text unique not null
  title             text not null
  so_that           text not null   -- the plain-language line from Category Config
  stage_group       text not null   -- Foundation | Discovery | Presence | Demand
                                    -- | Pipeline | Partnerships | Operations
                                    -- | Measurement  (see §4.6)
  sort_order        int not null
  guide_md          text            -- nullable; human-written overview

motions
  slug              text pk         -- 'inbound-content-led', etc.
  label             text not null

companies                            -- knowledge-base reference companies
  slug              text pk          -- 'kana', 'checksum', ...
  name              text not null
  stage             stage_enum
  company_type      company_type_enum
  one_line_summary  text
  primary_motions   text[]
  notes             text

contributors
  id                uuid pk
  name              text not null
  normalized_name   text unique not null   -- trimmed, case-folded
  email             text
  bio               text

playbooks
  id                uuid pk
  source            text not null    -- 'sheet' | 'in_app'
  source_hash       text unique      -- content hash of the sheet row; null for in_app
  status            text not null    -- 'published' | 'needs_review'
  visibility        text not null default 'public'   -- dormant; see §2
  contributor_id    uuid references contributors(id)
  company_slug      text references companies(slug)
  jtbd_id           uuid references jtbd(id) not null
  motion_raw        text             -- original freetext, preserved
  one_sentence      text not null
  what_we_tried     text
  use_when          text
  do_not_use_when   text
  desired_outcome   text
  progress_signals  text
  inputs_required   text
  outputs_produced  text
  what_worked       text
  what_did_not_work text
  evidence          text
  confidence        confidence_enum
  customization     text
  owner_reviewed    text
  open_questions    text
  created_at        timestamptz default now()
  updated_at        timestamptz default now()

playbook_motions
  playbook_id       uuid references playbooks(id)
  motion_slug       text references motions(slug)
  primary key (playbook_id, motion_slug)

assets
  id                uuid pk
  playbook_id       uuid references playbooks(id) not null
  url               text
  label             text
  kind              text            -- 'tool' | 'repo' | 'template' | 'doc' | 'site'
```

`confidence_enum`: `unproven`, `directional`, `validated_once`, `repeated_successfully`. This is the ranking key and the trust badge — it is the mechanism by which "surface the best-done work first" is implemented.

### 4.4 Generated / session tables

```sql
briefs
  id                uuid pk
  org_id            uuid references orgs(id) not null
  jtbd_id           uuid references jtbd(id) not null
  content           jsonb not null   -- validated against the brief schema (§6.3)
  corpus_hash       text not null    -- hash of the playbook set used
  model             text not null
  created_at        timestamptz default now()
  unique (org_id, jtbd_id)

suggestions
  id                uuid pk
  org_id            uuid references orgs(id) unique not null
  content           jsonb not null
  profile_hash      text not null    -- invalidation key
  created_at        timestamptz default now()

chats
  id                uuid pk
  org_id            uuid references orgs(id) not null
  title             text
  created_at        timestamptz default now()

messages
  id                uuid pk
  chat_id           uuid references chats(id) not null
  role              text not null    -- 'user' | 'assistant'
  content           text not null
  citations         jsonb            -- playbook ids referenced
  created_at        timestamptz default now()
```

`corpus_hash` on `briefs` lets us detect that the underlying playbooks changed and surface a "this brief is stale" affordance, rather than silently serving guidance built on superseded evidence.

### 4.5 Row-level security

- Tenant tables (`orgs`, `profiles`, `org_context_docs`, `briefs`, `suggestions`, `chats`, `messages`): RLS scoped to the caller's `org_id`, resolved from `profiles`.
- Knowledge-base tables (`jtbd`, `motions`, `companies`, `contributors`, `playbooks`, `playbook_motions`, `assets`): readable by any authenticated user. Writes restricted to the service role and to the authenticated contribute endpoint.

### 4.6 The JTBD taxonomy

The 15 canonical categories come from the spreadsheet's `Category Config` tab and are authoritative. They are seeded as **data, not a hardcoded enum**, so adding a category is a row insert rather than a redeploy.

| # | Stage group | Title |
|---|---|---|
| 1 | Foundation | Initial GTM strategy & market context |
| 2 | Foundation | ICP definition and segmentation |
| 3 | Discovery | Buyer and customer discovery |
| 4 | Foundation | Positioning and messaging |
| 5 | Foundation | Brand and product marketing foundations |
| 6 | Discovery | Design-partner sourcing and recruitment |
| 7 | Discovery | Early-customer onboarding, feedback, and conversion |
| 8 | Presence | Website and landing pages |
| 9 | Demand | Founder-led content and organic storytelling |
| 10 | Demand | Social, community, and earned media |
| 11 | Pipeline | Outbound: list building and account research |
| 12 | Pipeline | Outbound: messaging and execution |
| 13 | Partnerships | Partnerships and business development |
| 14 | Operations | CRM, data, and lead operations |
| 15 | Measurement | Measurement |

Candidate additions identified but **not** added in this build, recorded for later: pricing & packaging; sales process (discovery → demo → close); sales collateral & demo assets; launch moments; paid acquisition & performance marketing.

**Known coverage gaps at import time.** Two categories have zero playbooks — *Positioning and messaging* (#4) and *Early-customer onboarding, feedback, and conversion* (#7). Four more have exactly one. These render as explicit, labelled empty states with a contribute call-to-action. They are never filled with improvised AI content presented as hive knowledge.

---

## 5. Retrieval

**Decision: curated taxonomy, no vector search.**

Each playbook is explicitly tagged to exactly one JTBD in the source data. Retrieval is therefore a join, not a similarity search:

- **Library card** → inject that JTBD's `guide_md` and all its published playbooks, in full.
- **Chat** → one Claude call classifies the question to 1–2 JTBD slugs, then inject those JTBDs' playbooks.

Rationale:

1. **Corpus size.** ~34 playbooks growing to maybe a few hundred. An entire JTBD's playbooks fit trivially in a 1M-token context.
2. **No second vendor.** Anthropic has no embeddings API. Vectors would mean adding Voyage or OpenAI — another key, another failure mode, another bill.
3. **Exact citations.** We know precisely which playbooks were injected, so attribution is exact rather than chunk-level guesswork.
4. **Curation beats similarity.** "Surface the best-done work first" is a `confidence` ordering — a deliberate editorial decision. Vector search would actively fight it by ranking on textual similarity instead.

**Growth path (not built now):** when the corpus outgrows whole-JTBD injection, add a Postgres `tsvector` full-text index for cross-JTBD chat search. Only consider pgvector beyond that. Document this in the repo README so the next maintainer knows the ladder.

---

## 6. LLM Integration

### 6.1 Model

`claude-sonnet-5`, defined as a single exported constant in `lib/prompts/model.ts` so it can be changed in one place.

- Thinking runs adaptive by default — **do not pass a `thinking` parameter**.
- **Do not pass `temperature`, `top_p`, or `top_k`** — Sonnet 5 rejects non-default values with a 400. Tone and variance are steered by prompt only.
- `output_config: { effort: 'high' }` on **every** call path through Phase 3. Effort tuning — sweeping the brief and suggestion paths down to `medium` for cost, or raising the brief path to `xhigh` if quality reads thin — is a Phase 4 task performed against real output, not a Phase 1 guess. Effort is set per call site from a single map in `lib/prompts/model.ts` so the sweep is a one-file change.
- **Stream every call** with a generous `max_tokens`. `max_tokens` caps thinking *plus* response text together; a tight budget truncates mid-answer. Use `.stream()` with `.finalMessage()` on non-UI calls so we get timeout protection without handling individual events.

### 6.2 Prompt caching — a spec-level constraint

Caching is a prefix match. Any byte change anywhere in the prefix invalidates everything after it. Every prompt in this application is assembled in exactly this order:

```
1. system            frozen — role, citation rules, tone, output contract
2. corpus            JTBD guide_md + its playbooks, verbatim   ← cache_control breakpoint
3. org context       company profile + context docs
4. task              the specific question / instruction
```

Layers 1–2 are identical for every org viewing the same JTBD, so the corpus caches across all tenants. Layers 3–4 are volatile and sit after the breakpoint.

**Minimum cacheable prefix on Sonnet 5 is 1024 tokens.** A fully-populated playbook row is roughly 600–1,200 tokens, so any JTBD with two or more playbooks caches comfortably. Single-playbook JTBDs may fall below the floor and silently not cache — acceptable, since there is little there to save.

**Silent invalidators to keep out of layers 1–2:** no `Date.now()`, no request IDs, no per-org interpolation, no unsorted JSON serialization. Playbooks must be serialized in a deterministic order (by `confidence` desc, then `id`).

### 6.3 Structured outputs

The brief and the suggestion set use `output_config.format` with a JSON schema so the UI renders deterministically rather than parsing prose.

Brief schema (shape, not final field names):

```
{
  what_it_is:        string,
  why_now:           string,   // tied to the org's stage
  hive_learnings:    [{ point: string, playbook_id: string }],
  avoid:             [{ point: string, playbook_id: string }],
  first_steps:       [string],   // 3 concrete actions
  who_to_talk_to:    [{ contributor: string, why: string }]
}
```

Every `hive_learnings` and `avoid` entry carries a `playbook_id`, so citations are structurally guaranteed rather than requested in prose and hoped for.

### 6.4 Grounding rules (system prompt)

1. Ground every claim about what worked in an injected playbook, and cite it.
2. Where the corpus is empty for a job, say so explicitly. Offer general guidance clearly labelled as not hive-sourced, and invite a contribution.
3. Never paraphrase a playbook's specifics into the brief body as if they were general advice — the brief synthesizes and personalizes; the playbooks below it carry the evidence.
4. Respect `do not use this when` — if a playbook's exclusion criteria match the reader's company, say so rather than recommending it.
5. Rank by `confidence`. A `repeated_successfully` playbook outranks an `unproven` one, and the difference is stated.

---

## 7. Features

### 7.1 Onboarding

Email + password via Supabase Auth. Open signup — no allowlist.

On signup the user either **creates a new org** or **joins an existing one via invite code**, so a co-founder lands in the same workspace with shared profile, briefs, and chat history.

Company context capture, all optional beyond name — the system must work with sparse input and improve as more is supplied:

- Product description, problem solved, ICP
- Stage and company type (dropdowns matching the enums)
- Target GTM motions (multi-select from `motions`)
- Free-text additional context
- Document upload (`.md`, `.txt`, `.pdf`) → text extracted into `org_context_docs`
- URL → fetched, stripped to text, stored the same way

### 7.2 Dashboard

Split pane, per the design session: roughly two-thirds library, one-third chat. Suggested-action cards sit above the library grid.

### 7.3 Library card

Fifteen cards grouped by stage band, each showing playbook count and the highest confidence level present. Zero-coverage cards render as labelled gaps with a contribute CTA.

Opening a card shows three layers, in order:

1. **Human guide** — `guide_md` rendered as-is when present. No AI involvement.
2. **"For your company"** — the AI brief (§6.3). Generated on first open, cached per `(org_id, jtbd_id)`, with an explicit regenerate control and a stale indicator when `corpus_hash` no longer matches.
3. **The playbooks** — verbatim and expandable. Each shows confidence badge, contributor, source company, `use this when`, `do NOT use this when`, what worked, what didn't, evidence, asset links, and `owner + last reviewed`.

**Assets are linked and explained, never embedded.** An asset renders as: what the tool does, why it worked, where it breaks, the signup link, and guidance on building a bespoke equivalent. The app never attempts to proxy or wrap another team's tool.

### 7.4 Chat

Streaming, persisted per org. Classify → inject → answer with citations. Citations link to the playbook in the library. When the corpus does not cover the question, the assistant says so plainly, answers as best it can with that caveat, and invites a contribution once the user has run it.

### 7.5 Suggested actions

Two stages:

1. **Deterministic pre-filter** — narrow the 15 JTBDs by the org's `stage`, `company_type`, `target_motions`, and coverage. Plain SQL and code; no LLM.
2. **LLM ranking** — one call ranks the candidates to a top 3–5, each with a one-line reason grounded in the org profile.

Cached per org, keyed on `profile_hash`, invalidated when the profile changes.

### 7.6 Handoff document

One markdown file per JTBD, containing:

- Valid skill frontmatter (`name`, `description`), so the file works three ways: pasted into any chat, saved as `CLAUDE.md`, or dropped into `.claude/skills/` as a `SKILL.md`
- The company profile
- Hive learnings distilled into instructions
- Explicit do/don't, drawn from `do not use this when`
- Real tool links with signup and usage notes
- A concrete first-task list

Delivered with both copy-to-clipboard and download.

### 7.7 Hive directory

Derived, not authored: `GROUP BY contributor × jtbd`, ordered by confidence. Renders as "who to talk to" both as a standalone page and inline in each brief's `who_to_talk_to`. Every playbook already carries an `owner + last reviewed` field for attribution.

### 7.8 Contribute

The Google Form's 20 fields as an in-app form, writing to `playbooks` with `source: 'in_app'` and `status: 'published'`. Contributor and company prefill from the session. No moderation queue in this build — an explicit decision consistent with open signup.

---

## 8. The Importer

The spreadsheet remains upstream during the build while other contributors keep filling the Google Form. The app owns writes from day one; the Sheet can be retired after the demo.

**Command:** a Node script run via `npm run import -- <path-to-xlsx>`, using the service-role key.

**Idempotency:** each sheet row's normalized content is hashed into `source_hash`. Re-running upserts on that key — new rows insert, edited rows update, nothing duplicates. The importer is expected to be run repeatedly as the Form fills up.

**Normalization — happens here, once, never in the UI:**

| Problem in source | Handling |
|---|---|
| `Validated Once` vs `validated once` vs `Validated once` | Case-folded and trimmed to `validated_once` |
| Multi-value motion: `Outbound-Sales-led, Founder-Sales-Led, PLG Self-Serve` | Split on comma → three `playbook_motions` rows |
| Freetext motion: `Other: B2C paid + organic (blended)` | Mapped to `other`; raw string preserved in `motion_raw` |
| JTBD literally `Other` | Mapped to a synthetic 16th `uncategorized` JTBD row (`sort_order: 999`), seeded by the importer rather than by `Category Config`. Excluded from the library grid and from the suggested-action candidate set; visible only in an admin view so the row can be recategorized by hand. |
| `[NEED FROM RAYYAN]` placeholders in confidence | Row imports with `status: 'needs_review'` and is **excluded from the injected corpus** — a placeholder must never be cited to a founder as fact |
| Contributor name whitespace variants (`Manav Johar ` / `Manav Johar`) | Trimmed and case-folded into `normalized_name` for dedup |
| Asset cells containing bare URLs, unhotlinked text, and prose | URL-extracted with a regex sweep; non-URL prose retained as the asset `label` |
| Trailing blank rows (the sheet has ~967 of them) | Skipped — a row is real only if the `Name` column is non-empty |

**Seeding:** the importer also seeds `jtbd` from the `Category Config` tab, `companies` from the `Companies` tab, and `motions` from a static list, all upsert-by-key.

**Guides:** per-function guides land as `content/guides/<jtbd-slug>.md`, committed to the repo. The importer reads that directory and populates `jtbd.guide_md`. A missing guide is not an error — the card simply renders brief + playbooks. This lets the guide-writer's work drop in without touching code, and their absence never blocks the demo.

---

## 9. Structure & Testing

### File layout

```
app/
  (auth)/                 sign-in, sign-up, join-by-invite
  onboarding/
  dashboard/              split pane: library + chat
  library/[slug]/         JTBD card detail
  hive/                   contributor directory
  contribute/
  api/
    brief/[jtbdId]/
    chat/
    suggestions/
    handoff/[jtbdId]/
    contribute/
    context/
lib/
  import/                 XLSX parsing + normalization  (heaviest test target)
  prompts/                model constant, prompt assembly, schemas
  retrieval/              JTBD → playbook selection, classification
  supabase/               typed clients (browser / server / service-role)
components/
content/guides/           <jtbd-slug>.md, committed
supabase/schema.sql
brand-files/              source XLSX + brand assets
docs/superpowers/specs/
```

Prompt construction lives in `lib/prompts/` as **pure functions** returning message arrays, so it is fully testable without an API key.

### What gets tested

- **Importer normalization** — the highest-value target, tested against the real XLSX. Confidence casing, multi-value motion splitting, `Other:` freetext, asset URL extraction, `[NEED FROM RAYYAN]` quarantine, blank-row skipping, contributor dedup, and re-run idempotency (import twice → identical row count).
- **Prompt assembly** — assert the `cache_control` breakpoint sits after the corpus and before org context; assert only the requested JTBD's playbooks are injected; assert playbook serialization order is deterministic; assert no `needs_review` playbook reaches the corpus.
- **Zod schemas** — every API request/response boundary and every structured-output shape.
- **Retrieval** — JTBD → playbook selection, including the zero-coverage path.

### What does not get tested

LLM output quality. That is eval work, not unit testing, and it does not fit the timeline. The structured-output schema plus the citation requirement provide the mechanical guarantees; human review provides the rest.

---

## 10. Build Order

Sequenced so a demo-worthy slice stands well before the deadline and later phases layer rather than bolt on.

| Phase | Deliverable | Why here |
|---|---|---|
| **0** | Scaffold, Supabase schema, importer, seed data | The knowledge base in Postgres is the moat. Nothing else can be validated until it exists. |
| **1** | Auth, onboarding, library grid, JTBD card with AI brief | **First demoable end-to-end slice.** Proves the core loop. |
| **2** | Chat, suggested actions | Completes the split-pane dashboard from the design session. |
| **3** | Handoff document, contribute form, hive directory | The living-system half. |
| **4** | Document/URL context ingestion, brand polish | Refinement. |

### Brand

Assets are in `brand-files/`: `brand.md` (a Peek scrape of superset.com — CSS despite the extension) plus the geometric shape icon set as PNGs.

Extracted tokens:

- **Type** — Poppins for all structural type (400/500/600); Space Mono for small body and captions. Scale: 12 / 14 / 16 / 18 / 20 / 24 / 40 / 48 / 80. Line height 1.2 on headings, 1.5 on body, 1.0 on mono.
- **Ground** — `#0e3245` dark navy; white and near-white surfaces (`#f8fcff`, `#f1f9ff`, `#f2f2f2`).
- **Accents** — persimmon `#ff6f50`, golden tainoi `#ffce58`, biloba flower `#b7adf0`, magic mint `#91eba8`, light salmon `#ff9a84`. These map to the shape icons shipped alongside.
- **Semantic use in this app** — confidence badges take the accent ramp (`unproven` → gray, `directional` → golden tainoi, `validated_once` → magic mint, `repeated_successfully` → persimmon). Zero-coverage gap states use light salmon.

The scrape dumps 34 colors with no hierarchy; **curate down to a working palette rather than importing wholesale.** Everything routes through CSS variables in `app/globals.css` so corrections stay a one-file change.

---

## 11. Open Items

1. ~~**Brand assets**~~ — **resolved.** Delivered in `brand-files/`; tokens extracted into §10. Poppins / Space Mono must be loaded via `next/font` in Phase 1 so type is right from the start; palette application can wait for Phase 4.
2. **Per-function guides** — being written in parallel. The `content/guides/` contract is defined; absence is non-blocking.
3. **Repository** — initialized locally. A public GitHub remote is still to be created and shared for collaboration. **Note before pushing:** the committed XLSX contains named portfolio-company strategy detail. Content being open was an explicit decision (§2), but a public push is the point at which it leaves the building.
4. **Collaborator lane** — a second developer is expected. Module boundaries (`lib/import/`, `lib/prompts/`, `app/api/`) are drawn so work can split cleanly, but no specific division has been agreed.
