# BF-704 local four-probe qualification gate

A verified release stage is not an approved rollback target. Bounded local
qualification requires all four live probes in one invocation. Missing
inputs, changed source, contradictory evidence, unverified browser cleanup,
or modified distributions fail closed.

Prerequisites:
- integrate the reviewed historical probe from 2f02244 and V3 probe from
  5530d86, plus the four-transcript verifier from 4b93dbe;
- use a disposable candidate worktree with installed lockfile dependencies,
  a verified dist and a staged package for those exact distribution bytes;
- provide the independently recorded SHA-256 of that stage manifest
  (schema 1 historical staging or schema 2 same-attempt staging);
- provide the measured 6dd8a5f baseline worktree, including dist and its
  original .bodyforge-qa/bf704-rehearsal/release-manifest.json;
- provide a separate authorized fixture worktree with the previously pinned
  synthetic avatar image and verified local MediaPipe model (not a player
  photo, video or profile). No model download or redistribution is performed;
- use a new run-id under the existing candidate .bodyforge-qa directory.

From the candidate worktree:

    node qa/release-rollback-gate.mjs --check <stage-dir> <stage-manifest-sha256> <baseline-worktree> <fixture-worktree> <new-run-id>

The gate verifies both complete distributions, regenerates and matches both
production workers, independently derives shell and training manifests,
and checks the local model, SDK and synthetic fixture before browser startup.
It requires 49 ordinary, 53 shell-offline, 28 production-training and 407 V3
cross-version assertions, with seven distinct owned browsers and three owned
cutover servers closed. The V3 check is bound to the same artifact pins and
runs the reviewed compiled cross-version cutover against the historical build.
The training receipt binds the pinned model, matching WASM loader/binary pair,
cache inventory, CPU inference, blank-frame rejection and ordered check labels.
The same artifact pins must hold between and after all probes.

The six-file output directory contains baseline-probe.txt, offline-probe.txt,
training-probe.txt, v3-probe.stdout.txt, v3-probe.stderr.txt and
rollback-gate-receipt.json. Record the reported receipt SHA-256 independently.
A prior transcript cannot replace a live invocation. No failed probe creates
a success receipt. If interrupted, investigate the disposable profile and use
a new run-id; do not infer cleanup from partial output.

Schema version 3 is bounded local evidence, rollbackEligible:false.
IndexedDB migration and transactional cutover coverage is bounded to the
compiled synthetic cross-version cases. The seven external training entries
were preseeded from verified local bytes. Cold CDN installation, real workout
recognition, production training-worker rollback, power-loss durability,
physical devices, live hosting and deployment approval remain unqualified.
This full gate is not yet a mandatory hosted workflow job: it needs an
authorized immutable fixture delivery path and same-attempt CI orchestration.