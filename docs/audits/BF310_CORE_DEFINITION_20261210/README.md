# BF-310: independent core surface definition

Date: 2026-12-10; base aaffa5554b74e00f0e15eb357752a7824afcfb9d.
Status: local review implementation and technical gates PASS; art pending.
No production imports or geometric asset changes.

## Rationale
The owner requested more readable abs and obliques without sharp protrusions.
Use the same pinned V39 geometry on both panels, including earlier
ABS_RELIEF run02 and all prior arm/back/chest corrections. Separate macro
normal detail from the existing fine skin detail and donor pigmentation.
The previous procedural gradient experiment used screen derivatives and a
piecewise rest-to-view Jacobian. Close-up V2 showed obvious triangle-shaped
shading discontinuities. V3 instead estimates a smooth central-difference
height gradient in rest coordinates and projects it onto the rest tangent
plane. Smoothly interpolated skinned view-space axes transport the gradient,
which is projected onto the current tangent plane and bounded to .62.
This is an approximate near-rigid torso mapping, not a fully general
deformation differential or measured human anatomy. Keep existing micro
skin response and angular diffusion but use the perturbed macro normal as
its reference instead of diluting that macro detail with the original normal.
Use independent abs/oblique level weights for both detail and optional scan
attenuation. Full build has a lower detail multiplier (.42); all build
multipliers and height parameters are artist-selected.

References:
https://jcgt.org/published/0009/03/04/
https://threejs.org/docs/pages/MeshStandardMaterial.html
https://openstax.org/books/anatomy-and-physiology-2e/pages/11-4-axial-muscles-of-the-abdominal-wall-and-thorax

## Verification
V2 and V3 each: 159 browser checks, 31 matched scenarios, 19 screenshots.
Identical mesh fingerprints including CPU position and normal arrays.
Exact raster parity in inactive, off, and clay controls. Occluded/rear
cases are recorded, not claimed as pixel parity. No game storage, pinned
local asset response and denied direct QA path. Owned browser cleanup
passed. Retain the same 8/255 reporting threshold, separating perceptual
evidence from technical failures. V3 full build at level 1 remains below
that threshold; this is not a visibility PASS. All 38 image hashes verified.
V3 focused whole-canvas changed-pixel fractions for solid build, core
close-up/front/12/studio: detail 20.390%, scan-only .403%, detail+scan
20.402%. Fixed rectangular crop (.10..90 width, .10..69 height), not a
semantic anatomical mask: 41.180%, .853%, 41.497% respectively. At whole-body
framing the change covers approximately 1.14% of all pixels. Oblique-only
35-degree close-up: 13.140% of canvas, 27.513% of crop. These are raster
measurements, not anatomy scores.
Uniform contract verifier: 2384 assertions over all combinations of
13x13 independent levels, 3 builds and 4 modes, including zero-channel
and shader anchor checks. Mocked uniforms complement actual browser
rendering, not a proof of disjoint spatial masks.
Review page typecheck, application build and 13 focused tests passed.
Full suite not repeated. Build output scanned for experimental markers.
Candidate field asset unchanged: 5193028 bytes, SHA-256
b5845934b0ae05dde171e6e185dc2168ae52210596bbc8b2261dbb0fb7fc5582.

## Decision
V3 is preferred for local comparison. Clearer abs at normal studio lighting,
smoother macro shading than V2, no additional displacement. Scan-only mode
does little to improve muscle definition; leave scan unchanged by default.
Close-up still has strong regular grooves; side view exposes the inherited
wavy geometry; obliques are a broad side contour rather than detailed
individual anatomical structures. Owner visual acceptance, mobile GPU
performance, animation, and final geometry refinement remain open.
The extra height evaluations and interpolants are QA-only; no performance
qualification claimed. No main merge or save/economy changes.

## Reproduce
Provide the pinned local V39 assets already required by the abs-relief review.
    node qa/verify-core-definition-contract.mjs
    npm.cmd run build
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts src/lib/regionalGrowthLighting.test.ts src/lib/regionalStudioLaunch.test.ts
    node qa/regional-core-definition-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5269 --strictPort
Open http://127.0.0.1:5269/qa/regional-core-definition-review.html.
Both panels use the same geometry. Default is detail only; scan-only,
detail-scan and off remain separately selectable.
Prior experimental source snapshots and all screenshots remain local.
