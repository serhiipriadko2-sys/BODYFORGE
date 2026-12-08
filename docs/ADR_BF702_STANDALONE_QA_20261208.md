# ADR BF-702: complete standalone QA discovery in CI

Date: 2026-12-08. Status: implementation candidate; review and server CI pending.
Scope: the existing Windows verification job; no application or reward-policy change.

## Context

`qa/release-gates.mjs` invokes standalone Node test files through an explicit list.
New suites in parallel branches can therefore exist without running in the release job:
PR #11 at 31713f9 adds mobile-wallet-evidence and parallel-integration-check tests;
PR #8 at 57d77c1 adds motion-control tests. None is named in that gate's test list.
The workflow currently calls only npm ci and the explicit release orchestrator.
A green workflow must not silently omit newly added standalone regression suites.

## Decision

After `npm ci`, before the unchanged pinned build/browser gate, run:

```text
node --test --test-concurrency=1 "qa/**/*.test.mjs" "android/tests/**/*.test.mjs"
```

Keep this step unconditional and blocking in the existing verification job.
Quoted globs are interpreted by the pinned Node runtime, not by shell expansion.
Run test files serially to limit host contention. Discovery includes nested suites.
This covers standalone `.test.mjs` files in these two trees, not arbitrary languages.
The existing Vitest, native-policy, artifact, privacy and browser gates remain mandatory.
No `continue-on-error`, test-name filter, retry-to-green, dependency update or permission change.

## Alternatives

Extend the explicit list: smaller runtime cost, but every future test needs manual registration.
Change the release orchestrator: currently shared by parallel work; unnecessary conflict surface.
Add an optional separate workflow: would not reliably block the existing verification result.
Chosen approach intentionally duplicates existing standalone tests to close the omission gap now.

## Consequences

New standalone suites in either tree are automatically exercised after merge.
CI takes additional time; full browser tests remain separate and synthetic-only.
A newly discovered failing suite blocks CI rather than being ignored or quarantined automatically.
Node unit tests for the parallel merge checker do not themselves merge PRs or validate a combined app.
No claim is made about branch-protection configuration, human motion accuracy, APKs or deployment.

## Verification

`qa/standalone-suite.test.mjs` reads the actual workflow command and runs it against
throwaway suites. It requires discovery of top-level and nested tests in both trees,
exclusion of source/scratch/helper files, and exit code 1 for an unlisted failing suite
in each location. The fixture directory contains spaces to exercise path handling.
The regression must fail on the original workflow and pass on the candidate.
Run the exact glob command on the candidate, full Vitest, TypeScript, production build,
and a disposable browser smoke check. Record exact file hashes and parallel branch pins.
Server CI and independent review remain separate acceptance gates.

## Rollback trigger

Unexpected execution outside the declared trees, false-green failure propagation,
or a reproducible resource issue attributable to duplicate runs. Revert this isolated
change after review, retain the prior release gate, and replace coverage without dropping suites.
Do not hide a genuine new regression by removing its file from discovery.

## DELTA

Adds exhaustive scoped discovery to the existing CI job. Existing acceptance thresholds,
application source, user saves, workflows' permissions and action/version pins are unchanged.
Evidence is kept in the local BF-702 suite-coverage receipt; local success is not server acceptance.

## References

- Node.js test discovery: https://nodejs.org/download/release/v24.18.1/docs/api/test.html
- GitHub workflow exit handling: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
