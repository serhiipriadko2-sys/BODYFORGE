# BF-104 reward refusal reason, 2026-12-02

Status: IMPLEMENTED_LOCAL / VERIFIED_FOCUSED_PREVIOUS_HOOK / FINAL_TYPES_PASS / BUILD_AND_BROWSER_BLOCKED_RESOURCE. BF-104 and whole-project release remain OPEN.

Scope: explicit observed arithmetic refusal, not balance repair. Preserve V1 economics, old save format, pending journal, ownership, wallet and identity. Five production files changed and one persistent regression test added. Existing uncommitted changes retained. No actual player profile, camera, APK, commit, push or deployment touched.

## Implementation
- JournalOutcome carries an optional reward-arithmetic reason only on the existing arithmetic exception path. No new persisted field.
- Transactional settlement discards the draft, retains the prior state and propagates the reason; the controller publishes it only after independent same-revision readback of a pending-result view. New operations clear prior diagnosis; conflict/readback failures retain their own meanings.
- Legacy hook forwards the observed reason. Final hook refinement clears it on a new operation or actual storage change, not a React effect cleanup.
- Storage recovery shows a visible accessible alert explaining that a reward was refused, not a suggestion to edit the balance. Existing export/retry remain, no reset or quarantine shortcuts added. W3C status message guidance: https://www.w3.org/WAI/WCAG21/Understanding/status-messages.html . No WCAG certification claimed.

## Verification and corrections
- New regression suite: 5 failed / 4 passed on original implementation; first integrated patch: 116/116 tests across seven files passed. Includes transaction rejection, retry/reload, conflict, exact original rows, valid rewards and render semantics. These tests are evidence for the initial hook variant; they do not prove final React hook behavior or physical storage.
- Independent source snapshot v1: 613 paths; private copy of installed dependencies, two existing pinned optional art test fixtures. A helper parameter collided with PowerShell automatic args and launched an empty Node command; only the owned child was stopped. No typecheck result credited to that attempt. Corrected v1 TypeScript exit 0. Cancelled superseded private build (exit -1) after identifying hook cleanup risk. No result promoted from that build.
- Snapshot v2: same 613 source paths, only the hook revision updated; original source and failed/cancelled logs retained. Actual final tsc -b exit 0, all 613 bytes/hashes verified after typecheck. No final production build, bundle gate, compiled Chrome acceptance or full unit run: resource guard stopped before build (4439 MiB free physical / 48012 MiB virtual; required 6144/16384). Do not lower gate, terminate unrelated processes or claim PASS. Browser test candidates syntax checked; not executed. Browser harness assembly initially refused mixed-line-ending anchor and was corrected before final creation; one tool-script syntax mistake did not execute.
- GitHub PR #4 latest observed run 46905761033 failed at synthetic-screen-ownership: CDP Runtime.evaluate timeout at 1280 px after 76 checks. Separate CI work; no PR edit or bypass.
- Final acceptance remains conditional on production build, bundle, browser scenario (reward reason, retry, reload, exact export + normal storage-failure regression), full unit, final source and artifact hashes. Transactional actual-browser acceptance remains separate; mock-store tests not real IndexedDB proof.

## Evidence and identities (private QA directory)
- .bodyforge-qa/bf104-reward-reason-20261202/red.log | bytes=15080 | sha256=b251da5107ea70d7f651b207a2326dda500bbaa8ae55697d0f0984c37e08f215
- .bodyforge-qa/bf104-reward-reason-20261202/green.log | bytes=1566 | sha256=656f3e589fa9c917517b7b65bacdf6c5f38787ed1a4992a17b4c9309c5ae05b6
- .bodyforge-qa/bf104-reward-reason-20261202/patch.json | bytes=1516 | sha256=8b7697274eaa41b53009306717edeae9db7f142e81acbf2180d3d4153d054bb8
- .bodyforge-qa/bf104-reward-reason-20261202/hook-revision-2.json | bytes=277 | sha256=b5ad81d085f37aa1f0ca4e619f8659872e2b4a1a89c0bed969e1700f642365e5
- .bodyforge-qa/bf104-reward-reason-20261202/source-v1.json | bytes=81109 | sha256=3ca2e1d6815949cf1907f6ab08a1cba0e18fe54341cd8d9082e33319ad29ba17
- .bodyforge-qa/bf104-reward-reason-20261202/source.json | bytes=81109 | sha256=3be462a1274810f5c789412a80b8a6af2c6673d6a1e277e982add2f9ff9df95c
- .bodyforge-qa/bf104-reward-reason-20261202/dependency-copy.log | bytes=6 | sha256=2e08d1f6000aef541797d008c05ac36f4dbebfb36cbac5615788e6fcc5b300a7
- .bodyforge-qa/bf104-reward-reason-20261202/qa-status.txt | bytes=40 | sha256=63d9f47ca840385ccf449d600bb30729aea716277a613cd2c8a76b9987d413f8
- .bodyforge-qa/bf104-reward-reason-20261202/v1-verified-status.txt | bytes=80 | sha256=a2d1152c300bd4e19eec5192a2e45ef87280526406f7ae6d7cf9254441d5e69f
- .bodyforge-qa/bf104-reward-reason-20261202/verified-status.txt | bytes=50 | sha256=ac3a258228b1eaf19cda57d2631f020d6f26f5c234a566975fb9fb2840f159a0
- .bodyforge-qa/bf104-reward-reason-20261202/typecheck-fixed.log | bytes=0 | sha256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-reward-reason-20261202/reward-reason-app.mjs | bytes=19701 | sha256=4e90d5d7281c2da136293378fb5d4917a34853a6e2b38a816ab7c6aef7778806
- .bodyforge-qa/bf104-reward-reason-20261202/run-browser.mjs | bytes=7101 | sha256=71869ad5ac4df2a4dda23da7f8c397153edd30bebcfc530941640b287a6d92f4

## Product read-back and rollback
- src/lib/workoutJournal.ts | bytes=15148 | after=34d9f69d75549c28092cfca56685cb18063f40edf5a81f537d9231a4730e5a14 | original=dee7ce261e526fdca4caeab52ad56956ca0443c2a001ff4f76e6fa03666d2e67 | original exact backup=.bodyforge-qa/bf104-reward-reason-20261202/backups/workoutJournal.ts
- src/lib/profileTransactionOperations.ts | bytes=11668 | after=02d5b1738c6844c632196e73e45e01724eaccd667ac8b6afded9b390d7cc1718 | original=b0e1e1dced81b069f15a99f1ae2f5c141135ec8449125c979a58a6c3d5764b7c | original exact backup=.bodyforge-qa/bf104-reward-reason-20261202/backups/profileTransactionOperations.ts
- src/lib/profileTransactionController.ts | bytes=14637 | after=320a027e06571ea182191e4dc8c8e472ee4f2b78e361dec9e627d2d08a761907 | original=a839c4ac4d77db4cf198ae58b8b82e0f2b7d28eab92301e697668207a45e6e17 | original exact backup=.bodyforge-qa/bf104-reward-reason-20261202/backups/profileTransactionController.ts
- src/hooks/useProfileStorage.ts | bytes=20958 | after=842d77ebd726067760b2ff7223445163d2d3b82585449157430c0f7290f19b4a | original=5a2d3823acff024dc10ab42482f11e52be903a0557f910cbcb6f4df108b5c7e6 | original exact backup=.bodyforge-qa/bf104-reward-reason-20261202/backups/useProfileStorage.ts
- src/components/StorageRecovery.tsx | bytes=13276 | after=ca99235e6f8ade48907f9eb6093becd6e8d15036c963a7a7c49283204d138d5b | original=90337abc7fb0f126006cff50255c34add2fb4755149e4942b0feccbbb79c5f2f | original exact backup=.bodyforge-qa/bf104-reward-reason-20261202/backups/StorageRecovery.tsx
- src/lib/rewardRecoveryReason.test.ts | bytes=8867 | sha256=dc10cb1c71f68cef867f348045f1f69ccb01e93f63e029141c3d679df2683f7a

Restore only if current hash matches the recorded postimage; preserve all other changes. Final hook can also return to its initial patch via the verified hook-v1.before if explicitly required.

## Current root comparison
Current HEAD 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81
Frozen scope 613; root hash drift 0; inventory differences 0; readback memory sample physicalMiB=6332 virtualMiB=49697
