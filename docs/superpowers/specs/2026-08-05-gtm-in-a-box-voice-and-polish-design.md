# GTM-in-a-Box — Phase 4: Voice and Polish

Date: 2026-08-05
Status: approved, not yet implemented

## 1. Why

The 2026-08-05 project review produced one dominant complaint, stated three
different ways:

- "It's over-indexing on exactly what we input it."
- "What to avoid is literally just saying things that we did, rather than
  saying here's what you should not be focusing on right now."
- "What would be a great answer is: here are the first actions you should take
  … and *then* say no one in the hive has done exactly this."

Plus two smaller ones: the chat output renders `**bold**` as literal asterisks
("it's just ugly"), and the dashboard always generates a personalized block
whether you asked for it or not.

The room settled on **Claude-forward, hive-backed** — the opposite of the
current ordering — and on keeping the database as raw data that the model
narrativizes at output time, rather than rewriting stored entries.

## 2. Root cause

The complaint is not a prompt-wording problem. It is enforced by the schema.

`briefSchema` (`lib/prompts/schemas.ts`) defines both `hive_learnings` and
`avoid` as `{ point, playbook_id }` with `playbook_id` **required and
non-empty**. The model therefore cannot express "don't over-invest in paid
acquisition at your stage" as general guidance — every warning must be pinned
to a playbook someone entered. Restating our own tactics back as warnings is
the only behaviour the schema permits.

The ordering complaint has two causes. `BRIEF_SYSTEM` rule 2 and `CHAT_SYSTEM`
rule 2 both instruct the model to lead with a coverage disclaimer; `chat.ts`
says it explicitly — "say so plainly in your first sentence". And `BriefPanel`
renders `what_it_is → why_now → hive_learnings → avoid → first_steps`, putting
evidence above action.

So Claude-forward requires a schema change, a prompt change, and a render-order
change together. Any one alone will not move it.

## 3. Brief schema

### 3.1 New shape

| field | change |
| --- | --- |
| `situation` | **new**. Replaces `what_it_is` and `why_now`. A narrative paragraph about this company at this stage. |
| `first_moves` | was `first_steps: string[]`. Now `{ move, playbook_id }[]`. |
| `hive_learnings` | unchanged: `{ point, playbook_id }[]`, citation required. |
| `avoid` | `{ point, playbook_id }[]`, citation **optional**. |
| `who_to_talk_to` | unchanged. |

`what_it_is` is removed rather than reworded. The reader has already clicked
into the job and the page shows its title and `so_that` above the panel; a
generic definition of the job is filler, and filler is what "over-indexing"
and "wordy" describe.

### 3.2 Representing "uncited"

An uncited point carries `playbook_id: ""` — an empty string, not `null` and
not an absent key.

Structured outputs already reject `minLength` and `minItems`, and nullable /
union types are not something this codebase has exercised. An empty string is a
shape known to pass. The Zod schema keeps `playbook_id: z.string()` (no
`.min(1)`) and treats `""` as uncited.

`playbook_id` is permissive at parse time for **every** section, including
`hive_learnings` where a citation is conceptually mandatory. Enforcing it in
Zod would turn a minor model slip into a 502 for the whole brief; §3.3 handles
it instead, where the failure is one dropped bullet.

`first_moves`' array-level `.min(1)` stays in Zod only, as `first_steps`' does
today — JSON Schema for structured outputs cannot express it.

### 3.3 Citation validation

Brief citations are currently **not** validated against an allowlist. Chat runs
every `[[pb:id]]` marker through `parseCitations`, which drops ids that were
never injected; the brief path only Zod-checks that `playbook_id` is a
non-empty string, so a hallucinated id renders as a live `source` link.

Adding an "uncited" concept to that same field is the moment to close it. After
`briefSchema.safeParse` succeeds, the route sanitizes against the ids actually
injected into the prompt — the **published** playbooks, matching
`serializeCorpus`'s own filter:

- id present and in the allowlist — left alone, anywhere.
- id present and not in the allowlist:
  - in `hive_learnings`, **drop the point**. That section asserts something a
    named person did; an uncitable claim there is a fabrication about someone's
    experience.
  - in `avoid` and `first_moves`, **downgrade to `""`**. The advice may still
    be sound; only the attribution was invented.
- `playbook_id === ""`:
  - in `avoid` and `first_moves`, left alone. This is a general-practice point,
    not a failed citation.
  - in `hive_learnings`, **drop the point**, for the same reason as an unknown
    id: a hive-learning with no source is a claim about someone's experience
    that nothing backs. This is the case §3.2 deliberately does not enforce in
    Zod.

The sanitized object is what gets cached and returned, so a bad citation cannot
survive into the cache.

## 4. Prompts

### 4.1 `BRIEF_SYSTEM`

Rule 2 inverts. Lead with the answer; note coverage gaps afterward and only
where they change what the founder should do. Never open with a disclaimer.

New rules:

- General practice is permitted in `avoid` and `first_moves`, marked uncited.
  It must never be phrased as something the hive ran.
- `situation` is about this company at this stage. It is not a definition of
  the job.
- `avoid` names traps *this* company is plausibly about to walk into, given
  their stage and motion. It is not a restatement of what other companies
  tried. Where a hive playbook's "do not use when" genuinely excludes this
  company, cite it; otherwise reason forward and leave it uncited.

Rules 3–6 (no paraphrasing, respect "do not use when", rank by confidence, be
concrete) survive unchanged. They are what keeps Claude-forward from becoming
Claude-only.

### 4.2 `CHAT_SYSTEM`

Rule 2 inverts the same way: answer with concrete actions first, then say what
the hive has and hasn't run. The current wording — "say so plainly in your
first sentence" — is deleted.

Rule 1 (cite every claim about what worked) and rule 3 ("do not use when")
survive. Added: where a playbook names a specific tool or a specific
contributor who would know, say so — "here's a tool Rayyan liked at this stage"
was raised in review as the shape of a good answer.

### 4.3 Suggestions

`SUGGESTIONS_SYSTEM` is unchanged. Its output is one sentence per card and was
not part of the complaint.

## 5. Rendering

### 5.1 `BriefPanel` order

`situation` → **First moves** → What the hive learned → What to avoid → Who to
talk to.

The brief's `first_steps` heading is currently "Start here", which collides
with the dashboard's `SuggestionCards` heading. It becomes "First moves".

### 5.2 Provenance marker

Per point:

- cited — the existing `source` link to `#playbook-<id>`.
- uncited — a muted `general practice` tag, same type scale, no link.

This applies to all three point lists — `first_moves`, `hive_learnings`, and
`avoid` — though after §3.3's sanitizing, `hive_learnings` will only ever
contain cited points.

`first_moves` and `avoid` mix cited and uncited points in one list, ordered by
usefulness rather than grouped by provenance. Grouping was considered and
rejected: it rebuilds the proven/unproven wall that makes the output read as
hedgy, and pushes hive content back above the advice.

### 5.3 Markdown

`react-markdown` renders chat message text and the brief's `situation`.

Citations compose *inside* the renderer, not by splitting text first. Splitting
on `[[pb:id]]` and markdown-rendering each fragment breaks any list item or
bold span that contains a citation — which is exactly where the model puts
them, since the prompt asks for the marker immediately after the sentence it
supports.

Mechanism: a remark plugin walks mdast `text` nodes and rewrites each valid
marker into a `link` node with `url: "cite:<id>"`. A custom `a` component
renders `cite:` hrefs as the source chip and everything else as a normal link.
Markers whose id is not in the allowlist are removed, preserving today's
`parseCitations` guarantee.

Two details that fail silently if missed:

- react-markdown's default `urlTransform` strips unknown protocols, so `cite:`
  URLs become empty. A custom `urlTransform` must pass `cite:` through
  unchanged.
- `CitedText` currently relies on `whitespace-pre-wrap` for line breaks.
  Markdown handles breaks itself; leaving both on double-spaces the output.

**Raw HTML stays disabled.** This is react-markdown's default, but it is
recorded here as a rule rather than left as a default: Phase 5 ingests
arbitrary uploaded documents into model context, and `rehype-raw` is the
obvious-looking fix the first time a pasted document renders with visible
tags. It would be an XSS vector on attacker-supplied content.

## 6. Cache invalidation

Cached briefs are keyed on `corpus_hash` + `profile_hash`; cached suggestions
on `profile_hash`. Neither covers the prompt. Without a change, rewriting the
voice leaves every already-generated brief serving the old voice — and the
brief route does not even mark it stale, because neither hash moved.

`PROMPT_VERSION` is added to `lib/prompts/model.ts` and stored on both tables.

**A version mismatch is a cache miss, not staleness.** The distinction is the
point. Staleness is correct for new playbooks: the reader sees real content and
gets nudged to refresh. It is wrong for a voice change, where the cached
content is precisely what we are trying to stop showing.

This earns its keep beyond the initial rewrite. The prompt will be tuned
repeatedly before the 2026-08-11 demo, and without a version column each tweak
needs a manual SQL wipe before it is visible.

### 6.1 Migration

`supabase/migrations/2026-08-05-prompt-version.sql`:

```sql
begin;

alter table briefs       add column if not exists prompt_version text not null default '';
alter table suggestions  add column if not exists prompt_version text not null default '';

-- Both tables are caches, not records. Every stored brief predates the
-- situation/first_moves shape and every stored suggestion predates the new
-- voice, so clearing them is the migration — not data loss.
delete from briefs;
delete from suggestions;

commit;
```

Applied by the repo owner, as with every prior migration.

Because the migration empties both tables, no cached row ever has the old
shape, so `BriefPanel` needs no compatibility branch for `what_it_is`.

## 7. Regenerate on "Start here"

`SuggestionCards` gains a Regenerate link in its section header, hitting
`/api/suggestions?regenerate=1`.

Suggestions are already cached on `profile_hash` (`app/api/suggestions/route.ts`),
so the dashboard is not spending a model call per page view — the review's
"I don't want it to always generate this" was a UX objection, not a cost one.
The section keeps generating on first visit, because it is the on-ramp and the
one screen that demonstrates the product knows who you are.

It reuses `BriefPanel`'s in-flight guard so a double click cannot fire two
overlapping generations.

## 8. Asset URLs

Review reported that Notion links appear as plain text and that four of one
contributor's assets are missing.

`PlaybookCard` already renders any asset whose `url` matches `^https?://` as a
real anchor, so rendering is not the fault. This is data or import: a URL
sitting in `label` with `url` null, or an importer column mismatch.

Diagnose before changing anything — query live for assets with a null `url` or
a `label` that looks like a URL, then check the importer's column mapping. Fix
follows the diagnosis; it is not specified in advance here.

## 9. Testing

Unit, no browser tests.

- Prompt builders: the new fields serialize; `situation` and `first_moves`
  appear in the request; the corpus block still carries the single
  `cache_control` breakpoint and nothing dynamic precedes it.
- Schema: uncited points (`""`) validate; `first_moves` requires at least one
  entry; the JSON Schema carries `additionalProperties: false` on every object
  and contains no `minItems` / `minLength`.
- Citation sanitizing: an unknown id is dropped from `hive_learnings`,
  downgraded to `""` in `avoid` and `first_moves`, and `""` is never treated as
  a failed citation.
- Cache: a `prompt_version` mismatch regenerates rather than serving; a
  `corpus_hash` change still marks stale and still serves.
- Markdown: a citation chip survives inside a list item and inside bold; an
  unknown id produces no chip; raw HTML in the source text is not rendered as
  HTML; `cite:` URLs survive `urlTransform`.

## 10. Out of scope

- Rewriting stored playbook entries. The database stays raw data the model
  narrativizes; this was decided explicitly in review.
- Contribute form, projects UI, account and team screens — Phases 5 and 6.
- The effort sweep, which wants Majordomo's measurements first (Phase 7).
- No form is touched in this phase, so the `lib/form-values.ts` echo
  requirement does not apply here.
