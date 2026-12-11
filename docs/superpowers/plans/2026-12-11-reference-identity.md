# Reference identity and relaxed hands implementation plan

**Goal:** Improve the adult face and relaxed hand silhouette against the owner's exact six-view reference, preserving independent muscle growth and existing local candidates.
**Architecture:** Work on pinned anatomy V2 in the existing isolated QA branch. Read-only diagnostics first, unit-test continuous bend mathematics, then author distinct Blender candidates, reopen/export, compare in a separate localhost page. No remesh or texture identity replacement.
**Tech Stack:** Blender 5.2 Python, NumPy, glTF, Three.js, Vite, existing owned Chrome QA.
**Spec:** docs/visual-canon/OWNER_REFERENCE_20261210.md

## Global constraints
15 zones, levels 0..12, 180 maximum; same identity in both endpoints. Source SHA-256 a064bc4bc354ea89dd2c294cf0190668143248d45087ef0aae5f4ed62aa7826a. Existing game, progress, production assets and previous scene files remain untouched. Local candidates are not owner accepted. Facial and hand sculpt parameters are artistic choices, not measurements inferred as certain from the reference.

## Review focus
- No changes outside selected hand/head geometry or to the other muscle deltas.
- No new mesh self-contacts, collapsed or flipped triangles, garment contacts in the sampled states.
- Constant face and hand posture at levels 0/6/12, exact reset and 15-zone independence.
- New GLB must reproduce the accepted local candidate, not merely export without errors.
- Ordinary studio views, not a favourable single lighting/camera setup, decide artistic preference.

## Sprint 1: Hand pose
Create scripts/reference_pose_math.py and scripts/test_reference_pose_math.py. Test identity at zero curl, proximal-point preservation, arc-length centreline and thickness preservation, invalid input rejection, mirrored-basis parity. Implement a smooth volume-preserving centreline bend only after failing tests. Derive separate finger regions from mesh topology and verify assignment. Create a write-once hand candidate, compare all three views and reject new collisions. This is static rest-pose correction, not a complete articulated hand rig.

## Sprint 2: Adult face
Inspect the supplied reference and existing head under identical cameras. Author bounded forehead/brow/cheek/jaw changes with explicit eyelid, mouth and ear protection; preserve all 30 muscle deltas. Compare front/profile/three-quarter, include eye and brow attachment checks. Keep natural asymmetry and avoid sculpted shadow bands. Preserve rejected candidate bytes and record why they were rejected.

## Sprint 3: Combined validation
Reopen the selected Blender scene and import GLB; verify topology, protected arrays, 390 independent mesh-state checks, source hashes and real renders. Add a separate pinned localhost review route and page, run browser QA and full npm test/build, inspect screenshots. Stage only scoped source/receipt files, scan staged bytes, commit/push with remote readback. No main merge or deployment.

## Stop conditions
Changed source hash or branch, failed geometry gate, unexplained browser mismatch or loss of remote access: stop affected writes and report observed state. No hidden retries or overwriting prior scenes. Never call technical PASS a likeness score.
