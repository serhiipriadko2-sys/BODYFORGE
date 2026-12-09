# BF-704: historical rollback compatibility boundary

The immutable 2026-11-10 site (733e18b) is a byte-verified historical artifact,
not an approved universal rollback target. The current client refuses ordinary
writes while profile replacement is unresolved; the historical client does not
recognize that marker. Serving the old files can therefore reopen a wallet that
the new client intentionally fenced. A successful static manifest or HTTP check
does not establish save safety.

## Local diagnostic

Build in a clean, authorized worktree and obtain the SHA-256 of dist/index.html
and its hashed JavaScript entry from the measured build. Set
BODYFORGE_QA_EXPECT_INDEX_SHA256 and BODYFORGE_QA_EXPECT_ENTRY_SHA256.

Run `node qa/historical-rollback-compatibility-e2e.mjs --probe` for evidence.
The script serves only the two local pinned builds at one loopback origin, uses
two disposable browser profiles, blocks camera requests, and bypasses service
workers. It checks ordinary legacy-wallet transitions separately from the
unresolved replacement marker. The successful diagnostic is a typed
BF704_ROLLBACK_COMPATIBILITY_BLOCKED receipt, not release approval.

Without --probe, the script returns 2 on confirmed incompatibility. Missing
or incorrect build proof, failed assertions, or unverified browser cleanup
fail the run. No branch of this diagnostic declares a rollback eligible.

## Release boundary

Do not choose 733e18b as a universal live rollback target on the basis of its
file hashes. Prefer a previous independently verified build with compatible
save/recovery behavior. A live rollback requires a separate target decision,
authorization and evidence for the affected profile states. Do not repair,
delete or migrate real player data from this synthetic result. The probe does
not certify transactional cutover, IndexedDB migration, service-worker cache
transitions, or physical devices. It is not yet a mandatory release-runner step.

## CI-matching modern baseline (bounded diagnostic)

A second diagnostic uses the exact local rehearsal distribution for 6dd8a5f
(CI run 48290144353). Supply the absolute worktree path in
BODYFORGE_QA_BASELINE_ROOT; the script pins its original rehearsal manifest
and checks every one of its 102 served files by length and SHA-256. Keep the
same measured current-build index/entry environment variables.

Run `node qa/historical-rollback-compatibility-e2e.mjs --baseline-probe`.
This mode checks a reward created on the candidate before downgrade, preserves
its wallet, receipt and backup, rejects same-day re-award, and checks that
both clients refuse unresolved, malformed and retirement-marker profiles
without rewriting their saved bytes. Successful diagnostics return
BF704_BASELINE_COMPATIBILITY_BOUNDED_PASS with rollbackEligible:false.
This is evidence for choosing a safer candidate, not deployment permission
or a complete recovery/cutover certification. Default invocation still
rejects historical rollback; neither explicit probe authorizes a live action.

## Offline update and rollback (local shell, bounded diagnostic)

Run `node qa/historical-rollback-compatibility-e2e.mjs --offline-probe`
with the same baseline path and measured current index/entry hashes used by
--baseline-probe. Both full distribution workers must regenerate byte-for-byte
from their corresponding sources and local build inventory. The probe then
generates local-only shell manifests (no training runtime or model download),
with the same worker implementation, for both actual production app builds.

The disposable browser exercises installation without forced claim, rejected
corrupt update, waiting update with the previous page still controlled,
activation after leaving that page, a synthetic reward, offline reload, waiting
rollback, baseline activation, duplicate-reward prevention and restoration of
the candidate. It checks worker status and cache ownership, actual controlled
document and script requests, pinned HTML/entry hashes and exact save/backup
bytes across the tested transitions. Camera and network scope remain synthetic.
The typed BF704_OFFLINE_COMPATIBILITY_BOUNDED_PASS receipt is diagnostic only;
rollbackEligible remains false. Full training-worker installation, real device
storage behavior, and live hosting rollout are not certified. The existing
synthetic-shell multi-tab test remains separate.

## Production training worker: preseeded external assets (bounded diagnostic)

Run `node qa/historical-rollback-compatibility-e2e.mjs --training-probe` with the
baseline and build pins above and BODYFORGE_QA_TRAINING_FIXTURE_ROOT pointing
at an authorized absolute worktree with the previously verified model and
synthetic avatar fixture. The installed SDK and all model/image bytes are
checked against their existing pins before browser startup. The probe seeds
only the seven pinned remote assets into an incomplete cache; the exact
production worker must download the local application entries, verify the
complete inventory, and create its own commit marker. No outbound network,
real camera, user profile or model redistribution is involved.

After disabling network, the actual app must open under the production
worker, all remote asset URLs must return the expected bytes from that worker,
and the actual bundled MediaPipe SDK must detect the pinned synthetic pose
using CPU inference while rejecting blank frames. Missing cached model must
invalidate readiness and fail closed. Exact synthetic save/backup bytes are
checked throughout. This is diagnostic evidence, not proof of cold CDN
installation, real workout recognition, GPU/physical-device behavior, or live
rollback eligibility. No probe certifies a release or enables deployment.
