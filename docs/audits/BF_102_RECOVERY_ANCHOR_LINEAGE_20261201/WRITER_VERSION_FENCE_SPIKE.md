# BF-102 - Browser-native writer version fence spike

Date: 2026-12-01
Status: OBSERVED_LOCAL_SCOPED / NO PRODUCT MIGRATION
Workspace: G:/github/BODYFORGE
HEAD: 3941ea8d8e2f90cd14290201d7a16056059f425a
Evidence: .bodyforge-qa/bf102-anchor-lineage-check-20261201/
Predecessor: RECEIPT.md

Hypothesis: because the current V3 packed profile store opens its database at explicit IndexedDB version 1, an acknowledged version-2 upgrade can refuse that old store's future transactions, while an aborted upgrade preserves version-1 access. An open old connection must be released before the upgrade is acknowledged. This is a feasibility test, not permission to migrate the owner wallet.

Experiment: extend the existing isolated source-module Chrome harness. Use only its synthetic V3 wallet and independent synthetic anchor. The test attempts an aborted versionchange, compares exact physical revision/records, holds a synthetic v1 connection, confirms versionchange and blocked events, releases only that owned connection, commits a synthetic v2 upgrade, checks native lower-version open rejection, invokes the actual v1 product wallet read/transact API, and compares all prior physical wallet records. The mutation callback must never run.

Result: exit 0. 90/90 assertions in the extended run (includes 76 existing assertions; do not aggregate overlapping runs as independent samples). Native aborted upgrade returned AbortError; original physical records and old snapshot were unchanged. The open v1 connection blocked the update until explicitly closed. The v2 upgrade preserved all inspected physical records. Native version-1 open returned VersionError. The actual old product read returned unavailable and transact returned unavailable with zero callback invocations. Independent anchor readback unchanged. Disposable Chrome cleanup PASS, owned dev server closed, known source freeze 579/579 before and after.

Concurrent scope: the final inventory recheck detected three added paths: qa/writer-version-fence-e2e.mjs, src/lib/profileWriterVersionFence.test.ts and src/lib/profileWriterVersionFence.ts. None of the 579 previously frozen paths changed. These additions were not authored, modified, invoked or claimed verified by this spike. The preceding full-unit/build/production receipt applies to its exact 579-path snapshot, not the enlarged tree. Stop further overlapping writes and reconcile ownership before starting a new batch.

No product source changes in this spike. No real player storage, APK, installation, public origin, network publication, schema rollout or recovery activation. This does not block arbitrary code opening v2, historical legacy localStorage writers, whole-origin deletion or an old client that never releases its connection. It does not prove a safe v2 reader, atomicity across the independent anchor and wallet databases, or valid restoration. Review the parallel version-fence module against exact revision/snapshot and recoverable acknowledgement; handle upgrade abort, blocked, cancellation and uncertain outcomes; refuse legacy/v1 writers; then integrate revoke-before-mutation and reserved-generation recovery. BF-102 remains open.

Reference: W3C IndexedDB 3.0, section 5.1 opening a database and section 5.2 closing a connection, https://www.w3.org/TR/IndexedDB-3/.

| Evidence file | Bytes | SHA-256 |
|---|---:|---|
| writer-version-fence-browser.mjs | 20719 | 41812db2b00db1e316016983fb024363fd611a1cad3cdbb76d583b3146234b12 |
| run-writer-version-fence.mjs | 2240 | ec6dc2776baa54e212e06921672776049d45489e32de50e033ff0607cca1f236 |
| writer-version-fence-browser.log | 810 | 8634fb5c42fb2a000bc2e5ed4c97a1df840db095ca0936a83c1ba583ae86644c |
| writer-version-fence-runner.log | 1926 | 9c05dc839cd4cab881dc317bc266c3bc018e18956e0f107934af181b674c3e67 |
| integrated-source.json | 76430 | ca68ce2a9ced5d4ca18d0af71939bd28bb5c20e6f78e3b681ed95beb61c3ad94 |
