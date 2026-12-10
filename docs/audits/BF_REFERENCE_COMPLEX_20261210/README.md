# BODYFORGE reference reconstruction — complex local review

**Status: TECHNICAL PASS / VISUAL NOT MATCHED.** Scope: local review of the owner's pinned six-view reference, not an accepted production avatar. Base commit: `5b452cff8d21a1b2f339e47c9516d4d544ef8c26`.

## Sprint receipts

- Material V2: 24 source UV tiles repacked into a 3072 x 2048 atlas, original UV preserved; 2,333,868 covered samples, zero conflicting samples, base/shape coordinates exact. Albedo, tangent normals and roughness exported and packed. Procedural surface, not a scan of the reference person.
- Groom V2: 6,199 mesh ribbons; six head-mounted accessories; no vertices in the tested ear exclusion volume; one reversible rigid head-rotation check. Face shape unchanged. Earlier groom was too straight along the hairline.
- Anatomy V2: 17 modified shape keys across 14 zones; Basis exact; 40 fixed-pose sampled states; no new garment intersections, collapsed triangles or orientation reversals in those states; no new self-overlap pairs at 0/180 and 180/180. Anatomy V1 rejected after 25 additional nonadjacent self-overlap pairs at full growth. V2 preserves the prior fields in the contact region. Initial material V1 had periodic microtexture and a receipt serialization failure; retained locally, not qualified.
- Existing nonadjacent BVH triangle pairs remain: 245 at zero (222 foot, 23 head/mouth); 301 at full (same plus 56 axilla). These counts are not a full collision/animation certificate. No new-pair claim beyond the sampled scope.
- Independent readback: four pinned Blender stages reopened; original UV and packed texture hashes verified, 390 per-mesh single-zone states, exact reset, 2 meshes with 30 GLB morph targets, original body bounds preserved on reimport (max error 3.58e-7 m), all 11 anatomy renders decoded. See BLENDER_READBACK.json. Original creation receipts keep their original readback flags; the separate readback is the later verification.
- Browser: 257 checks, 21 progression cases plus detailed cameras. Asset hashes, head accessories and skin map dimensions checked; no save/profile writes; private source paths and forwarded requests denied. See BROWSER_RECEIPT.json.

## Review and reproduction

Open `http://127.0.0.1:5272/qa/reference-complex-review.html` on the owner PC. It uses two pinned real GLBs with six cameras, previous/new switch, level and zone selection, and full/head/torso/legs view. The different renderers are not pixel-identical.

Local Blender candidate: `.bodyforge-qa/reference-canon/reference-anatomy-run02/BODYFORGE_REFERENCE_ANATOMY.blend`, 17,557,746 bytes, SHA-256 `a064bc4bc354ea89dd2c294cf0190668143248d45087ef0aae5f4ed62aa7826a`.
Local GLB: `reference-body-anatomy.glb`, 23,370,448 bytes, SHA-256 `5c7a3590f0b4881beba8c79301cb442ed35c7663ddf6e377050587ab2c410609`.

Scripts use Blender 5.2 Python, pinned prior local files and a fresh output directory. Their write-once guards intentionally refuse existing outputs. No raw owner reference, source mesh bundle, screenshots or binary models are included in Git. MANIFEST.json binds the working-tree bytes and receipts. Windows checkout line endings may differ from Git-normalized text. Earlier candidate scripts retained under the ignored local reference-canon/earlier-scripts directory. Prior reviewed checkpoints unchanged.

## Next gate

Owner reference likeness has not been achieved. Facial geometry/expression, relaxed hand pose, deeper anatomically controlled legs/back/abs, detailed skin and hair, existing mesh contacts, animation and mobile cost are open. Head has a rigid attachment, not full facial rig; fingers have no articulated bones in the current rig. The 23.37 MB GLB is a local review export, not a mobile budget pass.

Do not integrate into the game or claim release readiness until visual owner acceptance and subsequent performance/animation gates. No production, save, economy, camera or deployment change.

## Integration verification

Build exit 0. Review TypeScript and browser exit 0. Full Vitest suite: 213 files, 2,198 passed, 3 skipped, exit 0. Loopback preview served the pinned 23,370,448-byte GLB, and direct private .blend access returned 403.
