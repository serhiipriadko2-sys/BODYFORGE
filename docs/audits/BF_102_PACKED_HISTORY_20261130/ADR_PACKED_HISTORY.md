# ADR-BF102-20261130: bounded lossless packed profile rows
Status: IMPLEMENTED_LOCAL in isolated candidate V3; production adoption not authorized. No real-data cutover.

## Context
BF-102 requires transactional retention and no silent empty state. V2 stores each exact logical row separately but repeatedly stores historical baseline strings. Prior verified evidence: BF_102_PREPARATION_RECOVERY_20261130/RECEIPT.md. V2 and legacy databases must remain intact. The tested 1024-workout history contains 48,529,716 logical UTF-16 code units. A new storage format must preserve all raw originals, including opaque and noncanonical strings, rather than normalize away evidence.

## Decision
- V3 uses a distinct IndexedDB namespace with the existing strict partition engine as its physical backing. Each row has an explicit raw or gzip tag. Compress only rows of 1024 through 1048576 raw code units, only if the resulting base64 envelope is smaller; otherwise store the exact raw string. Keep existing logical 16 Mi per-row, 64 Mi total and 100000-entry bounds; physical envelope overhead can reject a boundary-size incompressible snapshot. No automatic V1/V2 upgrade or legacy fallback.
- Gzip input is the JSON-quoted string, not a direct UTF-8 conversion of the original string. Canonical string escaping preserves isolated UTF-16 surrogates as well as whitespace, control characters, and opaque text. Check the codec by exact decode before writing. Validate tags, canonical base64, declared sizes and aggregate logical capacity before decompression; bound retained expansion to six bytes per declared code unit plus two quotes, with at most four concurrent row codecs. Corrupt or unsupported compressed rows fail closed. Gzip checks and exact roundtrip are not authentication or anti-cheat.
- Read a physical point-in-time snapshot, decode outside the IDB transaction, compute a synchronous speculative logical draft, encode only changed rows, then compare the revision AND exact observed physical rows in the strict commit transaction. Commit decisions are captured before asynchronous packing. No asynchronous codec inside an active IDB callback, stale draft rebase, or blind retry. Exact physical readback and transaction completion precede acknowledgement. Cancelled or unknown outcome requires observation, not assumed rollback.
- Preserve the existing logical exact-copy format: export logical originals, inspect digest and paid-history semantics, confirm initialization only into a separate empty destination. Source V1/V2 stays unchanged. Existing UI accepts the injected V3 store for QA only. No ordinary application entry change.

## Alternatives and costs
Rejected: lossy baseline deduplication; reconstructing baseline from current wallet; whole database compression inside a live IDB transaction; unchecked decompression; replacing source DB; treating a matching revision alone as proof exact physical records have not drifted. Browser native gzip avoids a dependency and uses standard streaming. Base64 overhead is included in the measured row payload. The current implementation still reads and reconstructs the full logical snapshot and performs full physical readback; repeated logical baseline growth and total capacity remain open. No mobile RAM, latency, disk-file-size, battery or quota guarantee.

## Evidence and acceptance
Actual desktop Chrome, identical 1024-workout source after V2 wallet mutation: V3 logical 48,529,716 units, encoded physical rows 3,992,027 units (1025 compressed of 1026 rows), revision JSON 95,394 units. Exact originals verified. V2 wallet rows 113,989 units vs V3 10,667 units, both two rows plus revision. Single-run V2 seed 556 ms / wallet 769 ms; V3 seed 1424 ms / read 604 ms / wallet 876 ms. Physical row payload reduction is about 91.8%, not measured disk savings or latency improvement. Candidate source E2E: 824 checks; 10 V3 competing pairs, actual abort/readback, same-length codec corruption, cancellation, UI claim and explicit V3 restore. Unit tests cover bounds, canonical Unicode/opaque originals, corruption, stale/physical drift and abort. See receipt for final gates.

Sources:
- https://www.w3.org/TR/IndexedDB/
- https://developer.mozilla.org/en-US/docs/Web/API/Compression_Streams_API
- https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction
- https://tc39.es/ecma262/2025/multipage/structured-data.html
- https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria

## Remaining gates and rollback
Reduce full logical reads/CPU without weakening integrity, complete legacy and auxiliary migration and reverse recovery, establish exclusive authority across old offline clients, prove real production multitab and full release gates, and independently validate mobile. V3 cannot be read as a V2 logical database; never reroute silently or delete source. Code-only rollback restores verified preimages, removes only exact new paths, preserves unrelated work and every source database. No owner migration performed.

Delta: bounded reversible V3 physical rows. D: exact candidate receipts. Omega: local scoped PASS only. Lambda: reopen on corruption, capacity, source drift, gate failure, migration or authority conflict.
