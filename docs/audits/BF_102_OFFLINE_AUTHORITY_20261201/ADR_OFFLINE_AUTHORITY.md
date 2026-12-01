# ADR BF-102 — offline registration and cutover authority (2026-12-01)

Status: local implementation; not deployed.

Context: a mounted legacy settings page can miss storage notifications. Registration previously used only the offline-control lock, independently of profile cutover. A late registration can make the active V3 entry unavailable. The Service Workers lifecycle does not guarantee that unregister immediately removes controllers from existing documents, nor that activation unloads old JavaScript.

Decision: retain offline-control serialization, and acquire the existing exclusive profile authority guard for the last registration step. Reobserve registration, controller, UI permit, and network after grant; hold the profile lock until the registration request settles. Do not hold it during subsequent status polling. Known V3 authority refuses a stale prepare action; explicit unregister is not restricted by this new gate. Existing V3 inventory and controller refusals remain mandatory. No automatic unregister, forced activation, cache removal, fallback, migration or owner-wallet write.

Lock order: offline control -> profile write. The cutover profile path does not acquire offline control. Worker installation uses its separate cache lock, not the profile lock. Existing browser-driven updates and arbitrary historical clients do not cooperate with this gate.

Verification: unit tests for retirement during preflight, permission/registration change under grant, disable retained; actual compiled local shell Service Worker with exact ordinary distribution bytes and synthetic profile. Exercise real controller, offline navigation and cache, unregistration and cutover refusal, stale UI registration after staging, active V3 refusal under actual worker, recovery after closing controlled pages. No external model acquisition, camera, phone or public-origin worker.

Scope: this is an availability/safety boundary, not a proof of revocation of all historical clients, or a repair of pure legacy cross-renderer localStorage freshness. Retired cache bytes may survive unregistration. Unknown inventory fails closed; no claims about cross-browser or all-origin data loss.

Sources: W3C Service Workers specification (https://www.w3.org/TR/service-workers/); MDN ServiceWorkerContainer and controllerchange; actual local browser evidence.
