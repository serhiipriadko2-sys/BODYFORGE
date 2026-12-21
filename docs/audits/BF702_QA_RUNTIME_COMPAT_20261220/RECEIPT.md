# BF-702 standalone-QA runtime compatibility — verification receipt

**Observed:** 2026-12-20 UTC

**Workspace/branch:** `/home/user/BODYFORGE`, `arena/655105e9-bodyforge` (branch unchanged)

**Baseline:** `HEAD=e3a3d47807bee439659150d43d74f1ae6be1e180`; `origin/main` matched at the last fetch.

**Status at verification capture:** `IMPLEMENTED_LOCAL / STANDALONE_SUITE_PASS_WITH_EXPLICIT_SKIPS / BUILD_PASS`; no merge, deployment, or release is claimed.

## Scope

Two QA-only adjustments remove false local standalone failures without changing product/runtime behavior or weakening the relevant guard:

1. `qa/parallel-integration-check.mjs` no longer passes the unsupported global Git spelling `--no-lazy-fetch`. Lazy fetching remains disabled by `GIT_NO_LAZY_FETCH=1` in the isolated child environment.
2. `qa/mobile-lock-trace.test.mjs` marks the real Web Locks API test skipped, with a reason, only when `navigator.locks.request` is unavailable. It remains executable when the runtime provides that API; it is not reported as a successful native-abort test when skipped.

No production source, package manifest/lockfile, saved progress, reward policy, public asset, or release output was changed by these two QA fixes. The separate BF-701 lock remediation is recorded in `../BF701_SEMVER_PATCH_20261220/RECEIPT.md`.

## Original failures and root-cause evidence

- Baseline standalone replay: **659 total, 642 pass, 11 fail, 6 skipped**. To close the initial log gap, the two changed QA files were temporarily restored to their exact `HEAD` blobs, the original command rerun serially, and the working patch restored; the replay ran 2026-12-20T18:05:26Z–18:05:44Z. The lockfile and installed dependencies were intentionally left unchanged, so this isolates the QA-code preimage under the same runtime/toolchain rather than recreating the entire original dependency installation. The full TAP output and restoration interval are `evidence/standalone-pre-fix.tap` and `evidence/standalone-pre-fix-run.meta`. Ten `qa/parallel-integration-check.test.mjs` cases failed before reaching their assertions because the checker prepended `--no-lazy-fetch` as a Git global option. Git 2.39.5 rejects it as unknown. Focused pre-fix cases are also preserved in `evidence/parallel-pre-fix.tap`; direct CLI reproduction is in `evidence/environment-reproductions.txt`.
- The same baseline run's native queued-abort test failed at its first `navigator.locks.request` call with `TypeError: Cannot read properties of undefined (reading 'request')`. In Node `v22.22.3`, `navigator` exists but `navigator.locks` is undefined; this is a missing Web Locks API, not an assertion showing the browser API misbehaved. The focused baseline failure is preserved in `evidence/native-lock-pre-fix.tap`; the capability probe is in `evidence/environment-reproductions.txt`.
- Git's v2.39.5 source explicitly checks `git_env_bool("GIT_NO_LAZY_FETCH", 0)` in `promisor-remote.c`. The checkout's isolated environment already sets that variable to `1`; retaining it while removing the unsupported CLI spelling preserves the no-lazy-fetch policy. The checker creates a scratch bare repository with an alternate object store and performs only local object/merge reads; it does not fetch, checkout, push, or update live refs.

## Change and verification ledger

| Check | Result | Evidence / boundary |
|---|---|---|
| Focused `node --test --test-concurrency=1 qa/parallel-integration-check.test.mjs` | **PASS, 10/10** | All disposable-Git integration cases pass under Git 2.39.5. |
| Focused `node --test --test-concurrency=1 qa/mobile-lock-trace.test.mjs` | **5 pass, 1 skipped, 0 fail** | The skip reason is `requires native Web Locks API`. Five mocked trace/diagnostic cases pass; no native result is claimed. |
| Full standalone discovery: `node --test --test-concurrency=1 "qa/**/*.test.mjs" "android/tests/**/*.test.mjs"` | **PASS, exit 0: 659 total; 652 pass, 7 skipped, 0 fail** | Complete TAP log: `evidence/standalone-qa.tap`; start/end/exit record: `evidence/standalone-run.meta`. The seven skips are the native Web Locks test above, five Windows-only tests, and one Actions-Node-only filesystem integration test, as listed in the TAP file. |
| `npm test -- --reporter=dot` | **PASS, exit 0** | 219 files; 2,328 passed, 3 skipped. This run completed after the QA edits. |
| `npm run build` | **PASS, exit 0** | TypeScript and production build passed. Existing Vite warning remains for a minified chunk over 500 kB; it is not caused by these QA-only changes. |
| `node qa/bundle-on-demand.mjs` | **PASS, exit 0** | Entry 183,626 B / 57,188 B gzip; camera chunk 154,182 B; initial graph 515,445 B; avatar additional 803,886 B under the 840,000 B gate. |
| `BODYFORGE_DEV_ORIGIN=http://127.0.0.1:4173 npm run qa:privacy` | **PASS, exit 0** | 17 private-path checks and app HTTP 200. |
| Production-preview HTTP smoke on `0.0.0.0:4173` | **PASS after correcting the probe path** | `/` 200 with mount; built entry JS 200 / 183,626 B; real preview-only blocked review endpoint `/_bodyforge/review/reference-body-relief31.glb` 404 + `no-store`; `/.git/HEAD` 403. An initial probe mistakenly used `/.bodyforge-qa/avatar/review` and expected 404; that is a private-tree path, correctly denied as 403, and was not the review endpoint. |
| Local browser/device QA | **NOT RUN** | No Chromium/Chrome binary or Android handset is available here. The native Web Locks test is therefore explicitly skipped, not claimed as verified. PR #97's remote synthetic/browser job `50657758960` passed on different head `f94b6c0e6f50434963adbf7f21e16ee086f86bc4`; it does not test these unpushed local QA edits. |

The full standalone TAP output is persisted verbatim at `evidence/standalone-qa.tap`; its adjacent metadata records command result and UTC interval. File hashes for both work items and their evidence are recorded in `docs/audits/BODYFORGE_20261220_SHA256SUMS`.

## File preimages and current digests

Preimage SHA-256 values below are computed from the immutable `HEAD` blobs; current-file hashes are in `docs/audits/BODYFORGE_20261220_SHA256SUMS`, and byte lengths are in `docs/audits/BODYFORGE_20261220_FILE_INVENTORY.tsv`.

| Path | Preimage SHA-256 | Scope |
|---|---|---|
| `qa/parallel-integration-check.mjs` | `84bfa78a84692ebf2b1e3aecda3b2944c8f2429dcd8a252913ce141ba7158903` | Removed only unsupported CLI flag; retained environment control. |
| `qa/mobile-lock-trace.test.mjs` | `3daf970b013c7229ead76e9421586f0248dee3670fe17ced2c18806a8167a4c9` | Added explicit capability-based skip for a native-only API test. |

The source and receipt whitespace checks pass. Raw TAP files are retained verbatim; Node's diagnostic stack output contains runner-generated trailing spaces, so a whole-index whitespace check reports only those evidence lines. At the time these local verification results were captured, no commit or push had been performed. No deployment or product release was performed.

## References and limitations

- Git v2.39.5 implementation of the environment control: https://github.com/git/git/blob/v2.39.5/promisor-remote.c
- The user-PC VS Code checkout was not accessible or read back; synchronization is unverified.
- The SoT30 route files `29_INDEX_UPLOAD_MANIFEST.md`, `00_PROJECT_ROUTER.md`, and `07_UNIVERSAL_ROUTER.md` were not present in this checkout when searched. This receipt does not claim they were read.

## ΔDΩΛ

**Δ** — made the local parallel-integration tests compatible with the installed Git version; stopped a native-only Web Locks unit from falsely failing in a Node runtime with no Web Locks API.

**D** — reproduced both limits, applied minimal QA-only guards, reran full standalone discovery and Vitest, then build, bundle, privacy, and HTTP smoke. One native test remains explicitly skipped here.

**Ω** — high confidence the two observed local failures are accurately classified; no evidence about native-browser behavior is inferred from Node's skip.

**Λ** — rerun this standalone suite on supported Git/Node and browser CI. If the installed runtime gains Web Locks, the native test executes rather than skips; if Git changes option support, the environment control still keeps lazy fetching disabled.
