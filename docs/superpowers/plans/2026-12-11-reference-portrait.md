# Reference portrait refinement implementation plan

Goal: refine the neutral portrait toward OWNER_REFERENCE_20261210 without corrupting the selected identity checkpoint, independent muscle offsets, hand pose or ocular contact geometry.

Base: 1c3fe8fbd1ed82e25fd57340341f53672583c3e6. Input scene SHA-256: 76c8316248e49279ae301938acec9bf495a7f5e6bec51c52fdcc4608feaf4f0f.

## Evidence and limits
Actual reference and last selected portrait are compared in fixed front/side cameras. Current portrait has a raised brow and soft jaw/cheek transitions. The previous eyelid intervention was rejected. Fresh ray inspection measures exposed eyeballs, but these measurements are not anatomy or likeness scores. Ocular shells, lip contact band, ears, rest rig, hands and muscle progression are protected in this step.

## Sprint A: mathematical contract
- Add a tested compact facial displacement function with exact support/protection, bilateral consistency, zero-strength identity and deterministic bounded outputs.
- Observe failing movement assertions first, then implement the local field and rerun.

## Sprint B: author and evaluate
- Create a write-once candidate from the pinned input, preserving all 30 muscle offset fields and all other objects.
- Adjust brow, cheeks, chin and jaw using broad fields, not sharp local bumps. Carry brow hair with the underlying contour.
- Compare original and candidate under identical materials/cameras. Test new self/contact pairs, triangle orientation and relative area; do not lower gates to pass a candidate.
- Reject failed candidates and preserve their receipts; visual and technical statuses remain separate.

## Sprint C: delivery gate
- Reopen the chosen scene, compare arrays/UV/rest matrices, run 390 single-zone states, reimport GLB and compare actual vertices.
- Provide a dedicated loopback-only browser comparison using pinned assets. Confirm previous/current switching, all zones, texture embedding and private-path denial.
- Typecheck, application build, complete application suite; explicit scoped commit/push after source and artifact hash readback. No main merge or production activation.

Rollback: earlier scenes and public assets are immutable; use the previous review URL or revert only this sprint's QA/code commit. Artistic approval, full facial rig, animated collision safety and mobile cost remain open.
