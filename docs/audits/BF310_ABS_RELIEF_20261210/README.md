# BF-310: rounded abdominal relief and transverse separation

Date: 2026-12-10. Base: 449a6490676ad7cc4af1dccecb4234da0a9a8c07.
Status: sampled local geometry and browser checks PASS; artistic acceptance pending.

## Objective and approach

Owner requested clearly readable abdominal relief without sharp protrusions.
Preserve all previous volume fields, oblique contours, arms, chest, back and
rest mesh. Modify only ABS_RELIEF on the body surfaces and shirt; shorts
remain byte-exact. The rectus abdominal segments are modeled as a bounded
smooth union of rounded lobes, not a sum of narrow peaks. The second run adds
two smoothly tapered transverse valleys (maximum subtraction parameter
2.5 mm), retaining the same 8.5 mm positive relief peak parameter.
Landmarks and amplitudes are game-art choices in model coordinates, not
physiological dimensions or a complete muscle simulation.

Anatomical references:
https://pmc.ncbi.nlm.nih.gov/articles/PMC12487957/
https://pubmed.ncbi.nlm.nih.gov/28671887/
https://pmc.ncbi.nlm.nih.gov/articles/PMC6173272/

Source core volume asset: 5195072 bytes,
SHA-256 b3c3d65e7ee84f333d68aff66817672a1356389093df4c8cd72da33adcf4d162.
Run01: 5192664 bytes,
SHA-256 d5e1d7e152d6e6b0fd2654dfe7d8d05408e8af6e146b6c30b24ddcc3a0fb7db4.
Run02: 5193028 bytes,
SHA-256 b5845934b0ae05dde171e6e185dc2168ae52210596bbc8b2261dbb0fb7fc5582.
The sampled peak rectus volume displacement remains 10.931695 mm.
Sampled peak relief vector length increases from 3.612771 to 8.5 mm.

## Verification

Each Blender run: 3 builds x 2 other-zone backgrounds x 2 oblique
settings (0/12) x 13 abs levels x 3 sampled idle poses = 468 paired states.
Both runs: 0 new visible-body/garment overlap pairs, 0 added gap at 544
matched skin seam pairs, 0 relative orientation reversals, 0 relative
collapse events. Minimum area ratios .889865634 and .873051457 respectively.
Each actual V39 browser run: 100 checks, 24 scenarios, 13 screenshots.
Zero-level and unaffected-zone fingerprint parity, changed rectus positions
and normals, no game storage, pinned local response, denied direct QA path.
Matched lighting/material/camera within each A/B. The page header wraps
differently between runs, so do not compare whole-page pixel differences
between them as an anatomical metric. Twenty-six screenshot hashes checked.
Application TypeScript and production Vite build, review page typecheck,
13 focused tests in three files passed. Full suite not repeated.

## Artistic decision

Run02 is the preferred local review candidate, not final art. Frontal
segmentation improves modestly on the lean and solid bodies and is clearer
with side lighting or neutral clay. The side silhouette still has some
waviness and frontal studio lighting remains insufficiently expressive.
Full build retains a full abdomen; no fat-loss or build change. No clinical
anatomical validation, full motion or self-intersection/containment guarantee.
Do not declare owner acceptance or activate in main. Next investigate
localized shading/normal detail and closer framing, rather than blindly
increasing displacement. The actual level-dependent skin material may mask
some contour detail, which is a hypothesis requiring separate tests.

## Reproduce

Use the pinned V39 assets and Blender helpers from posterior-shape audit
commit 376b574248437a7ac66da836531cf7c68fdd691f. Exact helper hashes are in
the geometry receipts. From this checkout:

    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-abs-relief-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS CORE_FIELDS NEW_RUN01_DIR
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-abs-relief-v2-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS CORE_FIELDS .bodyforge-qa/bf310-abs-relief-run02
    npm.cmd run build
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts src/lib/regionalGrowthLighting.test.ts src/lib/regionalStudioLaunch.test.ts
    node qa/regional-abs-relief-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5268 --strictPort

Open http://127.0.0.1:5268/qa/regional-abs-relief-review.html.
Only the preferred Run02 is pinned by this branch. Run01 raw evidence is
retained locally, and the same prior volume resource is A for both runs.
Binary fields and screenshots remain uncommitted. No change to paid growth,
game save data, economy, default avatar or released assets.
