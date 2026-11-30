# G0 N5B — Calendar shared caller preparation

29 November 2026 JST. **Preparation only: hosted installation, activation
and enrollment remain on hold; restoration deferred.** Commonplace #173/#175
are merged. R1 exact head `9148a44f1675a81ac0e904523bedbeb050937350` passed
108 isolated Supabase groups and seven normal GitHub checks. Its Vercel
status was explicitly a deployment rate limit. The Calendar source at
`bdfd80e296adc45e995422ebabedb22317b32012` matches the shared-writer
inventory; separate birthday/rain draft #4 is untouched.

Paired server: [candidate 27](https://github.com/Celeritas7/Commonplace/blob/5abad5ff32848dcc9fd2031a5dbcfc216f766fae/platform/operations/general-apps/27_calendar_shared_writers.sql).
No changes to SQL, Commonplace, Excel, Roadmap or Sukkiri.

## Copied actual caller

`node access/prepare-calendar.mjs` checks pinned original Git blob
fingerprints, then writes only ignored `access/.n5b-stage/`. It substitutes a
loopback-only synthetic SDK, removes external scripts/fonts/API calls and
live-worker registration, and patches the real Calendar settings, day editor,
save/load and account/watch lifecycle. The copied adapter does not load
the legacy SDK; shared legacy put/remove throw. Unrelated day.mark is not
published by the preview and other app-domain cloud operations are stubbed.
The deployed files, service worker and existing records/cache/queues remain
unchanged. No real credentials are accepted.

Calendar owns away, done, overrides, block, show, wm and individual digital
cycles (exact sk_ + id). Actual user edits create drafts only for changed whole
scalars or digital cycles, retaining optional fields. Local garbage stays
local; Sukkiri home and garbage reads are not republished. No default,
unseen key or omission from the inventory triggers a write or deletion.
Mixed/malformed remote garbage retains fallback/last-good data; an empty
grouped read is not proof of a deletion. N5C stays separate.

## Review and recovery

1. Owner-local state is `cal-n5b-v1:<owner>`; guest has a separate key. Original
   unscoped calapp_sukkiri and akatsuki_seen_cal_v2 bytes are flagged and never
   attributed to a signed-in owner.
2. Explicitly review the current server record, including tombstones, before
   applying its value to the actual controls. Each edit captures that original
   version or an unreviewed marker. Unreviewed drafts require an explicit
   comparison before preparation. A scalar replaces the WHOLE reviewed path;
   no implicit merge, auto-rebase or fresh version at send.
3. Prepare the stable UUID, exact target, expected revision and full change
   durably, then explicitly send. Delete only an explicitly removed, reviewed
   live digital cycle. Independent targets are not atomic as a batch.
4. Pin the original owner's JWT on lazy SDK dispatch; abort old account
   scopes/watchers. Web Locks serialize each owner's record across tabs;
   stale views retain separate drafts. Quota, corrupt storage, missing locks
   and changed bytes stop unsafe saves. Unsaved in-memory edits are visibly
   available for retry/copy, but cannot be guaranteed after reload if storage
   fails. No token is persisted.
5. Check the exact server envelope/current snapshot and receipt. Lost or
   malformed replies preserve the original UUID/payload. Show current
   server data before explicit confirmation. Conflict permits keep-current
   history or explicit reapplication with a new UUID and reviewed revision.
   Ambiguous pending errors cannot be discarded or automatically rebased.
6. Retain history, stop on capacity failure instead of pruning. A local-only
   decision is permitted only before a request is prepared for sending.
   A confirmed result updates the reviewed revision only if the displayed
   local value matches and there is no newer draft for that target.

The mock fixture tests the caller, not hosted authentication. Candidate 27
establishes owner/path authorization, not independent app attestation. Legacy
writers and privileged paths remain through N8/N9. Review real-device offline
storage, legacy provenance, broader live app account lifecycle and deployed
caller retirement before activation. Production stays legacy until separately
authorized coordinated release. The synthetic preview intentionally requires
explicit per-target review/send, not automatic background publication.

## Acceptance

`npm test` retains original Calendar tests; `node --test access/tests/*.test.cjs`
covers changed values, exact receipts, conflict, tombstone, account isolation,
wire bounds, quota, missing locks, changed bytes and two controllers. Build
the preview and run `node access/tests/browser.mjs` with pinned Playwright:
actual settings/day controls, reload, A-B-A, two real tabs and 360/1280 px
layout, with all external requests blocked. `APP_ROOT=access/.n5b-stage npm run
shots -- n5b` produces the existing five-theme synthetic guest screenshot
set. CI retains screenshots for design review. Real physical-device and
hosted acceptance remain separate. Do not merge automatically.

### Final review hardening

The controller now verifies that applying a reviewed snapshot changes only its
exact target to the reviewed value, rather than trusting caller-supplied local
view bytes. The copied garbage strip and shared-value input/title attributes
encode text in the correct context; exact stored strings are unchanged. Tests
exercise a mismatched view and literal markup/quote-bearing values in the
actual copied controls. Production source is not edited.

### N5R-A — Retain local fallback edits from stale tabs

Review 1 reproduced a stale Calendar view with `viewSaved: false, drafts: 0`:
the garbage fallback is deliberately not a shared writer target, so the old
capture dropped the only changed value from the durable journal and the
caller removed it from its unsaved queue.

The corrected owner-local v1 slot adds `localDrafts` and `localHistory`.
Slots created by N5B without either field remain readable; a partially
present or corrupt journal fails closed. Under the existing owner Web Lock,
a stale view records the exact original and proposed local garbage arrays
alongside any independently captured shared drafts. Newer saved views,
reviewed versions and prepared RPC intents are untouched. Unrepresented
local changes refuse the whole capture rather than acknowledge missing data.
The common record count and byte limits include the new history; quota,
missing locks and validation errors leave the original queue available for
retry/copy. There is no silent history pruning.

The recovery panel shows the original, saved and proposed fallback. An
explicit keep/apply decision is bound to the exact displayed journal bytes;
a newer edit invalidates that review. Returning focus or explicitly refreshing
reads the latest local comparison without publishing anything. Apply changes only the saved local
garbage field, and the original proposal and prior saved value remain in
local history. The current tab updates only that field, never adopting
newer shared revisions for its stale view. Neither local review nor
resolution sends a server write. Unstored work remains owner-bound and
single-flight across account re-entry. Unstored in-memory changes still
require retry/copy before reload. This phase addresses signed-in N5B staging;
guest storage, remote collection/absence contracts, offline remote cache,
rejection recovery and Sukkiri remain separate.

Native tests cover v1 compatibility, local-only and mixed stale captures,
reload, exact review, competing fallback values, quota and journal bounds,
unknown/corrupt data, and A-B-A isolation. The browser suite exercises the
actual garbage input in two tabs, retains the proposal across account switch
and reload, and explicitly applies or keeps local values without any RPC
write. Normal Calendar regressions and screenshot checks remain mandatory.
No original production sources or hosted data are changed.

The browser rerun exposed a DOM insertion error: `appendChild` accepts only
one child, so multi-element review cards could omit evidence. Use multi-child
`append` for the local comparison and history and the existing shared
snapshot/receipt/history cards in the same panel. Browser acceptance checks
all three exact fallback arrays and the stored history are rendered, plus
existing shared snapshot and receipt evidence; decision contracts are unchanged.

### N5R-C — Explicit read states and durable offline continuity

N5R-A #6 is merged at `38c22c0c1f7968d1f677ce7d55b9e76293d91fd4`.
Commonplace #180 is merged at `f5d23fb08996b91da725ea3a08fc79ba0d25ccef`;
the exact PR head `b2f0a9ae5faa22b5cf6ec5422bd427568f4f7f95` passed
712 native tests, 176 browser tests and 112 real disposable Supabase groups.
Use its [candidate 28 contract](https://github.com/Celeritas7/Commonplace/blob/f5d23fb08996b91da725ea3a08fc79ba0d25ccef/platform/acceptance/CALENDAR-COLLECTION-READ-READINESS.md).

The prepared read path calls only ga_calendar_collection_read with consumer
cal and path cycles or garbage. Each path verifies the envelope, owner/source,
exact row targets, full metadata, unique ordered keys, structural status and
safe sequence. Semantic validation preserves supported home IDs (including
historical double-prefix keys), valid dates, kinds, integer intervals, schedule
arrays, literal names/labels and safe display colors/icons. Malformed, mixed
or unexpected data is held, not projected as deletion. The staged title
attribute escapes quote-bearing remote names; read-only garbage shows its
actual label. Local digital/home ID collisions are held for reconciliation.

A separate `cal-n5r-c-v1:<owner>:<path>` slot retains the complete last
confirmed collection and tombstones. Explicit final home deletion projects
an empty home overlay; absent without evidence uses local fallback, whereas
absence after a confirmed snapshot retains it. Valid live legacy null,
empty/unscheduled garbage, or explicit garbage deletion permits the original
local fallback, without copying the remote values into the editable journal.
Compare retained row versions as well as max_seq/collection revision; a
physical purge, a newly appearing older row, rollback or inconsistent
equal-version response cannot silently remove/replace confirmed rows.
Owner-scoped Web Locks serialize cache updates across tabs. Cache slots have
a conservative 2.4 MB per-path bound; localStorage may refuse earlier.
Corrupt, missing-in-session or quota-failed slots preserve original bytes
and last-good in-memory evidence; a cold reload with no readable cache
uses local fallback with a visible hold. No automatic pruning or recovery
of unscoped legacy caches.

Bind cache to original owner/session; scope epochs discard delayed replies,
even across A-B-A. Poll each path independently, share only same-path
in-flight reads, and render each completion without waiting for the other
path. Boot does not block on remote transport. Account switches and reloads
use only that owner's validated cache. Storage/focus/visibility refreshes
read cache without adopting shared writer revisions. Remote status appears
alongside draft status and settings can explicitly refresh read-only. Rebuild
remote controls and open day section when effective data changes; the original
local edits and N5R-A fallback proposals remain independently durable.
No grouped-view or direct writer fallback; no service-worker change.

Controller tests exercise exact state validation, last tombstone, legacy
scalar conversion, malformed and stale reads, capacity/locks, owner isolation
and independent refresh. Real copied-app browser acceptance includes offline
reload, delayed A-B-A, independent valid garbage refresh during a held cycles
read, explicit tombstone/fallback display, and no RPC writes or legacy reads
from refresh. This is isolated preparation, not installed PWA/physical-device
or hosted Auth acceptance. Candidate 28 is not installed on a hosted database.
N5R-D1 and later correction phases remain separate.

### N5R-F1 — Recover exact definitive Calendar rejection

Commonplace #185 is merged at `1be6b2cf90631e4bd76c9b8dba245de2e161a980`
after 720 native tests, 196 browser tests and 116 real disposable Supabase
integration groups on final head `b7456938f90dccb389fd51544a25eac9eb3db0a6`.
Use its [candidate 29 contract](https://github.com/Celeritas7/Commonplace/blob/1be6b2cf90631e4bd76c9b8dba245de2e161a980/platform/acceptance/CALENDAR-REJECTION-EVIDENCE-READINESS.md).
Calendar #7 (N5R-C) is merged at `aa295d62d1fcc4ce85370b885fdd6a417267d72e`.

Review 1 found a prepared request with a fractional interval that could be
definitively refused by SQL yet remain permanently pending. Candidate 29
returns durable exact rejection evidence for authorized bounded requests
refused before application DML. The prepared Calendar caller now validates
the complete protocol, owner, target, request ID, expected revision, exact
change, known rejection code, rejected revision, replay flag and complete
current snapshot. A first refusal must match the captured original base;
a replay may carry newer current data. Rejection may not carry applied
fields; saved/conflict may not carry rejection evidence. Unknown or malformed
responses, generic SQLSTATE (including 22023), timeout, authorization failure
or missing reply remain unconfirmed. Preserve the original immutable intent
and retry only that request. No direct rejection-table lookup.

The original pending request is not automatically closed when a rejection
is read. Show its full exact proof and current server value in the recovery
panel. An explicit decision under the owner Web Lock and exact original
journal/result proof can:
- Keep local only and archive the rejection, or
- Archive the rejection and retain a specifically displayed, different
  unprepared same-target correction draft already captured by the normal
  Calendar settings/day editor.

Use the existing controls to edit the value and store the correction; retry
the rejected UUID after edits so the displayed rejection proof matches the
latest saved journal. No separate unsaved JSON editor or silent payload
rewrite. The original draft, original UUID and complete server response are
retained in history; a corrected selection also records its stable draft ID.
The selected correction is not prepared, sent, or given a new revision by
archival. If no correction exists, close locally and edit the normal controls
later. Other drafts, local fallback proposals/history, local view, remote
cache and reviewed bases are unchanged. No rejected result advances the
reviewed revision even if its current row matches the displayed view.

For any unprepared draft on a target with definitive rejection history,
require an explicit fresh server review made against the current journal
bytes; captured bases and reviews made before archival or another local
change cannot prepare it. This conservative rule also covers later edits
to that target. Preparation assigns a new UUID and requires explicit send.
Existing saved/conflict behavior, local recovery and read-cache contracts
remain unchanged. Journal capacity/quota errors refuse archival atomically
without pruning the original request. New history entries validate the full
rejection proof and linked correction; older valid v1 journals remain
readable. Account epochs and exact result proof prevent A-B-A and cross-tab
closure with a stale or copied result.

Eight new controller regressions cover exact rejection, corrected and local-
only history, malformed proof, generic errors/lost reply, stale/foreign
correction choices, atomic storage refusal, post-archive fresh review, and
account re-entry. Browser acceptance exercises the original interval control,
uncertain error, lost rejection reply/reload, original request replay,
explicit corrected draft, local-only archive, newer current evidence and
rendered history. Synthetic fixture models candidate 29's exercised
rejection cases; it is not actual PostgreSQL or hosted Auth acceptance.
Existing original Calendar tests and N5B/N5R-A/N5R-C browser/cache tests
remain mandatory. Full combined real caller/backend acceptance remains
Review 1R; N5R-F2 Sukkiri, N5R-G1/G2 remain separate. No production files,
service worker, hosted SQL or activation changes.

### R1R-CAP-C — Candidate 35 exact capacity and Calendar cache recovery

Commonplace #208 (candidate 35) merged at
`c28958dfed68c2e346f14e79ad52b08f5af7bf32`; Sukkiri #15 merged at
`91d9e75ecfdc294f6b6b22bc6fc2c50948139c8f`, with all 58 native tests
and its real Chromium fixture passing.

Candidate 35 retains 1,024 retained rows and 2 MiB raw JSONB, and limits
the snapshot array to 2,398,976 bytes with a 1,024-byte wrapper reserve.
Calendar now recognizes exact `collection_capacity` evidence only for
its cross-app practical scalar put paths (away, done, overrides, block,
show, wm). Digital cycles are outside that server capacity gate: a
capacity reason on a digital-cycle request is unconfirmed evidence.
Do not equate SQLSTATE or a local estimate with a terminal rejection.
The existing owner, target, UUID, exact payload, rejected revision,
current snapshot and replay checks stay in force. Close only through
explicit archival of the whole proof. Keep the saved view, reviewed
bases, local fallback proposals/history and other pending requests
unchanged. A fresh editor correction needs a new reviewed UUID.

Both collection paths preserve the existing owner/path cache keys,
version, 1,024-row bound and complete canonical 2,400,000 UTF-8 byte
slot bound. Measure the complete slot before cloning/projecting a
response. A server capacity error is a read hold, never deletion or
writer rejection evidence. Explicitly disclose actual localStorage
quota refusal; retain the complete prior snapshot, including all
historical tombstones. No cache eviction, cleanup, truncation, or
copy of the remote overlay into the local writer journal. The per-slot
budget is not the browser-origin quota or a physical-device guarantee.

Native tests cover exact scalar rejection, malformed digital-cycle
capacity evidence, lost reply, recovery, atomic archive failure, fresh
review, 1,024/1,025 rows and 2,400,000/2,400,001 UTF-8 slot bytes.
The actual Calendar UI fixture exercises exact rejection through a
practical-data control, offline reload, explicit archive, and an
independent prepared edit during genuine Chromium localStorage
exhaustion. A test-only disposable filler is the sole removed key;
a complete updated snapshot (including a new historical tombstone)
is confirmed after freeing that test key. All other tracked cache,
legacy, fixture and journal bytes remain intact.

The fixture RPC is synthetic; Commonplace real-backend repinning and
combined qualification of the actual upgraded callers remains a
separate bounded PR before N9. Physical-device storage/auth acceptance
and hosted installation/enrollment/activation remain NO-GO.
No production runtime cutover or hosted SQL is authorized here.
