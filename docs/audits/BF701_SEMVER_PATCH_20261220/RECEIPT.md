# BF-701 — semver lock remediation: immutable verification receipt

**Capture date:** 2026-12-20 UTC; live-repository and CI status are snapshots, not release claims.

**Workspace:** `/home/user/BODYFORGE`

**Current branch:** `arena/655105e9-bodyforge` (unchanged)

**HEAD at capture:** `e3a3d47807bee439659150d43d74f1ae6be1e180`

**`origin/main` at last fetch:** same commit.

**Original branch base (branch note):** `8f6bb976842b3ca5e22f182a730ce14a0f638790`; this existing branch was fast-forwarded to the recorded main commit without switching branches.

**Status at verification capture:** BF-701 lockfile remediation and the separately scoped BF-702 QA changes were verified locally before the requested PR was opened. A Vite preview-host allowlist repair was then verified separately and is documented below. This receipt does not claim merge, deploy, or release.

## Scope and provenance

The security change is limited to the existing development-only transitive `semver` lock entry. The dependency path, read directly from `package-lock.json`, is:

```text
@vitejs/plugin-react@5.2.0  →  @babel/core@7.29.7  →  semver
                                 semver range: ^6.3.1
```

The clean baseline lock resolved `semver@6.3.1`; the candidate lock and installed package resolve `6.3.2`. The parent range already permits `6.3.2`. `package.json` is byte-identical to `HEAD`; no direct dependency, override, application/runtime dependency, game source, user save, reward rule, public asset, or production feature changed for BF-701.

**Baseline lock SHA-256:** `0cf1f6411c6b4102fc93cbe961152c0391acbe9b5347ed2bbd6fd86d9ad29e67`

**Candidate lock SHA-256:** `7bc140b76a837030eb31d2078e7ad04b57eb868202fb740204be963982e3616b`

**`package.json` SHA-256, both `HEAD` and worktree:** `a4dcea381e1ba017c5fed226efc375f90f073b79b0a5786904c767b626bb864f`

The baseline package files were read from Git `HEAD`, not reconstructed by editing the candidate lock. `evidence/baseline-full.json` is an `npm audit --json` run in a disposable temporary directory containing `package.json` and `package-lock.json` copied from `HEAD=e3a3d47807bee439659150d43d74f1ae6be1e180`.

## Exact lock delta

`git diff -- package-lock.json` is exactly 3 insertions / 3 deletions under `node_modules/semver`:

| Field | Baseline | Candidate |
|---|---|---|
| `version` | `6.3.1` | `6.3.2` |
| `resolved` | `https://registry.npmjs.org/semver/-/semver-6.3.1.tgz` | `https://registry.npmjs.org/semver/-/semver-6.3.2.tgz` |
| `integrity` | `sha512-BR7VvDCVHO+q2xBEWskxS6DJE1qRnb7DxzUrogb71CWoSficBxYsiAGd+Kl0mmq/MprG9yArRkyrQxTO6XjMzA==` | `sha512-GYrCADwpu6yV5OAvchkQ27Z5wwMxWAEMg5NNWjyHh/5DboFFqbdbvYNIvZouQpxXyeMPoTOh0vdPYKlf0ZswdQ==` |

No package manifest, optional-platform metadata, or unrelated lock entry changed. The separate Vite preview-host allowlist repair is documented below. Source/config/receipt whitespace checks pass; verbatim test/build logs intentionally retain runner-generated trailing whitespace.

## Audit evidence

The immutable raw reports and parsed dependency-chain evidence are in `evidence/`; `evidence/README.md` describes provenance and interpretation. File SHA-256 digests and byte sizes for both work items and their evidence are recorded in `docs/audits/BODYFORGE_20261220_SHA256SUMS` and `docs/audits/BODYFORGE_20261220_FILE_INVENTORY.tsv`, respectively.

| Check | Result | Evidence / boundary |
|---|---|---|
| Baseline `npm audit --json` using the exact `HEAD` package files | **1 moderate finding; exit 1 expected** | `evidence/baseline-full.json`: `semver`, installed `6.0.0 - 6.3.1`, affected `>=6.0.0 <6.3.2`, `fixAvailable: true`; GHSA `GHSA-rfgr-cjwv-66j6`. |
| Baseline `npm audit --omit=dev --json` using the exact `HEAD` package files | **0 production vulnerabilities; exit 0** | `evidence/baseline-production.json`; verifies the production graph was already clean before this dev-only change. |
| Candidate `npm audit --json` | **0 vulnerabilities; exit 0** | Raw `evidence/current-full.json`; counts `0/0/0/0/0`. |
| Candidate `npm audit --omit=dev --json` | **0 production vulnerabilities; exit 0** | Raw `evidence/current-production.json`; counts `0/0/0/0/0`. |
| `npm ci` | **PASS, exit 0** | Run after the lock patch; 99 packages installed, npm reported 0 vulnerabilities. |
| Lockfile/installed-package read-back and `npm ls @vitejs/plugin-react @babel/core semver --all` | **PASS** | Both lock and installed `node_modules/semver/package.json` say `6.3.2`; the expected development chain is shown in `evidence/npm-ls-dependency-chain.txt` and `evidence/dependency-chain.json`. |
| Semver range probe | **PASS** | `^6.3.1` normalizes to `>=6.3.1 <7.0.0`, admits `6.3.2`, and excludes `7.0.0`; machine-readable result in `evidence/dependency-chain.json`. |
| `npm test -- --reporter=dot` | **PASS, exit 0** | 219 files; 2,328 tests passed, 3 skipped. Raw runner output: `evidence/vitest.log`; exact run interval/exit: `evidence/vitest-run.meta`. |
| Standalone QA/native discovery | **PASS, exit 0 with explicit skips** | 659 tests total: 652 passed, 7 skipped, 0 failed. The six platform/runtime skips and one native-Web-Locks API skip are enumerated in the full log `../BF702_QA_RUNTIME_COMPAT_20261220/evidence/standalone-qa.tap`; the Web Locks skip is not counted as native behavior verified. |
| `npm run build` | **PASS, exit 0** | TypeScript and production build succeeded. Raw output and run metadata: `evidence/build.log`, `evidence/build-run.meta`. Existing warning: `Avatar3D` minified chunk is 803.64 kB (>500 kB Vite warning threshold), below the separate 840,000 B additional-avatar budget. |
| `node qa/bundle-on-demand.mjs` | **PASS, exit 0** | Raw output and run metadata: `evidence/bundle-gate.log`, `evidence/bundle-run.meta`. Entry 183,626 B / 57,188 B gzip; camera chunk 154,182 B; initial graph 515,445 B; avatar additional 803,886 B / 840,000 B budget. |
| `BODYFORGE_DEV_ORIGIN=http://127.0.0.1:4173 npm run qa:privacy` | **PASS, exit 0** | Raw output and run metadata: `evidence/privacy.log`, `evidence/privacy-run.meta`. 17 private-path checks (HTTP 403 + `no-store`) and app HTTP 200. |
| Production-preview HTTP smoke | **PASS, including Arena proxy host** | Full response snapshot: `evidence/preview-http-smoke.json`; script, log, and run metadata are adjacent. After configuration, root and built JS both returned 200 with `Host: 4173-preview.e2b.app`; unrelated `preview.invalid` remained 403. `0.0.0.0:4173`: `/` 200 with app mount; `/assets/index-BlZUWOSE.js` 200 / 183,626 B; `/_bodyforge/review/reference-body-relief31.glb` 404 + `no-store`; private avatar and `.git/HEAD` paths 403 + `no-store`. Before the Vite allowlist fix, the platform-style host returned 403; see `evidence/preview-host-repair.log`. HTTP smoke only, not browser rendering. |
| Audit-output ledger | **RECORDED** | Current full/prod snapshots at `17:45:52–17:45:53` and exact-baseline production audit at `18:04:16`; command, exit, and count rows are in `evidence/npm-audit-summary.tsv`. |

## Arena preview host routing (separate operational repair)

After inspecting the existing port-4173 process, local requests to `127.0.0.1:4173` returned 200 and the listener was already bound to `0.0.0.0`. However, a request with the browser-preview-style `Host: 4173-preview.e2b.app` returned Vite 403: the hostname was not in `preview.allowedHosts`. The host-check response is recorded in `evidence/preview-host-repair.log`.

Added `preview.allowedHosts: ['.e2b.app']` in `vite.config.ts`. The allowlist is limited to the Arena preview domain suffix; it does not disable Vite host validation globally, and `preview.invalid` still returns 403. The separate preview server was restarted on `0.0.0.0:4173` after the config change. `npm run build` passed with the config loaded; log and interval are `evidence/preview-config-build.log` and `.meta`. The expanded HTTP smoke confirms both the root and built JS respond 200 with the platform-style Host header, while private paths remain blocked and the preview-only review endpoint remains 404. This operational config change is not part of the BF-701 semver lockfile remediation and is not evidence of a browser-rendering test.

## Environment, toolchain, and unverified gates

- Linux `6.1.158+`, x86_64; Node `v22.22.3`; npm `10.9.8`; Git `2.39.5`; Vite `8.4.4`.
- No Chrome/Chromium/Firefox binary, Blender executable, Android handset, or local V31 source GLB was available in this checkout. Browser rendering, visual/field/device acceptance, Blender asset-pipeline validation, and user-PC VS Code synchronization are **not verified** here.
- The SoT30 route files `29_INDEX_UPLOAD_MANIFEST.md`, `00_PROJECT_ROUTER.md`, and `07_UNIVERSAL_ROUTER.md` were searched for but were not present in this checkout. This receipt does not claim they were read.
- The production-preview process was already live at port 4173. An attempted duplicate Vite preview failed on Vite's existing command lock; the original process remained live and was used for subsequent checks. No application data or source files were changed by that failed duplicate start.
- One first HTTP probe used `/.bodyforge-qa/avatar/review` while expecting 404. The route is intentionally a private path and correctly returned 403; the actual preview-only review endpoint `/_bodyforge/review/reference-body-relief31.glb` was then probed and returned 404 + `no-store`.

## Parallel PR status (separate from BF-701)

PR #98 (BF-104) had already merged into the recorded base as `e3a3d47807bee439659150d43d74f1ae6be1e180` on 2026-12-20T17:20:59Z. No further merge was performed in this work.

At the latest PR #97 snapshot (`2026-12-20T18:11:27Z`), head `f94b6c0e6f50434963adbf7f21e16ee086f86bc4` had all seven visible checks completed successfully, including the 26-minute unit/artifact/synthetic-browser/release-receipt job (run `50657758960`) and BF-704 baseline run `50657758990`; snapshots: `evidence/pr97-status.json` and `evidence/pr97-review-status.json`. GitHub still reported `mergeable=MERGEABLE`, `mergeStateStatus=BLOCKED`. `reviewDecision` was empty, there were no review requests, and the visible latest review was an automated `COMMENTED` review; no human approval was visible. The branch-protection API returned HTTP 403 for this integration, so the specific repository rule behind `BLOCKED` is **unknown**, not assumed. PR #97 was not treated as merge-ready and no merge/bypass was attempted.

## Rollback and nonclaims

Rollback only the three `node_modules/semver` fields to the exact baseline values above after rechecking the live diff. Do not restore the whole lockfile if parallel work has changed it. This removes one moderate **development-toolchain** advisory; it is not a supply-chain certification, production-security audit, or release approval.

External advisory references: [GitHub GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), [OSV record](https://osv.dev/vulnerability/GHSA-rfgr-cjwv-66j6), and npm registry metadata for [`semver@6.3.2`](https://registry.npmjs.org/semver/-/semver-6.3.2.tgz). The lock's URL and integrity are recorded verbatim in the exact-delta table.

## ΔDΩΛ

**Δ** — pinned the compatible, patched dev transitive `semver` resolution to `6.3.2`; no manifest or shipped gameplay change.

**D** — immutable baseline lock → baseline audit report → minimal lock patch → clean install/read-back → current audits, tests, build, bundle, privacy and HTTP checks.

**Ω** — high confidence in the narrow dependency remediation; release/visual/device confidence remains lower because physical browser, handset, Blender, and live owner-PC checks were unavailable.

**Λ** — revisit if supported CI disagrees with the stored audit, a future advisory affects this graph, package-lock resolution changes, or PR #97's `BLOCKED` merge state changes after the repository's required review/protection condition is clarified.
