# ADR BF-102 — portable V3 recovery checkpoint

Date: 2026-12-01. Status: implemented locally; verification recorded separately.

Context: strict IndexedDB durability protects a transaction, not deletion of its database or origin. The existing evidence export is explicitly incomplete. The legacy retirement marker identifies the source/cutover generation, not the latest acknowledged transaction. Reinstating an old snapshot as an active wallet could lose paid workouts and reopen stale writers.

Decision: a versioned canonical UTF-8 checkpoint containing all exact quiet V3 snapshot rows (including the active binding), the original retirement marker, timestamp, revision and SHA-256. Validate the existing paid-history/quiet-copy contract and exact binding; read again before publishing the export. An explicit local download and independent file inspection are available in the active V3 settings. Missing-target screens permit read-only inspection using the surviving exact retirement marker. No database recreation, file-driven activation, new authority, fallback or network transfer. The verified file can be older; freshness always unknown. This is a prerequisite for a future durable recovery/monotonic revision protocol, not that protocol.

Alternatives: automatic replay of any checksum-valid file (rejected: stale data, replay and ABA); same-origin duplicate database (not independent of origin eviction); exporting only displayed totals (insufficient history). External file retention remains the user's responsibility; no browser can guarantee it persisted simply because a download was requested. SHA-256 is integrity evidence, not authenticity.

Sources: W3C IndexedDB 3.0 durability and transaction commit semantics (https://www.w3.org/TR/IndexedDB/); MDN Storage quotas and eviction criteria (https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

Verification: exact file bytes, actual synthetic browser deletion, local file read-back, older file, tamper rejection, missing-target refusal, zero wallet writes, unit and release parser gates. Retain all preimages. Rollback only this patch after checking postimage hashes; no player data migrations. Physical-device and all-origin-loss recovery are not verified.
