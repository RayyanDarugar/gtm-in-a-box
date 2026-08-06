# Phase 5 — Ingestion

**Goal:** Let a founder hand the app a document — a meeting transcript, a strategy doc, a deck — and get back draft playbooks they only have to correct, instead of a blank sixteen-field form they have to fill.

**Status:** design approved 2026-08-06, not yet planned or built.

**Not in the Aug 11 demo.** This ships after the presentation, so nothing here is scoped around that date.

---

## The problem

Contributing a playbook today means filling seventeen inputs from memory. The evidence that this is too much is already in the data: 10 of 34 playbooks are quarantined behind `[NEED FROM RAYYAN]` markers, and 5 of 15 categories have no live coverage at all. The knowledge exists — it is in transcripts, docs and decks people already wrote — but the form is the bottleneck between having it and it being in the hive.

There is a second, quieter gap. `org_context_docs` is read by all three prompt paths — `app/api/brief/[jtbdId]/route.ts`, `app/api/chat/route.ts`, and `app/api/suggestions/route.ts` each pull `extracted_text` into the model's context — but **nothing in the app has ever written a row to it**. The table and the wiring were built; the intake half was never done. So company context can only reach a prompt if someone inserts SQL by hand.

Both gaps are the same missing capability: there is no way to get a document into this system.

---

## Scope

**In:**
- Pasted text and PDF as inputs.
- Two destinations from one intake: draft playbooks, or an org context document.
- One document producing several candidate playbooks.
- A selection step, drafts saved as `needs_review`, and a review list to finish them.

**Out:**
- DOCX and PPTX. Both are real formats people use, but PDF covers "doc" and "deck" for anyone who exports to share, and each additional parser is a dependency for a narrower case. Revisit if people actually hand over `.docx`.
- OCR. A scanned or image-only PDF extracts nothing. This is detected and reported clearly rather than silently producing an empty extraction; making it *work* is a different order of problem.
- Storing original files. See "Extract and discard" below.
- Any change to how playbooks are read, ranked, or rendered. This phase only adds a way in.

---

## Decisions

### One intake, two destinations

`/contribute` gains an upload panel above the existing `PlaybookForm`. You paste text or choose a PDF, then say what it is:

```
paste text ─┐
            ├─→ extractText() ─→ string ─→ ┌─→ "a playbook I ran"  → extractPlaybooks() → candidates
PDF file   ─┘                              └─→ "context about us"  → org_context_docs
```

The context-doc path has **no LLM call**. It inserts `kind`, `label`, `extracted_text`, and `storage_path: null`, and every subsequent brief, chat reply and suggestion set is better for it. It is a small amount of work for a table that has been sitting wired-up and empty since it was built.

The playbook path is where the design effort goes.

### Extract and discard

We parse the document in the request, keep the text, and never store the file. No storage bucket, no bucket RLS policies, no orphaned-file cleanup, and no second place company data lives. `org_context_docs.storage_path` stays null.

The cost is that re-running extraction later with a better prompt means asking for the document again. That is acceptable: re-uploading is cheap, and a storage bucket is not.

### One document, several candidates

A forty-minute transcript routinely contains three distinct things that worked. Extracting one and dropping the rest would make ingestion save five minutes instead of an hour.

So extraction returns an array. The user sees one card per candidate with a one-line summary, ticks the ones worth keeping, and only those are saved. Junk candidates are never written.

### Drafts are `needs_review` playbooks, not a new table

`needs_review` playbooks are already excluded from every prompt — `lib/retrieval/jtbd.ts` filters to `status = 'published'` before anything reaches a model. **The `playbooks` table already is a drafts table.** An extracted candidate saved as `needs_review` is invisible to briefs and chat until a human finishes it.

This is why there is no `playbook_drafts` table in this design. A second half-playbook shape would have to be kept in sync with the real one forever, and it would duplicate a quarantine that already works.

### Gaps are markers, and markers are self-enforcing

The spreadsheet importer already has this convention and it works. `PLACEHOLDER = /\[NEED\b/i` in `lib/import/normalize.ts` matches any `[NEED...]` marker; `lib/import/playbooks.ts:60` computes `needsReview = confidence.needsReview || hasPlaceholder(allValues)` and sets `status` from it. Ingestion adopts the same convention rather than inventing a parallel one.

A field the model cannot ground in the document gets the literal string `[NEED FROM YOU] <what is missing>`. Because `hasPlaceholder` sees it, the playbook saves as `needs_review` and cannot reach a prompt. When the human clears the markers and saves, it publishes. The status transition *is* the review step — there is nothing extra to build and nothing to remember.

Note that the in-app contribute form currently ignores all of this and publishes straight to `status: 'published'`. That is correct for a hand-typed contribution, where there is no model to distrust. It stays as it is; ingestion is the path that needs the gate.

---

## The extraction contract

### Candidate shape

One candidate carries every free-text field of `playbookFormSchema` as a string, plus:

- `jtbd_slug` — chosen from the supplied catalog, never invented. Takes the place of the form's `jtbd_id`, which is a database id the model has no way to know; it is resolved to an id on save.
- `summary` — one line, shown on the selection card. Not persisted.
- `motions` — an array of motion slugs, validated against `MOTIONS` the same way `parsePlaybookForm` validates them.

`confidence` is carried as **raw text rather than the enum**, so it can hold a marker. `normalizeConfidence` converts it on save, exactly as the spreadsheet path does.

Structured-output rules from the project's global constraints apply unchanged: `additionalProperties: false` on every object, and no `minItems` or `minLength` anywhere in the JSON Schema. Length constraints live in Zod only.

### Marker discipline

This is the decision that determines whether the feature is useful or merely thorough. Marker-spamming all twelve optional fields would mean clearing twelve markers to publish anything, and people would stop using it.

**Required fields — `one_sentence` and `what_we_tried` — must be grounded in the document.** If the model cannot fill them, the candidate is not a playbook and is not emitted. They never carry a marker.

**`confidence` always carries a marker.** Whether a tactic was unproven, directional, validated once, or repeated successfully is a claim about the contributor's own results. Documents rarely state it and a model must not guess it — an invented `repeated_successfully` is exactly the kind of false authority the whole citation-sanitizing design exists to prevent.

This has a useful consequence. `normalizeConfidence` returns `needsReview: true` for a placeholder, so **every extracted playbook starts quarantined by construction**, enforced by the data rather than by anyone remembering to set a flag. It also closes a real hole: `normalizeConfidence(null)` returns `needsReview: false`, so a candidate with merely *absent* confidence would have published immediately.

**Optional fields get a marker only when the document gestures at something without stating it.** A transcript that says "the results were good" but never gives a number earns `[NEED FROM YOU] the actual numbers`. A field the document is simply silent about stays null.

### Nothing the model returns is trusted

`jtbd_slug` is validated against the real catalog, and a candidate citing a slug that was never supplied is dropped — the same guarantee `sanitizeBriefCitations` gives the brief path. Candidates missing a required field are dropped. Links the model surfaces go into `assets_raw` and through the existing `extractAssets`.

### Prompt structure

Block order is `system → jtbd catalog (cached) → document`. The catalog is identical across every user and every upload, so it carries the single `cache_control` breakpoint; the document is the dynamic tail. This is the same rule every other call path in the app follows, and it gets the same regression test that `lib/prompts/__tests__/brief.test.ts` has.

`ingest` joins the `CallPath` union in `lib/prompts/model.ts` with its own `MAX_TOKENS` entry. It is the most token-hungry call in the app — the entire document goes into the prompt — which also makes it the one Majordomo will most want to measure in Phase 7.

---

## Built for the MCP server

Phase 7 adds an MCP server so Claude can contribute to the hive by pointing at a file. That is a later phase, but two choices have to be made now or they become a rewrite.

**All logic lives in `lib/ingest/` as plain functions with no Next.js or React dependency:** `extractText`, `buildIngestRequest`, `parseCandidates`, `sanitizeCandidates`, `candidateToRow`.

**The web UI reaches them through API routes, not server actions.** `POST /api/ingest/extract` takes `{ text }` and returns candidates without writing anything; `POST /api/ingest/save` takes the selected candidates and writes them. A server action is reachable only from a React form, so an MCP tool would have to duplicate the whole path.

Phase 7 then has two doors: call the HTTP routes, or import `lib/ingest/` directly. The extraction contract is defined once either way.

One consequence is worth taking now: **the MCP path never needs PDF parsing.** Claude reads the file itself and passes text, so `extractText`'s PDF branch is a convenience for web upload, not part of the core contract. This keeps Phase 7 from re-implementing a parser it does not need.

Authentication for the MCP path is Phase 7's problem. Nothing here should preclude it — the routes use the normal Supabase session, and a token path can be added alongside.

---

## Surfaces

All on `/contribute`, above the existing form:

1. **Upload panel** — a textarea, a file input, and the destination choice.
2. **Candidate list** — one card per candidate: summary, proposed category, and which fields came back as markers. Tick to keep.
3. **"Needs your review (N)"** — the contributor's own `needs_review` playbooks, each linking into the normal prefilled `PlaybookForm`. Clearing the markers and saving publishes it. A draft can also be discarded outright.

All three are thin components. Per the project's test constraints they are verified by hand, not by tests.

---

## Failure modes

**A PDF with no text layer.** The most likely real failure — a scanned or exported-as-image deck yields nothing. The message must say *that*: "This PDF has no selectable text — it may be a scan. Paste the text instead." Not "extraction failed."

**Zero candidates.** A normal outcome, not an error. "Couldn't find a playbook in this — it may be too short, or not about something you ran."

**A document past the token budget.** Rejected with its size named, rather than silently truncated into a worse extraction the user cannot diagnose.

**Model output that fails validation.** Returns 502, matching the brief route's existing behaviour.

**A candidate that survives extraction but is wrong.** This is why there is a selection step and a review gate rather than direct publication. Being wrong is expected; reaching a prompt while wrong is not.

---

## Testing

Everything in `lib/ingest/` is unit-tested in `.test.ts` files, per `vitest.config.ts` including only `**/__tests__/**/*.test.ts`:

- `sanitizeCandidates` against a fake catalog: invalid slug dropped, missing required field dropped, valid candidate untouched, input not mutated.
- The marker → `needs_review` decision, including the case that motivates it: absent confidence versus placeholder confidence.
- `candidateToRow` mapping, including confidence normalization and asset extraction.
- A cache-breakpoint regression test on the request builder: exactly one cached block, at index 0, containing no document text.
- `extractText` against a small committed fixture PDF, plus pasted-text passthrough.

The three components are not tested — `.test.tsx` files do not run in this project, and React components are kept thin for that reason.

---

## Token budget

**Input cap: 120,000 characters**, rejected above that with the size named. A forty-minute transcript runs roughly 6,000–8,000 words, or about 40,000–55,000 characters, so this leaves comfortable headroom for a long strategy doc while keeping a single upload's cost bounded and predictable.

**`MAX_TOKENS.ingest`: 16,000.** Higher than any existing call path, because the output is several candidates each carrying a dozen-plus text fields — the existing paths top out at 12,000 for `handoff`, which emits one object.

Both numbers are starting points chosen from the shape of the data, not measurements. The first task that touches this should run one real transcript through and confirm the cap is not clipping legitimate documents and that 16,000 is not truncating a three-candidate extraction mid-object. Adjust and record the measured figures rather than leaving these as folklore.
