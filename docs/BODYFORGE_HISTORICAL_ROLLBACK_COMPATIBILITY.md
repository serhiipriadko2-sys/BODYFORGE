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
