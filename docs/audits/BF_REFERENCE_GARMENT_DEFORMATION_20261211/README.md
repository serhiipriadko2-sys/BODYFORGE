# BODYFORGE garment deformation research — 2026-12-11

**Research complete; no motion-qualified garment candidate accepted.** Source branch checkpoint d6669795c498f4d31358ce1cab3306f204581efd. The pinned foot repair scene is unchanged. No new scene, GLB, production route, game state, or deployment.

## Experiment 1: weight redistribution
The garment has 1,058 vertices. Its single Armature modifier uses linear blend skinning (preserve-volume disabled). The union of contacts over twelve thigh-adduction/growth states contains 34 triangle-pair IDs and 27 involved vertices. The direct contact vertices have pelvis and two thigh influences; the expanded support also includes spine. The first invocation deliberately stopped on an incorrect three-group-only assumption; the corrected search preserves spine and every unrelated group, redistributing only the local pelvis/thigh sum.

100 configurations were evaluated; five passed the initial grid, all using a 75% blend toward balanced thigh influence. The narrowest candidate (one graph ring) changes 47 vertex weight rows; maximum weight change 0.2107583, no coordinate changes. All five passed 109 expanded nominal states (13 whole-body levels, symmetric/asymmetric adduction 0–4.5 degrees, independent and mixed growth). However, each failed 12 of 21 exploratory states. The narrow candidate introduces 18 body/cloth triangle-pair contacts at asymmetric flexion 10/-10 degrees and 26 at flexion 30/0 degrees at level zero. Its nominal worst area ratio is 0.844982. These are geometric measurements, not continuous-motion guarantees.

## Experiment 2: hybrid correction
The added body contacts involve 32 cloth vertices in the inner seam region. Tested local geometry offsets along downward, cloth normal, body normal and combined directions with bounded graph support and different weight distributions. 78 configurations passed rest prefilters and were evaluated; none satisfied every sampled pose gate. Trials were in-memory only, restored before exit.

## Experiment 3: pose-dependent transition
A continuous cubic smoothstep blend between original and corrected weights was tested using measured thigh bone rotations. It is an exploratory pose-dependent interpolation, not a Blender driver or a glTF/Three.js runtime implementation. The coarse 228-case grid yielded three apparently passing settings out of 24. All three had zero sampled fractional activations; consequently they were not evidence of transition safety. A distinct 162-case dense grid targeted actual intermediate activations. All three failed (45, 57, 57 states respectively). At 4.5625 degrees of symmetric adduction and zero growth, a roughly 50% blend has 9 new cloth self-intersection pair IDs despite reducing the total from 20 to 9 and body/cloth pairs from 16 to 0. Do not waive the pair-identity gate because a total decreased.

## Disposition
210 tested configurations/retests, 7,113 candidate-state evaluations (early exit allowed for failed candidates). Counts include repeated qualification of the same configurations, not 210 unique models. No motion-qualified candidate saved. The full raw JSON results and two NPY arrays remain local, pinned in RESEARCH.json. Preserve the previous verified foot repair and all 30 morph fields. The next design should investigate a localized seam topology/clearance correction or independently solved pose-space shapes; simply widening or narrowing an interpolation gate has failed. Broad arbitrary-animation/physical-mobile and visual acceptance remain open.

## Reproduce
From the repository root, use Blender 5.2 LTS with --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/<script>. All five scripts pin the previous scene hash and refuse overwriting their output directories. Run weights, weight-holdout, hybrid, pose-gate, and pose-gate-dense scripts in that order. Existing local results need to be archived to a separate directory before rerunning; do not overwrite or delete the original evidence. No final garment asset is produced by these probes.

## Sources
- Blender 5.2 manual, normalized weight workflow: https://docs.blender.org/manual/en/5.2/sculpt_paint/weight_paint/introduction.html
- Blender 5.2 manual, weight paint options: https://docs.blender.org/manual/en/5.2/sculpt_paint/weight_paint/tool_settings/options.html
- Khronos glTF 2.0 specification, skinned mesh attributes: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
- Lewis, Cordner, Fong, Pose space deformation (SIGGRAPH 2000), DOI: 10.1145/344779.344862. This research motivates pose-conditioned corrections; it does not establish that our experimental gate works.

## Verification
Five Python probe scripts passed AST parsing and actual Blender execution after the initial scope assertion was corrected. Six targeted application test files, 34 tests, passed. Application build passed, with pre-existing chunk-size warning. No production source changed. Full suite and browser model tests were not repeated in this research-only checkpoint; the previous full suite is separate evidence.
