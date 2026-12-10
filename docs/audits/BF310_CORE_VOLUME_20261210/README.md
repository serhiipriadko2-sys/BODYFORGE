# BF-310: distributed abdomen and oblique growth

2026-12-10; base 3325d63f1156642b53500a0b948efefa8cb52c33.
Status: sampled geometry and browser checks pass; art approval pending.

## Diagnosis and design

The source arm-volume candidate retains the original abdomen channels.
Baseline V39 browser inspection at level 12 shows three pointed protrusions
in side view and isolated bulges at the lateral abdomen, visible even with
a neutral material. The full body build shows excessive surface contours.

The rectus abdominis has paired long muscle bellies separated by tendinous
intersections; the obliques are broad sheets. Reference:
https://openstax.org/books/anatomy-and-physiology-2e/pages/11-4-axial-muscles-of-the-abdominal-wall-and-thorax
Relative shape-key weights are appropriate for additive deformation:
https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html

Reauthor four ABS/OBLIQUES volume and relief fields using continuous
rest-space envelopes. The rectus uses broad paired columns with three
small secondary lobes; obliques use a tapered anterolateral sheet.
The midline is excluded from the new direct rectus displacement. This
is a protective artist mask, not a medical model or independent proof
of navel geometry. Model coordinates and peak parameters are artistic
choices. Body and shirt use the same spatial field; normals are derived
from geometric changes with welded skin surfaces. The source shorts
payloads, rest mesh, all other channels, prior arm, chest and back
corrections remain intact. No body-fat or body-build changes.

Source SHA-256:
88952d421546f080c5c4ad1714c2edfa87f1f88645ef59b183e3bdf1c506515e.
New candidate: 5195072 bytes, SHA-256:
b3c3d65e7ee84f333d68aff66817672a1356389093df4c8cd72da33adcf4d162.

Measured peak vector lengths in sampled body vertices:
ABS volume 15.979 -> 10.932 mm; relief 9.424 -> 3.613 mm.
OBLIQUES volume 18.302 -> 9.000 mm; relief 7.961 -> 2.295 mm.
The latter volume is distributed more broadly along the waist height.
These are deformation magnitudes, not physical muscle mass or circumference.

## Verification

Blender: 216 paired states = 3 builds x 2 other-zone backgrounds x 3
core configurations x 4 levels (0,1,6,12) x 3 sampled idle poses.
No new visible-body/garment overlap pairs (also none in the sampled
baseline), no added gap on 544 matched skin seam pairs, zero relative
orientation reversals or collapse events. Minimum area ratio .400336835.
No full motion, hidden skin, containment, self-intersection, or arbitrary
intermediate-state guarantee.

Baseline browser: 74 checks, 18 scenarios, 9 screenshots.
Candidate browser: 92 checks, 22 scenarios, 11 screenshots. Zero-level
and unrelated-zone fingerprint parity, changed core geometry and normals,
nonempty canvases, no game storage, pinned local response, blocked direct
QA path. Twenty screenshot hashes checked. Front, side, clay, shirt,
all three builds and whole-body screenshots inspected. Side silhouette
and lateral contours improve in the candidate. Frontal abdominal definition
is weaker, especially on the lean build. Do not select as final art yet.
The old local arm-volume page remains separate.

QA page typechecks, application TypeScript and Vite production build
passed. 13 focused tests across 3 actual files passed; full suite not
repeated. No candidate marker in production JS. Entry remains 388344
bytes, SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3.
Existing large chunk warning remains.

## Reproduce

Use the pinned V39 resources and prior arm-volume candidate. Independent
Blender audit helpers must come from posterior shape checkout commit
376b574248437a7ac66da836531cf7c68fdd691f, with exact hashes in the receipt.

    blender --background --factory-startup --python-exit-code 1 --python scripts/inspect-regional-core-growth-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS ARM_FIELDS
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-core-volume-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS ARM_FIELDS .bodyforge-qa/bf310-core-volume-run01
    npm.cmd run build
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts src/lib/regionalGrowthLighting.test.ts src/lib/regionalStudioLaunch.test.ts
    node qa/regional-core-review-e2e.mjs
    node qa/regional-core-volume-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5267 --strictPort

Open /qa/regional-core-volume-review.html. Comparison uses previous
arm-volume fields on A and new core fields on B. The baseline page shows
original growth from zero. All binary assets and screenshots stay local.
No change to save data, paid levels, economy, default avatar or released
assets. No main merge or owner visual acceptance.
Next: stronger natural segment definition without sharp spikes, then legs.
