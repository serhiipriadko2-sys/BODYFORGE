# BF-310: local V39 arm-growth comparison

2026-12-10; base d0badb72ea6c326fc20af2a3aa28b027dda6d1eb.
Status: sampled geometry and browser checks PASS; artistic acceptance pending.

Both panels use the same previously qualified local combined chest-normal and
back-shape resource (SHA-256 b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d).
The original chest positions are retained. The candidate changes only the
local review weights for biceps, triceps and forearms. No binary asset, paid
level, economy, save schema, default avatar or released growth curve changes.

For t = level / 12, use u = t + .85*t*(1-t) for arm volume and
.35*u + .65*u*u for relief when enabled. Other zones retain the original
weights. Zero and maximum endpoints are identical; all intermediate volume
and relief weights are strictly increasing. This is a deliberately bounded
game-art experiment, not a physiological growth model.

Anatomical references:
- https://www.ncbi.nlm.nih.gov/books/NBK519538/
- https://www.ncbi.nlm.nih.gov/books/NBK482410/
- https://www.ncbi.nlm.nih.gov/books/NBK526110/
- https://docs.blender.org/manual/en/5.0/animation/shape_keys/shape_keys_panel.html

## Measured result

Independent Blender audit: 936 paired states = 3 builds x 2 non-arm
backgrounds x 4 arm configurations x 13 levels x 3 sampled idle poses.
No new visible-body/garment overlap pairs, no relative triangle orientation
reversals or collapse events, no added positional gap on 544 matched skin
seam pairs. Minimum relative triangle area ratio .94247336. The original
channel support and shorts positions were preserved in these comparisons.
This does not certify full motion, hidden skin, containment, self-intersection,
or an isolated anatomical wrist/elbow protection field.

Solid build, RMS displacement over affected body vertices, level 1:
biceps .8150 -> 1.4626 mm; triceps .8516 -> 1.5251 mm;
forearms .5956 -> 1.0690 mm.
Level 6: 5.1641 -> 7.5614, 5.3260 -> 7.7503, 3.7771 -> 5.5321 mm.
Level 12: 11.0015, 11.1880, 8.0507 mm respectively, unchanged.

Browser: 115 checks, 24 matched or explicitly zero-reference scenarios,
14 screenshots, isolated temporary browser storage, owned cleanup PASS.
The two panels share camera and lighting. Exact geometry/normal fingerprint
parity at levels 0/12 and unrelated zones in tested matched scenarios;
arm-specific changes in intermediate levels. On solid build, all arms,
front close-up with studio skin, pixel difference above 8/255 is 84/349920
(.024%) at level 1 and 3421/349920 (.978%) at level 6. These are raster
measurements, not anatomy scores. Visual inspection confirms the early
difference is still modest. The original maximum biceps form has an overly
sharp transition near the elbow. Do not select this as final art or infer
that stronger early weighting fixes the underlying anatomy. The close-up
frames part of the hand; full-body framing is available.

Four focused tests passed in regionalGrowthReview.test.ts, including all
levels/builds/zones in the added weight test. QA page typecheck and production
build passed. The application entry is identical to the comparison base:
388344 bytes, SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3.
No arms-early marker in production JS. The previous base full suite passed
2196 tests, 3 skipped; full suite not repeated for this local-only variant.

## Reproduce

Use the pinned local V39 assets already required by the anatomy review.
The independent geometry verifier imports audit helpers from the posterior
shape branch at commit 376b574248437a7ac66da836531cf7c68fdd691f.
The manifest records the exact helper SHA-256 values.
With Blender 5.2, from this checkout:

    blender --background --factory-startup --python-exit-code 1 --python scripts/verify-regional-arm-curve-blender.py -- AUDIT_SCRIPTS MODEL ORIGINAL_FIELDS COMBINED_FIELDS NEW_OUTPUT_DIR
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts
    npm.cmd run build
    node qa/regional-arms-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5264 --strictPort

Open http://127.0.0.1:5264/qa/regional-arms-review.html .
Choose isolated or combined arm zones and compare matched levels or set A
to level zero. Raw assets, screenshots and full geometry rows remain local.
No merge, production activation or owner art acceptance claimed.
Next: correct the concentrated elbow-adjacent growth while preserving the
natural muscle belly, then compare at matched levels and in bent-arm poses.
