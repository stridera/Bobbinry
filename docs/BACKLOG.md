# Engineering Backlog

Known work that is understood but not yet done. Each item says what is wrong,
why it matters, and what the fix looks like, so it can be picked up cold.
Items leave this file when they land; history is in git.

Last reviewed: 2026-12-25 (code review, dependency refresh and design pass).

## D. Verify / housekeeping

### D2. `@types/html-to-text` pinned to 9.x while runtime is 10.x
No v10 typings on DefinitelyTyped yet; compiles because the API is
compatible. Check `npm view @types/html-to-text version` occasionally and
bump `apps/api/package.json` when 10.x appears.

### D4. Major dependency upgrades held back
Each of these changes behaviour, so each needs its own pass:
- `postgres` 4: date handling and parameter types differ. Check every raw `sql`
  query that passes a date or an array.
- `stripe` 23: moves the default API version. Test checkout, renewals, refunds
  and webhooks against a sandbox first.
- `diff` 10: check the revision diff view once release notes exist.
- `pdfkit` 0.21: compare exported PDFs by eye.

`bun audit` still lists `domutils` (`cheerio`, `html-to-text`, `html-to-docx`) and
`minimatch` (`archiver`, `epub-gen-memory`, dev tools). The patched majors are
outside the ranges their parents accept; re-check when those release.

## E. Power Progressions follow-ups

### E1. Characters don't link back to their progression
A progression points at its character through the `character` relation, but
the character page shows nothing in return. A reverse-relation display (or a
"Progressions" relation on Characters) would close the loop.

### E2. Slot caps and locks
The author's sheet caps each rank at three Streams and three Sparks, with
locked slots shown as padlocks. Nothing enforces a cap today; a per-list
`maxItems` on the JSON schema (or per-era caps) would.

## F. From the Codex Sync design review (2026-09-10)

Found while designing Codex Sync; the full notes are in the Daily-Sync repo's
`docs/bobbinry-issues-2026-09-10.md`. The API-key scope bypass, the `color`
field type, the CLI's phantom `totalWords` and the stale scope docs from that
list have landed.

### F3. Publishing accepts non-narrative content
Word totals now skip `outline` / `supporting_doc` rows, but they can still be
published and appear in the TOC. Decide whether publishing should refuse or
warn on them.

### F4. Content type and the feed disagree
`PATCH /entities/:id/content-type` emits an event with no word delta, so
clients summing deltas drift when a chapter moves in or out of the narrative.
`PUT /entities` with `content_type` inside `data` updates only the JSON key,
not the column. Emit a narrative-membership delta, and sync or reject the key.

### F5. NULL `content_type` rows in production
dr-c-hobbs (`8c7f1950-89b9-4997-be20-fafd95010497`) had 27 content rows with
`contentType = NULL` despite migration 0032's backfill. Migration 0052
backfills them, but the create path behind those 27 rows is still unidentified:
the bobbin-install seed insert also omitted the column (fixed), but it writes
one content row per install, which does not account for them. If NULL rows
reappear, find that path.

### F6. Change feed: per-page coalescing and the filtered cursor
Coalescing happens per page, not per window as the route header says, so one
entity can come back several times with its delta split. With `collection=`,
the cursor jumps to the global high-water mark, so a client polling one
collection loses the others' events unless it keeps a cursor per collection.
Both sync bots work around both. Coalesce across the response or fix the
comment; return a cursor that is safe per filter or document it loudly.

### F7. Stale ai-tools pieces
The model list is out of date (`claude-sonnet-4-20250514`, `gpt-4o` in
`routes/ai-tools.ts` and `ai-panel.tsx`), and token usage is returned but never
stored. (The `bobbins/ai-tools/dist/actions/*.js` leftovers are untracked
build output in the primary checkout; delete them locally.)

### F8. Codex Sync prerequisites
`sanitizeEntityDataForReader` (`routes/reader/codex.ts`) strips only
`_variants`, so a future `_codex` block would ship to readers: strip it and add
a field-level `authorOnly`. `entity_changes.actor` and `entities.lastEditedBy`
can't tell API-key or AI writes from the author (only
`entity_revisions.actorKey` does), and `source` has no `api` / `ai`. Revisions
cover only `RESTORABLE_FIELDS` (body, title, notes, synopsis), so entity-field
edits can't be undone.

## G. Access model follow-ups

### G1. Other project listings ignore the "accepts subscriptions" rule
Explore (`routes/discover.ts`) hides subscribers-only projects whose author cannot
take subscriptions (`listableForAuthor` in `lib/author-subscriptions.ts`). Public
profile (`users/public-profile.ts`), `reader/lookup.ts` and `reader/collections.ts`
list projects without it. Migration 0051 clears existing cases, but an author who
later deactivates their last tier leaves a subscribers-only project in place.
Decide whether losing the last tier should also flip the project to beta only.

### G2. A single-chapter grant and the Following list
Someone granted one chapter of a project they also follow sees that project as
unavailable in Following, although their chapter opens. Show it with a link to
the chapter instead.

### G3. The sitemap includes unlisted projects
Projects that Explore leaves out still appear in the sitemap. Decide whether
"unlisted" should also mean "not offered to search engines", then filter it in
the same place.

## H. Editor

### H1. Possible false conflict after a panel save
If a bobbin panel saves the open chapter and its response arrives before the
editor's own pending save resolves, the editor can hold the older version number
and report a conflict nobody caused. Seen by reading the code, not reproduced.
The `bobbinry:version-debug` trail in localStorage records these decisions.

### H2. The relationship graph needs a mouse
Nodes in `bobbins/relationships/src/views/graph.tsx` can only be picked, hovered
and dragged with a mouse. The matrix and the editor cover the same data by
keyboard, so nothing is out of reach, but the graph itself should take focus,
arrow keys and touch.

### H3. "Continue reading" on the project page
The reader's project page always offers the first chapter. Sending a returning
reader to where they stopped needs reading progress filtered by project, which
the API does not offer yet.

## Test coverage log

Routes and modules that gained tests, newest last. Bugs found while writing
them are fixed in the same commit.
- 2026-09-08 `routes/dashboard.ts` (35 cases: stats, project lists and grouping, recent activity, archive, short URLs, trash lifecycle) — dashboard entity count no longer includes `entity_type_definitions`, which the same file treats as internal elsewhere.
- 2026-09-08 `routes/admin.ts` (45 cases: the owner gate on every route, user search and pagination, badge grant/revoke, supporter grant/revoke incl. Stripe protection, cron trigger) — admin `:userId` routes validate the id (were masked 500s) and re-granting a revoked badge reactivates it instead of conflicting forever.
- 2026-09-08 `jobs/revision-thinning` seeds anchor to midday UTC; the supporter newest-per-day test merged two days into one whenever the suite ran within three hours of midnight UTC.
- 2026-09-08 `routes/discover.ts` (29 cases: visibility, search, all four sorts, pagination, genre filter, enrichment, author and tag browse) — public browse counts now exclude unpublished chapters, which previously inflated the count and revealed unpublished work existed.
- 2026-09-08 `routes/templates.ts` (27 cases: gallery listing and filters, shareId fetch, publish validation and defaults, author/admin soft-hide) — a revoked or expired moderator badge no longer authorises hiding someone else's template.
- 2026-09-08 `routes/project-tags.ts` (20 cases: ownership, tag CRUD and duplicates, the installed-bobbins projection incl. a manifest missing from disk, dashboard aggregates) — tag names longer than the column now answer 400 instead of a 500 from Postgres.
- 2026-09-08 `routes/users/profiles.ts` + `public-profile.ts` (26 cases: self-guard, every validation branch, allow-listed updates, username claiming, public shape with no email leak, published-project listing) — claiming a taken username answers 409 instead of a 500 from the unique index.
- 2026-09-08 `routes/project-follows.ts`, `users/unsubscribe.ts`, `rss-tokens.ts` (29 cases: follow/unfollow/mute and follower counts, signed unsubscribe without a session incl. tampered and truncated tokens, RSS token issue/list/revoke with the plaintext never stored and a revoked token losing private-feed access). No route changes needed.
- 2026-09-08 `routes/user-bobbins.ts` (20 cases: global-scope enforcement, schema validation, path traversal refused outside bobbins/, idempotent re-install, per-user isolation on list and uninstall, rows whose manifest left disk). No route changes needed.
- 2026-09-08 `lib/release-schedule.ts` + `jobs/subscription-expiration.ts` + `jobs/tier-dispatch.ts` (44 cases: every cadence and slot-search branch, expiry reconciliation against a mocked Stripe, embargo dispatch) — an expired site membership backed by a Stripe subscription is no longer force-expired when Stripe is simply unconfigured.
- 2026-09-08 `routes/google-drive.ts` (22 cases: signed OAuth state, encrypted token storage, status, per-project opt-in, manual sync success and failure). No route changes needed.
- 2026-09-08 `components/ShellLayout.tsx` (8 cases: panel geometry from stored preferences, collapse persistence, account sync started once with the token, revealOn dispatch and re-subscription, focus mode and its Esc exit and floating panel). No component changes needed.
- 2026-09-08 `routes/ai-tools.ts` (65 cases: per-user encrypted key storage, every analysis route's auth/ownership/validation, model failures as 502 with no half-written rows, upstream 401/429 passthrough). No route changes needed; the routes have no quota or tier gate to test.
- 2026-09-09 `routes/publishing.ts` release preview endpoint + the publisher's release-config screen now list the next four computed dates (2 cases: the biweekly fortnight invariant and count clamping, plus the ownership guard).
- 2026-09-09 entities `progression.ts` + `appendPresetVariants` (13 cases: era columns and the Base column, unlock/change/same/rename states, tier-hidden eras never feeding visible ones, positional slots past a cleared row, preset ordering around existing variants) — official templates now keep their `variantInheritance` defaults when picked from the gallery.

## Open questions from test writing

### Should a biweekly schedule start on the author's chosen week?
`isMatchingCadence` in `apps/api/src/lib/release-schedule.ts` anchors biweekly
parity to Monday, so every selected day of a week fires together. Which of the
two weeks is the "on" one still follows the calendar rather than anything the
author picked, so enabling biweekly gives a first release either this week or
next. The release-config screen now previews the actual dates, which is what
authors were really missing; anchoring to a stored schedule start would only be
worth it if someone asks for "start my fortnight this week" specifically, and it
means a new column plus rules for what happens when the days or frequency
change under a running schedule.
