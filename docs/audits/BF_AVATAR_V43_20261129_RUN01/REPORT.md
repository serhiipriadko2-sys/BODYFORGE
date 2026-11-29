# BODYFORGE V42/V42b/V43

Status: PARTIAL_LOCAL_MATERIAL_AND_GAZE_PROTOTYPE

Local preview: http://127.0.0.1:5248/v43-review

185 browser assertions across three studies; V43 84 assertions; 54 browser screenshots. Independent gaze pixel tests: right 852 / opposite 0; left 850 / opposite 0 (threshold >2 RGB units); reset no pixels above threshold. Separate patches are optical prototypes, not finished ocular anatomy.

## Decisions
- V42b uses stable separate material instances to prevent stale shader uniforms.
- Reject artificial delight 1.2 as visual default; use 0.
- Unconstrained eye sphere fit radius 15.5 mm rejected; bounded 12.5 mm chosen as anatomical approximation.
- V43 uses separate visible eye patches with optical shader gaze, not full rotating eyeball geometry.

## Limitations
- No closed eyeballs, physical corneal optics, blinking, eyelid motion or full facial animation.
- Dark underchin and head/body shading remain; no calibrated albedo, no AAA acceptance.
- No complete combined mesh collision or watertight validation.
- 15 local UI controls tested; not a new game integration or full regression suite.
- Mobile viewport only, no physical device or FPS gate.
- Artec scan distribution clearance unresolved; FLAME not acquired.
- No commit, push, deployment, release, or owner save access. Existing dirty working tree preserved.
- V42b status label can still display V42. Vite development dependency cache reoptimized.

See RECEIPT.json for exact manifest, hashes, checks and baseline.
