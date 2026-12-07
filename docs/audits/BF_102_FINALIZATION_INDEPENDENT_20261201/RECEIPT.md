# BF-102 independent finalization fault verification

Status: VERIFIED_LOCAL_SCOPED. Historical synthetic test evidence, not release authorization.
Date: 2026-12-01. Workspace: G:/github/BODYFORGE.

## Executed change
Created a separate executable fault-injection browser test and manifest-guarded runner outside the production source inventory. The parallel implementation of reserved recovery finalization was not overwritten.

## Verified outcomes
Actual owned Chrome, loopback Vite, IndexedDB, localStorage and Web Locks. 114 assertions; process exit 0. Both source freezes verified exactly 593 paths and their sizes and hashes. Owned browser cleanup remaining=0; owned Vite server closed.
Cancellation after a real marker write retains the new marker, old reservation and exact target. Late legacy-core drift blocks resume. Loss of acknowledgement after an actual committed anchor transaction does not duplicate the commit: two concurrent resumes are read-only. Paid and parked history stays exact. Gameplay admission remains denied. All fixtures synthetic.

## Replay boundary
Run node .bodyforge-qa/bf102-finalization-independent-20261201/run.mjs in a fresh evidence directory containing the same runner, test and source.json at the matching source snapshot (runner requires an absent browser.log). Do not overwrite historical evidence. A changed source manifest requires a separately recorded new run.

## Evidence inventory
| File | Bytes | SHA-256 |
|---|---:|---|
| .bodyforge-qa/bf102-finalization-independent-20261201/independent-finalization-e2e.mjs | 30889 | 1c92c9872bd47e26bf4c3412397eba0e5aa76a22e8e772b8034c05565a67fb7d |
| .bodyforge-qa/bf102-finalization-independent-20261201/run.mjs | 2563 | 166a780e48232e6f4ae8a95193f7b4d7872235d02a278deef2676407975a0268 |
| .bodyforge-qa/bf102-finalization-independent-20261201/source.json | 78391 | 7c03fd6b48c00425f93ff6658ddc35d926ffe25ff150bf45d5dfeed198de63bf |
| .bodyforge-qa/bf102-finalization-independent-20261201/browser.log | 701 | 3d374ff8b462537f707e1baede3cd6991b00b9d52ef1f7304fa1bd4db95ed0e7 |
| .bodyforge-qa/bf102-finalization-independent-20261201/run.log | 1594 | fbe9cc34add549eaf1c76493319ec1f8205653d6f0dd1e0e986a4f0ca7f8605f |

## Read-back and concurrent edits
All five evidence files independently rehashed and matched. Both logs agree on the 114-assertion success marker. Source inventory at the original run was frozen before and after execution. HEAD observed at receipt creation: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81.
Subsequent source drift: 4 changed or missing, 1 additional paths. The original source manifest is retained, not silently updated.
- Changed: qa/release-gate-diagnostics.mjs
- Changed: qa/release-gate-diagnostics.test.mjs
- Changed: qa/release-gates.mjs
- Changed: src/lib/profileRecoveryAnchor.ts
- Additional: src/lib/profileRecoveryAnchorBinding.test.ts

## Limits and safety
The 1757 passing unit tests (1 skipped), build and bundle results belong to the separate concurrent implementation receipt and are not an independent full-suite run by this batch.
No product source edits by this batch. Overlapping release integration stopped on pre-write HEAD/hash checks; an earlier command-construction syntax error and an indentation-anchor mismatch also caused no source write. Five predecessor/finalization gate integrations were subsequently observed in the parallel source diff. The additional 114-assertion acknowledgement-loss scenario is not established as mandatory in the full release runner.
No owner data, deployment, APK, commit, push or live recovery activation. This does not certify the current changed workspace or the complete release. Remaining dependency: explicit safe gameplay admission for finalized generation and legacy-only race resolution.
