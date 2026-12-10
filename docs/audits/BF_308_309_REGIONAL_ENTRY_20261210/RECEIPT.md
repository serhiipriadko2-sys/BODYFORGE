# BF-308 / BF-309 ? local V39 regional entry checkpoint

Date: 2026-12-10. Base: 9b9a0727299f6ac4c7fadc1a1d779009ff101c22. Status: TESTED_LOCAL / PARTIAL relative to BF-308?315. No physical-device, production activation, commercial rights, deployment, or owner-art-acceptance claim.

## Contract and scope

- The regional Vite development mode selects V39 at the plain local URL. One selector resolves the renderer and zone controls; exact historical review links remain compatible, explicit legacy/invalid/duplicate queries fail closed. Regular development and production remain unchanged.
- Regional purchases use the existing V1 domain and renderer readiness. Existing 4-group saves are projected for viewing and migrated only upon a valid purchase; exact debit and durable receipt are preserved. No schema/economy or origin migration.
- All 16 pinned resources verified (15 ignored local files, 33,466,436 bytes; one already tracked public skin tile). Local bytes remain in .bodyforge-qa; no experimental model or derivative is added to Git, public, or dist. The existing cc0 renderer-source marker is not a license determination.
- The original owner worktree and user profile were not modified. The candidate worktree was fast-forwarded from f1179fc to the exact base above without replacing the pre-existing untracked test.

## Reproduce locally

Use the explicitly selected regional mode only in the candidate checkout with the existing verified local assets. Preserve the owner origin: a different scheme, hostname or port has a separate browser save.

    npm.cmd run dev -- --mode regional --port 5251 --strictPort
    # http://127.0.0.1:5251/ in an independent profile for review
    node qa/regional-studio-launch-e2e.mjs

The browser QA owns its own Vite loopback port and disposable Chromium profile. It does not use or alter the review server or the owner browser. Re-run only if pinned local inputs are present. No production query can enable the development renderer.

## Verification

| Check | Result |
|---|---|
| Initial pre-fix regression | 1 FAIL / 3 PASS; plain regional-mode URL did not enable regional controls |
| Focused regression | 15/15 PASS, 4 files; 540 independent per-zone weight transitions across three builds |
| Full Vitest | 211/211 files; 2191 passed, 3 skipped, 0 failed; 237.97 s; exit 0 |
| TypeScript/Vite production build | exit 0; entry 388344 bytes, <=397408 budget; Avatar3D chunk warning remains |
| Production boundary | 103 files checked, zero V39 review asset/identifier hits; entry SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3; HTML SHA-256 c0360ed884a2406df1ac39ff9bd73f35f3539eb948f60d3ae86be6af1cf1248b |
| Browser QA | initial run failed on a harness selector (canvas metadata was incorrectly queried on the shell); corrected selector + fresh document proof, 32 checks PASS, 43.92 s, exit 0 |
| Cleanup | owned Chromium cleanup PASS; remaining=0; isolated dev server closed |
| Exact save | legacy arms 1/5 projects to 2/12; biceps 2->3; coins 100->75, exact 15-zone vector, unchanged XP/history, strict IndexedDB wallet digest settled; reload restores bytes and geometry |
| Asset failure | blocked local pigment request disables all regional purchases; wallet remains exact |
| Geometry | changed only BICEPS_VOLUME and BICEPS_RELIEF weights and actual vertex-buffer fingerprint; no claim that all geometry combinations were newly visually validated |

## Evidence and read-back

| Source | Bytes | SHA-256 |
|---|---:|---|
| src/lib/muscleZones.ts | 7507 | 882715b82726822c305374f59998b7d06402dbe5cfa3e0550d2fd7e1b1c72c33 |
| src/components/Avatar3D.tsx | 82173 | b34acdb1dd47cc8c2dd3f3d4ed7a79522d1257c8e21318e7ef0ea26ca0d751fd |
| src/lib/regionalStudioLaunch.test.ts | 3891 | 0106f6308bd9e21fea9700df742ec0e61aa1e364812be2dee56c29dac00ee407 |
| qa/regional-studio-launch-e2e.mjs | 14006 | 1ad27b6bb45d4d2e15ce79537331bd9f203f7079d0e688d3f81a066d028723ea |

Local-only screenshot receipts (same synthetic profile; 390x844 Chromium viewport, reduced motion; full-body legacy/new screenshots inspected, torso purchase pair captured). Raw screenshots and the licensed source assets are intentionally not committed.

| Screenshot | Bytes | SHA-256 |
|---|---:|---|
| 01-legacy-hero.png | 203806 | 0569dce6889cc1b8b8c481ce0bfd2ca2455747a914c8e10cc0990885bae11a66 |
| 02-v39-full.png | 199311 | 1d1fec5ad924c836737e7cf14f3a0a281cb07fd89b723ac5e4f60ccd90f8d2f4 |
| 03-v39-before.png | 201963 | 6bff80600f4ce9e0b18ab0ac6725b6ffc5e046383c9c2887ec321844a3eee65e |
| 04-v39-after.png | 205281 | a5b44367d4ee16d2c508e13b11e20b07ab862bb158bd26e2b01c9d073d4ea278 |

Visual assessment: the actual local V39 model and regional panel are visible without query; the face, limb pose, garment edges and shoes still need art improvement. This is not a completed V40?V43 integration or AAA acceptance.

## Remaining gates and rollback

BF-310: actual deformation/garment geometry matrix beyond weight channels, 585 isolated states and risk-based combinations. BF-311?313: head/neck/eye/skin/motion. BF-314/315: owner-art sign-off, real phone measurements, rights clearance, safe production-like activation. Main release qualification and all required CI gates remain separate.

Rollback: stop only the candidate-owned local server or run ordinary development mode / explicit legacy link. Do not remove or flatten saved zoneProgress; preserve the existing versioned domain. For source rollback use a reviewed revert of this isolated commit, not a reset of the owner tree.

Delta: one local selector, no manual review query. Trace: exact base, tests, production boundary and browser receipts above. Confidence: local functional candidate; no physical-device or release claim. Revisit: CI, owner review, geometry/art, rights, device budgets.
