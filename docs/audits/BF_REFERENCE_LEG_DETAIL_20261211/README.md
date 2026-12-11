# BODYFORGE lower-limb relief review — 2026-12-11

**Status: LOCAL TECHNICAL CHECKPOINT / VISUAL NOT MATCHED.** Source commit `49af3fc4239330237ef5cf91c6c7ce83326466cb`. Owner image is unchanged. No production avatar activation, save/economy/camera edits, or merge to main.

## Sprint A — leg shape diagnosis and two candidates

Actual source is the verified Tailoring V2 scene. Rest joints and existing thigh/calf morph support were inspected. The previous QUADS_RELIEF has a maximum displacement of about 22.305 mm near the upper lateral thigh. The maximum source figure still lacks distinct long anterior and posterior muscle planes in matched render views. The new field uses the bone-aligned radial plane with smooth angular/longitudinal weights inspired by the rectus femoris, vastus lateralis/medialis, hamstrings, and medial/lateral gastrocnemius. These are artistic parameter choices, not a medical model or measured anatomy. The outer thigh, lower medial teardrop and posterior calf shapes have different envelopes. Scope is limited to exposed skin below the garment hem, above the ankle, with a knee exclusion interval. No volume field or unrelated relief field changes.

V1 blends the former relief toward separate lobes; the close-up remains too smooth. V2 uses signed, bounded additions and shallow separations, with negative corrections limited by existing local relief and inward displacement attenuated. V2 is selected for further visual review. It does increase some final geometric displacements despite the unchanged volume keys; it is not a constant-volume deformation. The maximum per-key added change is 10.83 mm; the selected final QUADS_RELIEF peak is 31.13 mm. It modifies 2,166 unique body vertices (not the sum of per-key counts), protecting 40,176 of 42,342. Its front/back leg detail reads better in the browser, but the improvement remains moderate and substantially short of the reference. Stronger side lighting makes the differences easier to see; it is not a likeness metric.

## Sprint B — verification

Both variants pass seven mathematical tests each (14 total), 53 growth cases each and 12 nearby leg pose cases each. Growth cases compare actual body/garment overlap IDs, relative triangle area and orientation. No new body or garment overlap pairs, no axillary contacts, no severe collapse or orientation reversal in these sampled growth states. Selected worst relative triangle area ratio is 0.9059865; the pose sweep covers 0/1.5/3/4.5 degree thigh settings at 0/6/12. Not unrestricted animation validation. Both variants were generated from the same immutable source and saved separately.

Independent reopened V2 verification checks exact Basis and all 27 unrelated body shape keys (including every volume key), all garment keys, weights, topology, rig, UVs and packed skin/garment textures. The old 0/180 evaluated body is exact. Blender verification covers 390 per-mesh single-zone states, followed by separate GLB reimport parity at 0/90/180; max nearest-vertex difference is about 2.041e-6 m for the body and 3.954e-7 m for clothing. 16 render files decoded. The prior tailoring roughness channel still has zero decoded difference from the original map. Browser: 438 checks and 33 growth cases, six actual views, three lighting modes, protected base/skin/UV and 27 unchanged body morph position arrays, exact garment position/morph arrays; all 12 unrelated-zone rasters match. The minimum endpoint matches exactly. No game storage accessed by the review page.

## Sprint C — remaining contact diagnosis

Read-only diagnostic locates all 245 inherited body triangle-pair overlaps at 0/90/180: 109 left foot, 113 right foot, 23 head. Toe contact bounds are concentrated around the outer forefoot close to the floor (not calf or ankle). There are no body/cloth overlap pairs, but 12 garment self-pairs at each sampled state. This is a triangle-pair test, not a measured physical penetration depth. It does not repair the contacts. The first diagnostic invocation failed because the hash helper accepted Path but not str; fixed and rerun. A PowerShell summary command initially had a pipe syntax error, corrected in the later readback.

## Local review

`http://127.0.0.1:5274/qa/reference-leg-detail-review.html`

V2 scene `.bodyforge-qa/reference-canon/reference-leg-detail-run02/BODYFORGE_REFERENCE_LEG_DETAIL.blend`, 20,976,288 bytes, SHA-256 `33335ce5afe9fe47d822bb9e16a5ddfd47159ce18c11729bece119edcc5e0f0b`.
GLB 27,105,240 bytes, SHA-256 `e9b4686812454196a959a1a1d989be0bff49763a260bd5cdf151f14527206ad8`.

The existing loopback server was reused; exact pinned GLB, HTML and direct .blend denial verified. Old pages/routes retained. The model binaries, textures, owner pixels and screenshots remain local. The manifest binds working tree bytes (Git may normalize line endings).

## Reproduction and limits

Run Blender 5.2 with `--background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-leg-detail-blender.py -- 01 1.0` and the v2 script with `-- 02 1.0`. Both refuse overwriting an existing output. Run each field test, then `scripts/verify-reference-leg-detail-blender.py`, `scripts/diagnose-reference-leg-contacts-blender.py` and `node qa/reference-leg-detail-review-e2e.mjs`. Reverting the review source commit removes the route/page without touching previous scene files. The audit pins observed artifact bytes; regeneration in a different environment need not yield identical .blend metadata.

The reference still differs in muscle definition, leg proportions, stance, face, hair and overall realism. Additional foot/garment contact repair, animation and mobile qualification are open. Visual acceptance remains false.

## Method sources

- OpenStax Anatomy and Physiology, 11.6: https://openstax.org/books/anatomy-and-physiology/pages/11-6-appendicular-muscles-of-the-pelvic-girdle-and-lower-limbs
- Sonography of the quadriceps muscle: examination technique, normal anatomy, and traumatic lesions (2010): https://pmc.ncbi.nlm.nih.gov/articles/PMC3553199/
- University of Washington, Introduction to Muscle Anatomy: https://courses.washington.edu/pbio375/muscle/muscle-anatomy.html
- Blender 5.2 relative shape keys: https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html

## Additional contact lineage

Six saved checkpoints from authoring-run02 through leg-detail-run02 each have 222 foot overlap pairs at frame 1. This demonstrates that the count was present at the earliest inspected checkpoint, not introduced by the latest leg relief. It does not identify the original causal operation or prove exact pair identity between differently posed checkpoints. See CONTACT_LINEAGE.json.

## Final integration result

Final build exits 0; full Vitest suite: 213 files, 2,198 passed, 3 skipped, 0 failed, exit 0. Strict review TypeScript and real browser tests pass. Production bundle contains no new review markers. Existing >500 kB chunk-size warning remains. No tested code changed after this final run.
