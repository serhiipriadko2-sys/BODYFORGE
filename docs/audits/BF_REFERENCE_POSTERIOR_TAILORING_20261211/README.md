# BODYFORGE posterior and tailoring review — 2026-12-11

**Status: LOCAL TECHNICAL CHECKPOINT / VISUAL NOT MATCHED.** Source commit `0cf513ad68a66fedd3a5a1faa9acd40019e9d304`. The owner image is unchanged; neither candidate is approved for the production avatar. Saves, economy, camera permissions, default-avatar selection and main are out of scope.

## Sprint A — posterior anatomy

The prior reviewed back shows a broad smooth scapular surface and strong narrow lumbar/lateral peaks. Rear-depth ray samples and existing morph displacements were inspected on the actual source scene. The selected scope is five posterior **relief** keys: shoulders, traps, midback, lats and lowerback. The other 25 keys (including every volume key), Basis, trunk meshes and all their keys, skeleton, weights, body UVs, textures, and head accessories remain exact. The prior axillary growth correction is protected.

Run01 adds broad, low-amplitude posterior planes. It improved separation, but the lower lateral boundary appeared too transverse in the matched rear and rear-quarter images. Run02 redistributes the lat relief upward, attenuates lower lumbar relief, and modifies the scapular and trapezius fields. Chosen for local review. Its 696 actually modified body vertices are the union across the five keys, not a sum of per-key counts. Maximum extra per-key change: about 9.94 mm; the old lowerback relief peak decreases from 11.33 to 7.67 mm. These are geometric offsets, not muscle size or medical measurements.

Both runs pass 53 growth cases and 12 nearby pose samples, with no new nonadjacent self-overlap or garment-overlap pairs in the growth tests; no new axillary contacts, severe relative area collapses or orientation reversals in those growth cases. Pose samples check self-overlaps at 0/7/10/14 degrees and 0/6/12 growth. Run02 worst relative triangle area ratio is 0.836668. Fourteen pure field contracts pass across the two modules. The initial local test invocation lacked the Python import path; it was corrected. Independent reopened verification confirms exact untouched arrays, 390 per-mesh single-zone states, 16 decoded renders and actual bidirectional GLB vertex parity at 0/90/180 (max about 2.041e-6 m).

Browser: 414 checks, 31 growth cases; 10 unrelated zones have exact raster parity at max and the zero endpoint is exact. The six matched torso views are widened to avoid shoulder cropping. See POSTERIOR_BROWSER.json. The visual improvement is moderate: the back remains less defined than the reference.

## Sprint B — textile tailoring

The source trunks have 1,058 vertices, 982 polygons, and a repeated weave UV without a dedicated tailoring atlas. Both new material candidates leave every mesh position, shape key and skin weight unchanged. A new periodic angular/height UV is added, preserving the original weave UV. Three procedural 2048 x 1024 textures define charcoal pigment, roughness and normal detail. The waistband, hem and center/side seam lines are texture detail, not physically sewn geometry. Run02 adds shallow diagonal normal-map tension folds; no directional illumination is painted into the color map. Matched renders at the two growth endpoints show a clearer waist and hem. The folds are subtle and do not replace fabric geometry/physical simulation.

Independent reopening and export verification confirms all 30 shape keys exact, old UVs exact, packed texture hashes, and actual 0/90/180 evaluated body and garment geometry unchanged. The glTF color and normal bytes are exact; the packed roughness green channel has zero decoded difference from the source grayscale map. Actual bidirectional reimport vertex errors are at most about 2.041e-6 m on body and 3.954e-7 m on garment. All 390 per-mesh independent states pass, 18 renders decode. The export includes three material maps on UV channel 1. Browser: 494 checks, 36 growth cases; exact body position, joint/weight and 30 morph position arrays across the two GLBs, matched growth and bounds, actual changed raster at equal growth, all three diagnostic lighting modes. The first strict TypeScript check found an optional morph attribute and implicit callback types; corrected before the successful browser run.

## Local review

Posterior V2:
`http://127.0.0.1:5274/qa/reference-posterior-review.html`
Scene `.bodyforge-qa/reference-canon/reference-posterior-run02/BODYFORGE_REFERENCE_POSTERIOR.blend`, 18,794,964 bytes, SHA-256 `1520340405d39267aa052a9bf0d22103a1c1977e38003702b218217b363c05f2`.
GLB 24,402,352 bytes, SHA-256 `117e9ae87ba0fe6d5753cf855eac804e6f79eb42e1883c956fb2a7081c7a060f`.

Tailoring V2 (includes posterior V2):
`http://127.0.0.1:5274/qa/reference-tailoring-review.html`
Scene `.bodyforge-qa/reference-canon/reference-tailoring-run02/BODYFORGE_REFERENCE_TAILORING.blend`, 20,997,073 bytes, SHA-256 `ae66476a068880c0f86e30fb38805e06ea32c8577ff0298251443020ea836b21`.
GLB 27,103,048 bytes, SHA-256 `fda75ac69c7d91b135ec2c3410f3414c5d885148d5331f20b5b765f087bc1b43`.

The existing loopback server was reused; both verified pages serve the exact pinned GLBs and deny direct .blend access. Browser tests use disposable profiles and no game storage. All raw reference pixels, model binaries, texture PNGs and screenshots stay local. MANIFEST.json binds the working-tree bytes and receipts; Git may normalize line endings.

## Reproduction and limits

Run Blender 5.2 with `--background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-posterior-blender.py -- 01 1.0` and the v2 script with `-- 02 1.0`, then the corresponding verifier. The tailoring scripts similarly use the pinned posterior V2 source, writing separate run01/run02; both refuse to overwrite existing output. Run the respective `qa/reference-posterior-review-e2e.mjs` and `qa/reference-tailoring-review-e2e.mjs`, plus application build/tests. Revert this local review source commit to remove the pages/routes; earlier scenes and game assets remain unchanged.

Neither stage achieves the owner's full reference likeness. The prior 222 foot and 23 mouth/head overlap pairs remain; arbitrary pose and animation qualification is not done. Hair, face, full-leg anatomy, fabric fit and live movements need work. The extra 2.7 MB of the new review GLB is not a mobile budget pass.

## Method sources

- OpenStax Anatomy and Physiology 2e, section 11.5: https://openstax.org/books/anatomy-and-physiology-2e/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs — distinct scapular, trapezius, latissimus and deltoid planes.
- Blender 5.2 shape keys: https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html — relative morph offsets.
- Blender Python BVH: https://docs.blender.org/api/current/mathutils.bvhtree.html — overlap and ray diagnostics.
- Blender glTF export: https://docs.blender.org/manual/en/5.2/addons/scene_gltf2.html — texture and morph export. Custom authoring uses explicit fields, not a claim that an interactive sculpt brush or cloth simulator was used.

## Additional garment contact diagnosis

The selected tailoring scene has zero body/cloth overlap pairs at 0/90/180 in the review pose, but 12 nonadjacent garment self-overlap pairs at each of these three states. The garment geometry is exactly inherited from the posterior scene; this material-only stage does not resolve these contacts. See CLOTH_CONTACTS.json.

## Final integration result

Final build exits 0; full Vitest suite: 213 files, 2,198 passed, 3 skipped, 0 failed, exit 0. Both strict review TypeScript checks and real browser tests pass. Production bundle contains no new review markers. The existing >500 kB chunk-size warning remains. No tested code changed after this final run.
