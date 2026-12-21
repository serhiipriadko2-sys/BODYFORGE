# ADR BF-701: patch the vulnerable transitive `semver` lock entry

**Date:** 2026-12-20

**Status:** Accepted for a local, lockfile-only remediation; merge/release status is separate.

**Scope:** `package-lock.json`; no production source or package manifest change.

## Context

On the clean project baseline `e3a3d47807bee439659150d43d74f1ae6be1e180`, `npm audit` reported one moderate advisory, GHSA-rfgr-cjwv-66j6, for `semver@6.3.1`. The development-only dependency chain is `@vitejs/plugin-react@5.2.0` → `@babel/core@7.29.7` → `semver@6.3.1` before this patch; the parent package range is `@babel/core`'s `semver: ^6.3.1`. `npm audit --omit=dev` reported zero vulnerabilities. This is therefore a toolchain exposure, not evidence that vulnerable code is present in the shipped application.

The advisory affects semver range parsing and lists `6.3.2` as the patched release for the existing 6.x line. The parent dependency range `^6.3.1` already permits `6.3.2`.

## Decision

Update only the `node_modules/semver` lock entry to `6.3.2`, including the registry URL and integrity digest. Keep `package.json`, parent package versions, platform-specific optional dependency metadata, and application/runtime files unchanged. Do not force an upgrade or add a direct dependency/override.

## Alternatives

- **Defer because this is dev-only:** rejected; the patch is within the existing declared range and removes a known moderate advisory at negligible compatibility cost.
- **Upgrade Babel/Vite or add a root override:** rejected; neither is needed to select the already-compatible patched version.
- **Apply a broad lockfile regeneration:** rejected; `npm audit fix --package-lock-only` also removed existing glibc/musl metadata from optional native packages. Those unrelated changes are outside scope and were discarded.

## Consequences / price

- `npm ci` will resolve the patched semver tarball without changing the package manifest.
- No shipped feature, reward rule, save format, game progress, asset, or public artifact is intentionally changed.
- The production dependency graph was already clean; this remediation does not convert that fact into a claim of general supply-chain or release security.
- A future clean install and the repository's normal tests/build remain mandatory.

## Tests / QA

Required for this candidate:

1. Confirm the lock resolves exactly `semver@6.3.2` and `npm ls semver` agrees after `npm ci`.
2. Run `npm audit` and `npm audit --omit=dev`; retain exact outcomes.
3. Run Vitest, the standalone QA/native test command, TypeScript/production build, and the existing bundle gate; classify any environment-only failure rather than hiding it.
4. Inspect `git diff --check` and prove the lockfile diff contains only the semver version, resolved URL, and integrity fields.

## Diff scope

- `package-lock.json`: one transitive package entry, lockfile-only.
- This ADR: decision and rollback rationale.

No asset, Blender scene, user save, external service, camera data, APK, or release target is modified.

## Rollback

If a clean install or supported toolchain regresses, restore only the three fields of the semver lock entry to the recorded preimage (`6.3.1`, its original tarball URL, and original integrity), after rechecking the live diff. Do not restore the whole lockfile if unrelated work has since changed it. Re-run `npm ci` and the affected gates; leave the advisory visible until a replacement fix is qualified.

## ΔDΩΛ

**Δ** — replace the vulnerable development-only semver resolution with the patched compatible 6.3.2 release.

**D** — `npm audit` and the published advisory identified the affected range; parent range already admits the patch; only the lock entry is in scope.

**Ω** — high confidence in the dependency/advisory identification; application impact remains low and no runtime exposure is inferred.

**Λ** — revisit if the lock resolves differently, the patch fails a supported install/test, or the upstream advisory/version range changes.

## References

- GitHub Security Advisory: https://github.com/advisories/GHSA-rfgr-cjwv-66j6
- Open Source Vulnerabilities record: https://osv.dev/vulnerability/GHSA-rfgr-cjwv-66j6
