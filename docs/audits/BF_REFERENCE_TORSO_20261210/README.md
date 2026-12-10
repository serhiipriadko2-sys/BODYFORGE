# BODYFORGE reference torso fitting - 2026-12-10

Base commit ac9aa351d72f8a2b5ed11ee166063b085c9fc1df.
Status: preferred local geometry candidate passes sampled checks; visual acceptance pending.

## Evidence and scope
The supplied 1536x1024 WEBP is still the exact owner reference
(62992 bytes, SHA-256 06c2f00aa40b6e8f7ce8758ba7f1bd678f5f5968f72014a9a1f50654d08879de).
The source scene had been resaved after the preceding checkpoint. Its current
bytes were not overwritten. The previous verified source survived as .blend1,
12285224 bytes, SHA-256 b89530fbea5337ef854c511b6a1cf044deec77e5bff9e28d4df9affd54efa3a3.
A verified immutable local copy was made in reference-fit-pinned.
Both authoring runs used that exact prior checkpoint via the .blend1 fallback.

Fit the waist width and anterior abdomen profile while preserving the previous
stance, leg geometry, head and hands. Reauthor only chest, abs and oblique
growth pairs; retain other growth deltas. Model the new fields on the complete
body mesh, not screen-space shading. Transfer matching base and growth changes
to the existing trunks. These are artist-selected shape adjustments, not a
medical model or reconstruction of unknown hidden surfaces.

Five frontal visible-skin half-widths at reference y=340,360,380,400,420 were
observed using color-based segmentation of the supplied image. They were
compared with a torso-weight-filtered mesh slice at the same normalized
height; these sparse observations do not constitute a complete silhouette
or identity metric. The side profile was visually compared.
Mean absolute half-width errors in reference pixel units:
zero/max prior 10.0717/9.6044, run01 .5298/.7821, run02 .9158/1.0987.
Run01 had a sharper waistband transition. Run02 uses broader continuous
falloff, selected for smoother appearance despite slightly higher slice errors.

## Verification
Both runs: 20 fixed-pose comparisons (all zones, combined torso and each
of three torso zones at levels 0,1,6,12). Zero new garment triangle overlaps,
relative orientation reversals or area-collapse events. Minimum area ratios
.6198375 and .6055131. This is not a full animation or self-intersection audit.
Run02 reopening: 390 independent mesh-state checks, 48 preserved growth
arrays across body/trunks (12 other zones x two fields x two meshes),
40128 protected base vertices exact, maximum unchanged growth delta
difference 7.45058e-9 m, six render decodes and repeated endpoints exact.
GLB reimport, 30 named morph targets on each of two morph meshes, shared
rig and endpoint bounds within 3.5763e-7 m of Blender.
Browser: 249 checks, 21 scenarios, 6 screenshots; 15 zones and full framing,
prior and new pinned models, owner reference, no game storage, private
route denied and owned Chrome cleanup. Review page typecheck passed.

Run02 artifacts:
BODYFORGE_REFERENCE_TORSO.blend: 10739749 bytes,
319280b29aead16464ae61c5ee8d528fe2047ffa3e10e054fac25f2a506c2191.
reference-body-torso.glb: 14867628 bytes,
670fbc2e0f900918697a9f514af8a91ad3dd93e6f96551480ca903bae1fa5c99.
The original reference and binary assets remain local.

## Reproduce
Use the original verified source file (see pinned backup). Authoring scripts
accept it at the original reference-fit-run02 path or its .blend1 fallback.
Do not overwrite a newer user scene. Run in an isolated scratch checkout
with the same QA inputs and fresh output directories.
    blender --background --factory-startup --python-exit-code 1 --python scripts/fit-reference-torso-v2-blender.py
    blender --background .bodyforge-qa/reference-canon/reference-torso-run02/BODYFORGE_REFERENCE_TORSO.blend --python-exit-code 1 --python scripts/verify-reference-torso-blender.py
    node qa/verify-reference-torso.mjs
    node qa/reference-torso-review-e2e.mjs
    npm.cmd run build
    npm.cmd test

Preview: http://127.0.0.1:5271/qa/reference-torso-review.html
The page switches between prior leg fit and preferred torso fit; both show
all six views at the same camera and light settings.

## Remaining work
The large-scale proportions are closer, but the actual model is still
visibly a neutral authoring mannequin: weak abdominal/leg detail,
unmatched face, hair, relaxed hands, skin and fabric. Short trunks and
stance still require refinement. Do not equate silhouette calibration
or technical PASS with final visual fidelity. No production import,
main merge, saved progress, economy or released asset change.
