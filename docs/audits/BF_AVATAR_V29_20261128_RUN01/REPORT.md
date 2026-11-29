# V29 local eye optics checkpoint

Status: PARTIAL - VERIFIED LOCAL TECHNICAL PASS, NOT AAA OR RELEASE ACCEPTANCE.
Initial HEAD: 11d51edf407bed2ad7e1fd0a04332654fe46afcb. Concurrent work advanced HEAD to 4076980764e7ff25d9b04e45512c69246f20c280; no reset, commit, push or deployment by this agent.
Preview: http://127.0.0.1:5231/?avatarFoundation=29&avatarFoundationRelief=1

Method: bounded virtual refraction to a planar iris using existing ocular geometry and gaze rotation. Scientific basis: ETH Zurich High-Quality Capture of Eyes; image-based modeling of iris refraction; Unreal Engine Digital Humans eye shading. Effective optical approximation, not physical ray transport or an anatomical cornea mesh. Tested analytic, refractive and stronger corneal-normal variants; retained only refraction. Previous reflectance and root-pigment studies remain diagnostic. No external asset imports.

New implementation: regionalFoundationOptics.ts and five tests; three opt-in routing files changed with exact preimages. Existing measured aperture and all geometry/growth channels retained. Direct installed V28/V29 parity: 18 states, 18 meshes, 99 attribute arrays, 3478575 elements and 533157 index entries per state; exact bone matrices and topology. Six matched render pairs, no changed pixels above threshold outside ocular region; maximum ROI error against selected diagnostic 0.00665251. Tiny renderer/PNG differences exist, so not a claim of whole-image bit equality. Same draw calls and triangle counts; no mobile frame-time claim.

Lash diagnosis: 285 roots, 189 upper and 96 lower, mean nearest vertex distance 0.667924 mm. Bright lid rim remains with lashes hidden. Root pigment variants not integrated; investigate lid surface contour and lighting rather than repeat a color-only intervention. Eye improvement is modest; eyelid, nose, hair and overall face still visibly stylized.

Validation: 1388 unit tests passed, one existing skipped, 144 files, exit 0. Five new optics tests include 158375 sampled ray positions/directions. TypeScript check exited 0 with empty stdout. Browser 1341/1341, 540/540 purchases, 15 zones across three builds. Motion 134/134, six exact reset captures and full blink. Local serial production build succeeded with pre-existing chunk-size warning; 25 access policy checks, 80 production files, no experimental markers. Previous receipt entries 968 verified with exact version-specific preimages.

Verifier correction: initial boundary check incorrectly rejected three intentionally empty V28 stderr files; retained original result and narrowly corrected the check. All three are byte/hash identical to prior receipt. No previous checkpoint changed. Routing rollback dry-run succeeded twice; no rollback executed. ADB enumeration returned zero connected, offline or unauthorized devices.

Limits: original complete requirement documents were not located again in this turn, so no complete spec acceptance claim. Actual Android, sustained device performance, full exercise motion and photo-reference visual acceptance remain open. No owner-save modification; browser tests use disposable profiles. Local review only, no production promotion.

Evidence: 149 new PNG captures, scoped scripts, logs, JSON reports, pinned inputs, source preimages and prior receipt hashes. Production manifest verified separately.
