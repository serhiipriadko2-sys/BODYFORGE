# BF-310: distributed arm muscle-belly growth

2026-12-10; base 951951f7ceeda74ad8208e5fa14bd7d2c7ebb81c.
Status: second candidate passes sampled geometry and browser gates; artistic approval pending.

## Owner feedback and design

The earlier elbow correction did not resolve the owner's observation that a fully
developed muscle looked like a triangle under the skin. Reauthor the six arm
VOLUME/RELIEF channels rather than continuing to suppress one local indentation.
Use skeletal landmarks from the pinned GLB, a broad longitudinal bell-shaped
envelope, and smooth circumferential weighting on each arm. The analytic field
is evaluated across both split body surfaces and the shirt, then normal deltas
are calculated from the welded surface geometry. This is a game-art surface
deformation, not a medical muscle simulation or a separately modeled muscle
anatomy. The triceps three heads and biceps two heads remain artistic
reference requirements, not independently reconstructed structures.

References:
- https://openstax.org/books/anatomy-and-physiology/pages/11-1-interactions-of-skeletal-muscles-their-fascicle-arrangement-and-their-lever-systems
- https://www.ncbi.nlm.nih.gov/books/NBK519538/
- https://www.ncbi.nlm.nih.gov/books/NBK536996/
- https://docs.blender.org/manual/en/latest/modeling/modifiers/deform/smooth.html

Source: previous elbow-corrected combined fields, SHA-256
7e09895978d6c676a8f2c56e07bd7a46151c6e9ee5cc565bb2a9d96da953ad34.
Base topology, all non-arm channels, original chest and prior back correction
are retained. Sparse payload sizes/offsets change for the new arm support;
all untouched channel records must remain byte-identical.

## Iterations

Run01: broad field, peak volume parameters biceps 24 mm, triceps 25 mm,
forearms 18 mm. Browser preview shows visibly wider muscle bellies, but
forearms are excessively inflated. Geometry rejects the variant: 132 new
garment triangle pairs across all sampled comparisons and 6 relative area
collapse events (threshold ratio .25). No orientation reversals or added
matched-seam gap. 5098160 bytes, SHA-256
a0deea39454c78c070b6470a237e41e082e92c6fe08e0d0c24ae79c1d442eb76.

Run02: preserve the broader growth envelope while reducing peak volume
parameters to 18, 18.5, 10 mm respectively. Adjust forearm taper and
radial falloff. The previous triangle-like local bulge is replaced with
a visibly broader profile; final surface anatomy and proportions are
subject to owner review. 5126692 bytes, SHA-256
88952d421546f080c5c4ad1714c2edfa87f1f88645ef59b183e3bdf1c506515e.

Example of measured radial volume displacement on the right-side sampled
body vertices (P90 in bins along the upper-arm bone axis, not physical
circumference or muscle mass):
biceps 25%: 0.379 -> 9.032 mm; 35%: 3.732 -> 14.372 mm;
55%: 21.300 -> 17.868 mm; 65%: 24.822 -> 17.047 mm.
The maximum sampled radial displacement decreases while the proximal
portion grows substantially more.

## Qualification

Each geometry run: 3 builds x 2 other-zone backgrounds x 4 arm
configurations x 4 levels (0,1,6,12) x 3 sampled idle poses = 288 pairs.
Run02: 0 new garment overlap pairs (also 0 baseline pairs in these
samples), 0 relative orientation reversals, 0 relative collapse events,
minimum area ratio .534640459, 0 additional positional gap on 544 matched
seam pairs. No assertion about arbitrary animation, self-intersections,
true anatomical tissue volume or hidden geometry.

Each browser run: 150 checks, 30 scenarios, 20 screenshots. Both render
actual V39 and preserve zero-level and unrelated-zone fingerprints;
candidate asset hash checked, private QA directory denied, no game
storage, owned browser cleanup passed. Forty screenshot hashes read back.
The second front/back/shirt renders were visually inspected. Existing
hand pose and detailed muscle-head contours remain imperfect.

Focused unit tests: 13 passed across 3 actual test files
(regionalGrowthReview, regionalStudioLaunch, regionalGrowthLighting).
The requested zoneMorphRuntime.test.ts filter did not match a test file.
Separate review-page typecheck, application TypeScript and production Vite
build passed. Production JS scan found no new arm-volume candidate marker;
entry remains 388344 bytes, SHA-256
f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3.
Existing large chunk warning remains. No full-suite rerun or main merge.

## Reproduce

Use the pinned V39 local review assets and earlier elbow candidate. Independent
Blender audit helpers must come from posterior shape checkout commit
376b574248437a7ac66da836531cf7c68fdd691f, with exact hashes in the receipt.

    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-arm-volume-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS ELBOW_FIELDS NEW_RUN01_DIR
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-arm-volume-v2-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS ELBOW_FIELDS .bodyforge-qa/bf310-arm-volume-run02
    npm.cmd run build
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts src/lib/regionalStudioLaunch.test.ts src/lib/regionalGrowthLighting.test.ts
    node qa/regional-arm-volume-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5266 --strictPort

Open /qa/regional-arm-volume-review.html. Comparison uses the previous
elbow-corrected fields on A and the second distributed-volume fields on B.
The local-only resource and screenshots remain uncommitted. No change to
game profile, economy, paid levels, default avatar or released assets.
