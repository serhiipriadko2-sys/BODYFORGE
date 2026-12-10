# BF-310: Blender posed clearance review (2026-12-10)

Status: local measurement, not release approval. Source base: c1e83c9e0757cc84c2f897efc6d1e6db3c2cb441 (PR #85).
Blender 5.2.0 LTS; pinned V6 rest GLB and V28 sparse paid fields, as used for V39's regional body.
The Python tool reads exact pinned local inputs, reconstructs all 19 bone transforms,
replicates V7+ bounded idle poses and evaluates each visible body/garment triangle mesh
with Blender BVH. Positive/negative intersection controls pass. The independent
rest skinning reconstruction differs by at most 2.67e-7 m per coordinate.

## Reproduce

Run from the checkout using Blender 5.2:

    blender --background --factory-startup --python-exit-code 1 --python scripts/verify-regional-posed-clearance-blender.py -- MODEL.glb FIELDS.bin NEW_OUTPUT_DIR

MODEL: foundation-zones-v5.glb, 14719772 bytes, SHA-256 7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1.
FIELDS: v28-fields-graph30protected.bin, 4678824 bytes, SHA-256 dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27.
These private review resources are not included or exported. The output directory must not already exist.

## Results

3 builds x 12 scenario/profile combinations x 3 poses = 108 states.
45 matched baseline/candidate intermediate cases per garment.
61961 vertices, 78510 triangles.
Zero detected visible-body/garment triangle intersections in both profiles.
Minimum unsigned garment-vertex to body-surface distances: shirt 0.2226 mm,
shorts 3.1043 mm. These are sample minima, not guaranteed clearance.
The early profile uses t + 0.6*t*(1-t), not a new game balance or production default.
Both endpoints are identical; no paid economy, save or runtime code changed.
The editable scene has two 4-part meshes with custom posed normals; 3 clay renders
illustrate medium build, all zones at level 6. The appearance is a diagnostic
basis, not the finished V39 (no hair, shoes, final face/material work).
The early candidate is perceptible but modest; cloth edge quality and the
neck/torso shading transition still need art review.

Limits: 3 sampled idle poses, not the entire continuous pose domain; no hidden
skin under shorts, no cloth physics or full motion, no independent Three.js
posed parity test, no device performance or commercial asset clearance.
BVH overlap and unsigned nearest distance are not a watertight containment proof.
The artifacts are local-only; the machine receipt records the measured rows.
No product change, release activation, or merge is claimed.

Receipt provenance: the local Windows file uses CRLF; Git stores its LF-normalized
blob. LOCAL_ARTIFACTS.json preserves both the raw artifact and normalized Git
blob sizes and SHA-256 values. The script blob is the exact measured script.
