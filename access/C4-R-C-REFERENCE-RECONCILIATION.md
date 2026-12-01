# C4-R-C — Calendar reference regression reconciliation

**1 December 2026. Source correction for review; no deployment or activation.**

Compare main `543d6b89808647e48bff718e8ffde2e4e90f072a` with protected
[Calendar #4](https://github.com/Celeritas7/Calender_app/pull/4) at
`66223df4e7931225de8513a2f2931bc5d64ae692`. The reference remains an unchanged
draft. Its notification feature is not merged or enabled here.

| Reference behavior | Reconciliation |
| --- | --- |
| Preserve other apps' caches during worker activation | Adopt only the `mycal-` namespace filter; keep the current `mycal-v7` cache |
| Push reception, expiry and shared Done/Snooze navigation | Deferred notification feature; no push or click handlers added |
| Birthday/rain preferences, subscription controls and scheduler SQL | Deferred; no settings UI, subscriptions, RPCs or scheduler changes |
| Notification panel keyboard, Escape and sign-out hooks | Panel remains absent; existing Calendar panel and keyboard tests remain |
| Account isolation | Retain current prepared epochs, captured tokens, abort signals and saved-byte checks; do not substitute the reference's notification UID checks |
| Shared collection, rejection and capacity recovery | Retain all current N5B/N5R/R1R-CAP contracts, journals, tombstones and tests |

## Selected regression

The current worker registers from `index.html` on page load. Installation
precaches the existing shell into `mycal-v7` before `skipWaiting`. Activation
previously enumerated origin-wide CacheStorage and deleted every cache except
`mycal-v7`. Apps hosted under other paths on the same origin could therefore
lose their offline caches when Calendar activated.

Activation now retires only names beginning with `mycal-`, excluding the
current cache, then claims clients in the original order. The current cache's
contents and unrelated cache names/contents are preserved. Shell contents,
cache version, registration, network-first fetch behavior, API exclusions,
Auth and application records are unchanged. This prevents future collateral
deletion after a separately reviewed deployment; it cannot recover caches
already removed by an older worker.

The isolated Calendar builder pins `sw.js`, so its exact blob pin is updated.
The builder still strips worker registration and does not emit a worker.
Existing prepared controllers and Commonplace's pinned collection callers are
unchanged; their earlier qualification is not relabeled as notification or
installed-device qualification.

## Verification and remaining boundary

`tests/service-worker.test.js` executes the actual worker source. Its activation
case fails on the prior main source because it deletes unrelated caches, and
passes with the bounded filter. It checks retained contents, repeated
activation, current shell installation before `skipWaiting`, network refresh,
offline asset/navigation fallback, and exclusion of writes and unrelated APIs.
These are synthetic worker-handler tests, not an installed PWA/device claim.
The original and prepared Calendar suites remain required:

```sh
npm test
node --test access/tests/*.test.cjs
node access/prepare-calendar.mjs
node access/tests/browser.mjs
APP_ROOT=access/.n5b-stage npm run shots -- n5b
```

Notification preferences, scheduler semantics, push subscription ownership,
account changes, tap navigation and actual Android/iPad delivery still require
their own bounded review. Hosted SQL, enrollment, deployment, restoration,
physical-device acceptance and activation remain outside this change.
