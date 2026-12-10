# BF-310: local arm anatomy and elbow relief correction

2026-12-10; base 313a2e6bc2fd6c398904a76813130ada366e3c76.
Status: sampled local geometry and browser gates pass; owner artistic approval pending.

## Problem and decision

Owner reported that the arms look unnatural at full growth. The prior early
growth curve cannot explain the level-12 shape because both endpoints were
identical. On the existing combined V39 resource, compare original arm fields,
50% arm relief, and zero arm relief, keeping volume weights and other zones
fixed. The actual browser renders, including neutral clay material, show that
arm relief contributes to an excessively sharp distal biceps/elbow indentation.
This experiment does not isolate the relative contributions of relief positions
and relief normals; it is not medical or anatomical validation.

References:
- https://www.ncbi.nlm.nih.gov/books/NBK519538/ (biceps)
- https://www.ncbi.nlm.nih.gov/books/NBK536996/ (triceps)
- https://openstax.org/books/anatomy-and-physiology/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs
- https://docs.blender.org/manual/en/4.5/modeling/modifiers/deform/corrective_smooth.html

## Candidate iterations

Source combined fields:
b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d.

Run01 attenuates existing arm relief near the elbow using model-rest skeletal
landmarks and a smooth distance mask, preserving original volume fields and
matched seam vertices. Candidate SHA-256:
c52a6c67cf280832e3fcc9f539c0b7f8ba13c68bf76ba2f889d9bb468c463989.
Rejected: 1620 new visible body/garment overlap pairs summed across the
288 sampled states. The count is not the number of unique intersections.

Run02 applies the same conceptual correction to BF_Foundation_Skin only.
The garment and torso surfaces remain byte-exact. The cuff guard measures
minimum baseline distance to the shirt over sampled build/background and
independent arm endpoint states, freezes vertices within 22 mm, and smoothly
tapers the protection over another 28 mm. Original seam guard remains.
The chosen mask parameters are artistic choices in model coordinates, not
physiological dimensions. Only existing arm RELIEF position and normal deltas
are attenuated; their volume fields and unrelated channels are unchanged.
1339 records changed (432 biceps, 279 triceps, 628 forearms). Maximum per-record
position correction: 6.503, 4.169, 6.999 mm respectively.
Candidate SHA-256:
7e09895978d6c676a8f2c56e07bd7a46151c6e9ee5cc565bb2a9d96da953ad34.
Size 4678824 bytes.

## Results

Geometry for each run: 3 builds x 2 backgrounds x 4 arm configurations x
4 levels (0,1,6,12) x 3 sampled idle poses = 288 paired states.
Run02: no new detected visible-body/garment triangle overlaps, no added
gap on 544 matched skin seam pairs, zero relative triangle orientation reversals
and collapse events; minimum relative triangle area ratio .7440854.
Run01 minimum .7110788. BVH positive/negative controls passed.

Diagnostic browser: 93 checks / 19 scenarios / 15 screenshots.
Run01 browser: 150 checks / 30 scenarios / 20 screenshots. Geometry rejected.
Run02 browser: 150 checks / 30 scenarios / 20 screenshots, no game storage,
exact zero-level and unaffected-zone fingerprints, changed arm positions and
normals, unchanged shorts positions, pinned local asset response and blocked
direct QA path. All 55 screenshot hashes checked. Front/back/shirt max-level
renders inspected. Distal arm transition is softer; improvement remains
moderate, and the original upper-arm silhouette and hand pose still need work.

5 focused tests in regionalGrowthReview.test.ts, separate QA page type checks,
application TypeScript and Vite production build passed. No new candidate
marker in production JS; entry remains 388344 bytes, SHA-256
f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3.
This is not a full application test-suite result or proof that every dist file
is identical. Build warns about existing large JS chunks.

## Reproduce

Use the pinned original model/fields and combined local resource from the
earlier V39 anatomy browser review. Blender helper scripts must come from the
posterior shape audit at commit 376b574248437a7ac66da836531cf7c68fdd691f.
Exact dependency hashes are recorded in the manifest. Run from this checkout:
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-elbow-relief-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS COMBINED_FIELDS NEW_RUN01_DIR
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-elbow-relief-v2-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS COMBINED_FIELDS .bodyforge-qa/bf310-elbow-relief-run02
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts
    npm.cmd run build
    node qa/regional-arm-shape-review-e2e.mjs
    node qa/regional-elbow-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5265 --strictPort

Open /qa/regional-elbow-review.html; diagnostic comparison is linked from it.
The fixed local route is only accessible through the existing pinned Vite
allowlist. No binary fields, models or screenshots are committed.

Limits: no complete flexion/extension or forearm rotation audit, arbitrary
intermediate-state guarantee, self-intersection/containment proof, hidden
skin, commercial rights, physical-device performance, or owner artistic
acceptance. No game save, paid level, economy, default asset or production
activation changed. Do not equate browser success with visual correctness.
Next: compare bent-arm poses and correct upper-arm silhouette if needed.
