# Reference resting gaze implementation plan

Goal: reduce the over-open expression while preserving the previous portrait, all 15 independent growth zones and existing saves. Owner reference remains the only visual target.

Scope: local Blender/GLB candidates and a separate before/after QA page. No main merge, production asset, credential, service or game-state changes. Source commit 36351db1761365fdca37e0d869e96dbaba653c09; pinned Blender source ddf13e64661de752f3e7ac52f762a28a3254f30a059c188d0c19435bd06ea8a3.

## Sprint 1 - diagnose and bound
- Read exact current source and compare eye close-up with owner reference.
- Inspect globe/iris geometry, materials and current contact counts.
- Test pure spherical eyelid field: effect, monotonic angular map, radial preservation, symmetry, protected regions, invalid input.
- Record expected red test, then green; do not lower collision acceptance to make an experiment pass.

## Sprint 2 - independent candidate
- Apply mild upper/lower eyelid angular correction, preserving muscle offsets and all non-orbital vertices.
- Fit lashes to the changed skin, or retain the prior source if safe motion cannot be qualified.
- Check skin self-overlaps, eye/iris and lash contacts at 0/6/12, triangle area, face equality across growth endpoints.
- Measure actual projected aperture, then inspect same-camera front, side and three-quarter images.
- Evaluate iris/reflection materials separately from geometry; preserve baseline for A/B.

## Sprint 3 - export and verification
- Save new immutable files; reimport real GLB and compare actual body vertices and morph controls.
- Expose only pinned review routes, same lighting and cameras for A/B.
- Run review typecheck, browser, full application suite and build.
- Read back all candidate bytes/hashes. Record failures and residual risks.
- Commit only verified source, tests and receipts; push current branch only after local/remote drift checks. Prior artifacts remain intact.

Visual acceptance remains pending until owner review. Technical success is not a likeness score. New eyelid pose is not automatically a blink rig.
