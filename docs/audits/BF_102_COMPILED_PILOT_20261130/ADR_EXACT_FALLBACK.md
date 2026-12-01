# ADR addendum - exact transactional fallback and no fresh reset
Date: 2026-11-30. Status: implemented locally; synthetic QA only.

Observed negative gate: first compiled pilot cross-origin run successfully imported the exact source, then failed on the first ordinary daily claim because saveProfile normalized the old short-history primary before storing it as fallback. The logical wallet was correct, but the stated exact-original contract was violated. This was an actual product-path failure, not a harness selector mismatch.

Decision: synchronous private transactional drafts declare preserveExactFallback. In that port, a valid previous raw primary is the exact fallback; semantically unchanged saves with a valid backup retain the original raw primary rather than normalize it; explicit backup recovery restores exact validated raw fallback. Ordinary localStorage behavior and existing long-history retention policy are unchanged. Strict transaction abort and exact readback remain authoritative. No new economic rule, database schema, dependency or real-data write.

Pilot gameplay store also declares allowFreshRecovery=false. Reject empty recovery at operation boundary and hide the fresh-start control in its recovery UI. Existing candidate and ordinary recovery behavior are unchanged. A missing, empty, foreign, or physically inconsistent destination must not silently open or reset. A structurally valid damaged primary retains its originals and offers explicit backup recovery.

Tests: 51 targeted assertions across six Vitest suites; actual compiled pilot second run 98 browser assertions including exact fallback, stale-tab conflict after lost invalidation hints, cross-origin restore, damaged wallet recovery without reset, physical missing-row rejection. Typed release evidence parser accepts the successful report only. Initial failure and first no-write patch-anchor failure retained for traceability.

Tradeoff: larger fallback where original whitespace/unknown fields are present; exact preservation is preferred over normalization for the private transactional port. Explicit legacy rollback is not solved. Undo only the scoped code changes using prior hashes; retain all source/destination data.
