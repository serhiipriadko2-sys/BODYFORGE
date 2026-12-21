# BF-701 evidence bundle

All timestamps are UTC, 2026-12-20. Raw npm audit JSON is kept beside this index. Sanitized PR #97 check/review-state snapshots are in `pr97-status.json` and `pr97-review-status.json`; raw Vitest, build, bundle, privacy, and HTTP evidence is also stored here. `preview-http-smoke.js` additionally verifies the Arena-style `e2b.app` Host header and confirms unrelated hosts remain blocked. Combined file hashes are in `../../BODYFORGE_20261220_SHA256SUMS`.

## Reports

| File | Command/input | Exit | Vulnerability counts (`info/low/moderate/high/critical`) |
|---|---|---:|---:|
| `baseline-full.json` | `npm audit --json` in a disposable temp directory containing `package.json` and `package-lock.json` read from `HEAD=e3a3d47807bee439659150d43d74f1ae6be1e180` | 1 (expected: findings) | `0/0/1/0/0` |
| `baseline-production.json` | `npm audit --omit=dev --json` against the same exact baseline package files | 0 | `0/0/0/0/0` |
| `current-full.json` | `npm audit --json` against the patched working tree | 0 | `0/0/0/0/0` |
| `current-production.json` | `npm audit --omit=dev --json` against the patched working tree | 0 | `0/0/0/0/0` |

The baseline report attributes the one moderate finding to transitive `semver`, with affected range `>=6.0.0 <6.3.2`, installed range `6.0.0 - 6.3.1`, and `fixAvailable: true`. The current full report contains no advisory entries. The production-only report was already clean before the development dependency patch; its zero result is not attributed to this change.

`npm-audit-summary.tsv` is the concise command/exit/count ledger. The raw JSON files are authoritative for advisory metadata. A one-off auxiliary display command initially passed a relative JSON path to Node's `require()` without a `./` prefix and emitted `MODULE_NOT_FOUND`; this did not affect any npm audit invocation or JSON report. The reports were subsequently read with `JSON.parse`, and the results above match their metadata.
