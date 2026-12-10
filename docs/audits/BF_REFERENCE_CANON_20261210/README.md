# Owner visual canon and full-body authoring checkpoint

2026-12-10; branch base 7011ebe57cc61ff073e4c3315e4982ad1e77a2db.
TARGET ACCEPTED; RECREATION PARTIAL / NOT VISUALLY MATCHED.

## Work delivered
The owner-selected six-view 0/180 and 180/180 sheet is pinned in the
visual canon document and linked from the existing roadmap and execution
prompt. The exact uploaded WEBP and the visually matching local PNG are
separately identified: different encodings, not a byte-equality claim.
The original images and large model files stay local, not in Git.

The runtime body lacks the full feet under its shoe objects. Restore the
complete 42342-vertex/42340-quad authoring master, then transfer 15 regional
volume/relief pairs onto its fixed topology. Default BUILD_SOLID is baked
into Basis. Foot/head regional displacement is protected. Missing-surface
transfer is an approximate nearest-surface interpolation with distance fade,
not a guaranteed anatomical reconstruction. Create fitted short trunks by
clipping the body surface and interpolating morph/skin weights at boundaries.
Normalize skin weights to four influences before glTF export. A shared
19-bone rig and 15 level controls drive 30 relative shapes. Frame 1 is 0/180,
frame 7 is 90/180, frame 13 is 180/180. Reference image is packed into Blender.

Both endpoints are rendered front/side/back. A QA-only browser viewer shows
the unmodified reference above six real GLB views. All 15 zones are selectable.
The original wide bind-pose arms were clipped by the first browser camera;
the final viewer applies the same fixed 14-degree arm adjustment as Blender
and explicitly checks complete bounding-box coverage in all views.

## Verified, with scope
- Saved blend reopened; all coordinates finite. 240 driver weight checks.
- 15 independently activated body zones have nonzero actual displacement and
  return exactly to the neutral coordinates after reset.
- Zero/max/zero endpoint repeatability. Original 30 regional fields remain
  editable; minimum body is not an empty or zero-muscle body.
- Six PNGs decoded and nonblank; source image packed and hash checked.
- Two exported morph meshes have 30 named targets; actual glTF reimport
  yields two 31-key meshes (Basis plus targets).
- Final browser: 212 checks, 18 selections, five screenshots; real six-view
  rendering, no player storage, exact fixed asset pins, private path denial,
  forwarded request denial. No full-game economy or animation qualification.
- Review page TypeScript check and application build pass. Existing warning
  about large production JS chunks remains. Production entry unchanged:
  388344 bytes, SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3.
- Full suite: 213 test files pass; 2198 tests pass, 3 skipped, exit 0.
  The initial PowerShell capture failed on npm stderr notice handling; a
  separate CMD redirection rerun captured the complete successful result.
  No test assertions or thresholds were changed.

## Known limitations - do not promote to visual PASS
Current donor face, hair, skin and fabric do NOT reproduce the target.
Whole-body silhouettes and muscle appearance are not yet matched. Hands,
stance, calf/foot proportions and head likeness need reference-specific
sculpting. Current simple authoring materials are deliberately not advertised
as photoreal. This checkpoint does not implement new skin/cloth textures,
animation guarantees, physical-device performance, or commercial clearance
for the owner image. Reference visual acceptance is separate from tests.
No update to the default game model, reward logic or saved progress.
No main merge or deployment. Prior dirty worktrees remain untouched.

## Reproduction
Use pinned local reference PNG, full donor master and preceding regional
field candidate. The scripts explicitly name the existing local source
paths and record their hashes; they are not a self-contained asset bundle.
Run from this checkout:
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-reference-character-v2-blender.py
    blender --background --factory-startup .bodyforge-qa/reference-canon/authoring-run02/BODYFORGE_REFERENCE_AUTHORING.blend --python-exit-code 1 --python scripts/verify-reference-character-blender.py
    node qa/verify-reference-authoring.mjs
    npm.cmd run build
    npm.cmd test
    node qa/reference-canon-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5271 --strictPort
Open /qa/reference-canon-review.html. Earlier source/output snapshots are
preserved locally. Canon and plan docs distinguish accepted target from draft.