# BF-704 four-probe integration handoff

Local provisional integration, not release approval. The source branch of the
parallel staging runner was still uncommitted at the time of this experiment.
Do not merge or deploy this handoff as if those source changes were accepted.

The independently authored transcript verifier and its tests are committed.
The attached wiring patch modifies only qa/release-rollback-gate.mjs and was
replayed byte-for-byte against the captured parallel source in a disposable
directory. Apply only after the staging runner has been independently reviewed
and committed. Use a disposable integration checkout with LF-normalized input.
Check the exact preimage digest before applying the zero-context patch.

- Parallel base revision: 14e80f5 (with local uncommitted changes).
- Required LF-normalized runner SHA-256: 9ebbb824b15d1ca3ca1327cb4b32ddf9b446f09bb7be4a827aaf1332c4fb6286
- Tested integrated runner SHA-256: 92ccc9c1a8ce465259d0d04abd8843792880c8db87f5b66c39609e0ffccf2f6c
- Wiring patch SHA-256: 18751c9f854f5b19412e905b267e51b3efa425b51638a31dfa020a402b887bd4
- Snapshot inventory SHA-256: a8709254db7eba860e3160b8ce66aa82937e01277e3e84dcb259b33ccfbc97f2

Use git -c core.autocrlf=false apply --check --unidiff-zero
docs/BODYFORGE_BF704_FOUR_PROBE_WIRING.patch only after the preimage digest
matches. Then apply with the same flags without --check and verify the resulting
digest. Refuse any mismatched source.

The actual integrated run used the existing verified staged release from
62bbbf3, whose 102 application files match the current build byte-for-byte.
This does not make an older CI run a new CI attestation.
The stage manifest pin was 0fa5877292390365c0852137cd9bd9f70017c088f53255f53df669d734d8c190.

Results: 49 baseline + 53 shell-offline + 28 training + 407 V3 = 537 assertions.
Seven distinct owned browsers cleaned; all three cutover servers closed;
five transcript hashes verified; 373 standalone QA/Android tests passed;
TypeScript and production build passed. The six-file local evidence directory
is .bodyforge-qa/four-probe-integrated-20261209 in the integration worktree.
Receipt: 4808 bytes, SHA-256
ae39093a2ff037c32951acbfd87659b94f73edd76493c29ce3ca86fcb1ae981d.

The gate status is BF704_FOUR_PROBE_BOUNDED_GATE_PASS_NOT_RELEASE_APPROVAL.
No field devices, real camera workouts, cold CDN, power-loss durability,
training-worker rollback, live hosting or rollback permission are certified.
The ordinary required GitHub workflow is unchanged. The provisional runner
must be integrated and the full procedure rerun after final source review.
