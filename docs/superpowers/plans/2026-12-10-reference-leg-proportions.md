# Reference character: leg proportions and pose implementation plan

Goal: improve the six-view reference match, starting with the measurable stance and lower-body silhouette. The accepted owner image is unchanged. This is one incomplete portion of the full recreation.
Spec: docs/visual-canon/OWNER_REFERENCE_20261210.md
Scope: same isolated reference workspace; source authoring-run02 is immutable. New local fit output only; no main, saved game, production asset or upstream experiment changes.

1. Capture source pose and front-plane lower-body landmarks. Image coordinates are visual measurements, not clinical anatomy. Preserve their provenance and normalization.
2. Add a failing artifact contract. Reopen the pinned complete-body blend, fit a single symmetric thigh-adduction pose to baseline landmarks, and redistribute only four lower-body growth channels. Keep the 11 other zones and the base shape exact.
3. Transfer new lower-body shape offsets to the existing trunks using nearest triangles and barycentric weights. Preserve their base geometry and all unrelated keys. Record correspondence distances.
4. Check endpoint replay, finite geometry, all independent controls, positional topology, unchanged shape arrays, no added sampled garment overlap pairs, full GLB reimport, and honest visual status. Render both endpoints front/side/back using fixed cameras and lighting.
5. Load the new pinned asset in a separate review page; verify UI controls, source bytes, geometry activity, off-path production bundle, and no browser storage. Run build and full unit suite; publish scripts and audit only, with precise readiness boundary.

Technical gates cannot establish likeness. Face, hairstyle, skin texture, hands, torso anatomy and all-view artistic acceptance remain open. No percent of changed pixels is a quality score. Rollback is to keep using authoring-run02 and the existing QA page.