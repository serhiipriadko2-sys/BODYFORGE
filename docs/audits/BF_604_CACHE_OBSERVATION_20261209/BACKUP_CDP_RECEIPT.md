# BF-702 / BF-604 - fence uncertain backup/help browser commands

Status: LOCAL PASS on the exact candidate; hosted CI and merge pending.
Previously published PR #66: 00b606ea877bb92a97ad10e806d949ca90c0a7d8.
Integrated main: 67535e70c443aa52b6f6fc6dc4dd2f3a84bf1b0b (includes #65 and #60). Tested pre-patch merge: 63f35422e67be754261e1893203923a69f3123eb.

## Contract
Reuse the bounded shared CDP lifecycle with the existing 5000 ms open and 12000 ms command limits. After the first command failure, preserve its typed error and send no more page commands. Do not retry input or write operations. Do not probe a failed transport for optional creation diagnostics. Preserve ordinary creation evidence, mandatory checks and verified owned-profile cleanup. Only fixed code/method tokens enter the release receipt.

## Evidence
- Hosted parent run 48357627342: backup/help stage fresh, cdp-transport, zero checks; cleanup native-recovery/native-exit. Root causes of those hosted failures remain unproven.
- RED: original cdp function in a synthetic VM sent a second Page.bringToFront after forced Runtime.evaluate timeout; expected 1 send, observed 2, exit 1. Original function remains identical in the integrated parent.
- GREEN: five new transport/integration tests; 106 focused Node tests passed.
- Full standalone QA/native discovery: 445 passed, 0 failed, 0 skipped; exit 0.
- Full Vitest --maxWorkers=2 --reporter=dot: 210/210 files, 2192 passed, 3 skipped, 0 failed; exit 0 (95.44 s).
- TypeScript/Vite production build and bundle gate: exit 0. Entry 388262 bytes, gzip 119503 bytes.
- Exact production preview HTTP 200; entry SHA-256 75b09aa636055ce73fb320c941db1f735ceffb69ed9825a53d32c97932c457e4; HTML SHA-256 b0b951564233f149735a712e5964e0a0c24561fcc41ef26f8a29ece4ce77a95d.
- Backup/help browser: 65 checks, including independent durable creation receipt and stale cache confirmation. Catalog browser: 84 checks. Both exit 0; synthetic storage unchanged, no camera acquisition, owned cleanup PASS with remaining=0.
- git diff --check: pass.

## Tested working-file identity
- qa/backup-help-cdp.mjs | 713 bytes | SHA-256 3ab3b4e8f09b835ca2e848c7dd922be1d8329dd3941461d52d6c67f277fbcf37
- qa/backup-help-cdp.test.mjs | 4973 bytes | SHA-256 fbec8e8bc94474b806b1f728259936ff1fdc143d449666ef9bd68887ca430ce8
- qa/backup-help-e2e.mjs | 34029 bytes | SHA-256 97858776022bcae778fdd522b1982587d9bdd6f59bb4c256fd35db71ad0dd706
- qa/release-gate-diagnostics.mjs | 47892 bytes | SHA-256 9c6091dce3970c3c63037a058c744cab4dff5490ee64bce0d12af9b0a97db91c
- qa/release-gates.mjs | 32629 bytes | SHA-256 e0bcfdde5f89b05abde6901fdbfbd218ebc9773be4cd9dbbccd9cdd513cc22dd

## Limits and rollback
No real player profile or physical device used. The existing Avatar3D chunk warning remains. No hosted failure root-cause, field readiness or AAA claim. The separate native-exit cleanup blocker is not modified or waived. Revert this focused QA commit if needed; retain the main integration and never clear player storage.
