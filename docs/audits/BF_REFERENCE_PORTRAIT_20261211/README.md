# BODYFORGE portrait refinement - 2026-12-11

**Status: TECHNICAL PASS / VISUAL NOT MATCHED.** Local review only. The owner reference is unchanged; neither these tests nor image differences establish identity likeness. Base commit: `1c3fe8fbd1ed82e25fd57340341f53672583c3e6`.

## Sprint A - bounded portrait contour

Fresh inspection measured the actual eyeball/eyelid geometry. The existing face still has an over-open expression compared with the owner reference. This sprint does NOT claim to have corrected the eye aperture: ocular contact geometry and the mouth contact band are protected.

The pure field contract first failed the two expected movement tests, then passed all 9 tests after implementation. The full-strength sculpt is technically valid but visually rejected for excessive jaw angularity. The selected 0.55-strength variant changes 3,923 vertices (maximum 3.46486 mm); 38,419 remain exact. Brow maximum change is 2.29457 mm. All 30 muscle offset fields are preserved. Frames 1/7/13 retain the same ocular and body contact pairs, with no new garment intersections, orientation reversals or area-collapse events. Minimum area ratio .5944744. Sculpt amplitudes are artist decisions, not physiological data.

## Sprint B - static surface-fitted lashes

Added 132 fine tubular lashes, 4,620 vertices and 4,224 polygons. The first implementation incorrectly considered only the sclera for root placement; separate iris geometry protrudes forward. Adding the iris silhouette still left several curved filaments intersecting after their valid root. The final implementation checks each complete tube against both actual surfaces before acceptance, using a bounded list of 6 candidate offsets, not unbounded retries. The scene test was not relaxed. All chosen tubes are disjoint from face/globes/irises in the tested static pose; roots remain within 0.25 mm of the surface. Existing character coordinates are exact in this step. Head-follow test is reversible; this is NOT a blinking rig or animated collision certificate.

## Sprint C - independent verification and comparison

Selected contour/lash stages reopened and hashes verified. Clothing shape arrays, original UVs, topology, rest bones and all 30 muscle offsets are preserved (measured maximum offset error 0). 390 independent mesh states cover 15 zones x 13 levels x 2 morph meshes. Face remains identical between progression endpoints. Existing nonadjacent body contact counts are still 245/273/301 at 0/6/12, not zero. Bidirectional nearest-vertex GLB reimport errors are at most 2.041e-6 m. See BLENDER_READBACK.json; original creation receipts retain their original lifecycle flags.

Browser verification: 274 assertions, 21 progression cases, 2 extra same-level old/new comparisons and 12 screenshot hash checks. New `versions` mode draws three previous and three new views side-by-side under matched camera/light/level settings. Full body and detail cameras tested, private paths and forwarded requests denied, no profile/local/session-storage writes, owned browser cleanup passed. The visible improvement is modest; neither the eye expression nor full character likeness is accepted.

Strict review typecheck and application build exit 0. Full existing application suite: 213 files, 2,198 passed, 3 skipped, exit 0. Existing large-chunk build warning remains. Production JS scan found no portrait candidate URL/hash. Tests do not substitute for visual or mobile performance acceptance.

## Local artifacts and review

Open `http://127.0.0.1:5273/qa/reference-portrait-review.html`. Select head camera and before/after comparison to inspect the change directly. The previous identity page and source scene remain intact.

Blender: `.bodyforge-qa/reference-canon/reference-portrait-lashes-run01/BODYFORGE_REFERENCE_PORTRAIT.blend`, 18,614,018 bytes; SHA-256 `ddf13e64661de752f3e7ac52f762a28a3254f30a059c188d0c19435bd06ea8a3`.
GLB: `reference-body-portrait.glb`, 24,265,052 bytes; SHA-256 `110d096f64bf016bcccd4dee22c27bd59b7cf45729acdafcdcfd79fbded9fb1b`.

No binary models, source reference or screenshots are committed. MANIFEST.json stores working-tree and LF-normalized source hashes. The stronger own authoring script remains in the ignored `portrait-earlier-scripts-20261211` directory. Regeneration requires pinned predecessor files and fresh output directories; serialization can change regenerated Blender hashes and requires new qualification, not silent repinning.

## Commands

- Blender background Python: `scripts/test_reference_portrait_fields.py`, `scripts/author-reference-portrait-v2-blender.py`, `scripts/author-reference-portrait-lashes-blender.py`, `scripts/verify-reference-portrait-blender.py`.
- `node qa/reference-portrait-review-e2e.mjs`.
- `npm.cmd run build`; `npm.cmd test`.

No main merge, deployed game asset replacement, save/economy modification or facial animation change. Remaining: real likeness, natural eye expression, hair/skin realism, baseline mesh contacts, animation and mobile cost.

Technical references consulted, not evidence of local acceptance:
- https://docs.blender.org/api/current/mathutils.bvhtree.html
- https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html
- https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
