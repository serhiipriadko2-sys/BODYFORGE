# BF-102 / BF-104 / BF-702 - Mandatory source-mode persistence release regressions

Date: 2026-11-29. Status: IMPLEMENTED / TESTED_LOCAL_PINNED. General roadmap: PARTIAL.
HEAD 4076980764e7ff25d9b04e45512c69246f20c280. No runtime product changes, dependency changes, APK, commit, push, deployment, owner profile or physical camera access.

## Changes

- qa/release-gates.mjs | 19027 bytes | before 2f1b34b4074e6b6e57971255dbd8cd67cbe4f5dc4f388bdf41e7e9b49cc93527 | after fc3afe439ce743b373169b932a3fc60efff885b91121440d89ee2650a21f02e1
- qa/release-gate-diagnostics.mjs | 14154 bytes | before af04a033395fe3fa5b1617555de9b8c09501812304f18c02f38fe4952a1c3f16 | after bf727a1b85ef4ffc2f1b5be7f023a624e32801206f566eb0e9ab71449bfbf65c
- qa/release-gate-diagnostics.test.mjs | 16744 bytes | before 06a7ba201b3ac5724e95c7650ddce9e53e0d4965941b5444d26b69dea65dc5c9 | after 1e35e9a6914ab40de4da96b04ed52043932cb56db10cc292546573c1a13b5464
- .github/workflows/bodyforge-verification.yml | 961 bytes | before 95ffadaf58e7115a39d644670589f30a2f9a937047a5406e6bccb4ac2cbd2940 | after 3ef7d4ff17c603b873c76016569e549e76500cbd3ee7530047f07331681c4bae

The release runner now retains every earlier gate and adds the resilience fixture unit suite plus four mandatory source-mode E2E gates. After pinned production preview checks, the preview is rechecked and closed. A dedicated loopback Vite development server uses an independent optimizer cache and explicit development mode; the exact optimized module imports are fetched before launching browsers. Source tests are serial, use disposable profiles and fail closed on missing evidence, nonzero exit or unverified cleanup. The Vite process environment is restored. No external server or owner data is used for the persistence scenarios.

The typed parser rejects incomplete or duplicate reports, wrong streams/order, reduced assertion coverage, absent cleanup, wrong journal mode or crash count, missing semantic observations and invalid network proof. It retains only bounded typed evidence rather than arbitrary fixture values or paths. RED 15 pass / 5 fail before adding contracts; GREEN 20 pass / 0 fail after. The four previous authentic browser logs also satisfy the new parser; new execution is independently verified.

## Verification

Final command: node qa/release-gates.mjs in a disposable frozen snapshot. Process exit 0. No mobile replay. 42/42 gates PASS, including unit, types, production build, bundle, PWA, native policy source checks, privacy, tower, finish-save, settings, catalog, mobile, source preflight and cleanup, final read-back.

| Source gate | Assertions | Owned browser cleanup |
| --- | ---: | --- |
| Resilience | 73 | 1/1; zero external requests in page network proof |
| Multitab | 37 | 1/1 |
| Dedup recovery | 42 | 1/1 |
| Full journal | 189 | 1/1; three actual isolated renderer crashes |

Combined source assertions 341 (not distinct product guarantees). Optimized modules 5; dev server close completed. Dedicated diagnostics/native/fixture suite 29/29, repeated on live promoted files. Frozen source 494 files; dependency manifest 8705 files; production distribution 80 files. Entry SHA256 448619084a6c3d4ed32dcbfa2c324bc7cc24a366e3614e8c7b9e25d860d0d2a1. Source manifest SHA256 25dc1e2a972e6aebe0b3e902bb8488777258b2caf37f74e59a13279237c7eb3e. Canon 30/30 PASS.

The CI workflow job timeout was increased from 20 to 35 minutes to allow the added serial scenarios; the exact new duration on the hosted runner is unverified. Local outer run completed in 801.32 seconds; this includes snapshot, tests and promotion, not npm ci or hosted CI. The workflow file is separately hashed, not part of the production source manifest. No CI invocation, commit, deployment, branch protection, physical device, real-human pose accuracy or physical power-loss acceptance is claimed. On a child timeout the existing runner fails closed; absence of cleanup evidence is not proof of process cleanup.

## Live read-back and rollback

Current scoped worktree differs from the tested snapshot in 7 paths (concurrent work preserved):
- qa/field-study-metrics.mjs
- qa/field-study-metrics.test.mjs
- src/components/Avatar3D.tsx
- src/lib/avatarZoneFoundation.ts
- src/lib/muscleZones.ts
- src/lib/regionalFoundationHairline.test.ts
- src/lib/regionalFoundationHairline.ts

All four promoted target hashes still match. Restore only corresponding .before bytes if the current SHA256 still equals its recorded postimage; preserve concurrent edits. No full reset.

## Evidence

- .bodyforge-qa/bf702-source-gates-20261129/promotion-receipt.json | 7489 bytes | 9a4e3e2308d957a882075535346d8425155c0cfb9d6e59f77285047c5e82c9ca
- .bodyforge-qa/bf702-source-gates-20261129/intake.json | 891 bytes | 6c86173f04d9a4f20190f263d5982ef969ec83695235ff546d655e74f74fb1ab
- .bodyforge-qa/bf702-source-gates-20261129/changes.json | 1531 bytes | 074710e4de9aa3b44e3dc9fabee6fe86def202c4f439cc4dcc951af5029a01f9
- .bodyforge-qa/bf702-source-gates-20261129/prepare.mjs | 18653 bytes | a4f723e498a3bb3d050fb1b3c82c10fac967678276f395092c07bb12afd3b9a3
- .bodyforge-qa/bf702-source-gates-20261129/run.mjs | 12015 bytes | 3e336629eb6dbae7c3d56a78c134a6d8d2e84b48c33b85f28bf89b730634a64f
- .bodyforge-qa/bf702-source-gates-20261129/source-live-before.json | 76872 bytes | 311aa2809ef0ee2cf9dbe5d26d64ab15587913ee1571eec5e78f736e660b8640
- .bodyforge-qa/bf702-source-gates-20261129/source-frozen.json | 76872 bytes | e745f12a8638fa3c0934d3e4fda3e7aae042dc824441d3c3e086455db6d2950e
- .bodyforge-qa/bf702-source-gates-20261129/source-frozen-after.json | 76872 bytes | e745f12a8638fa3c0934d3e4fda3e7aae042dc824441d3c3e086455db6d2950e
- .bodyforge-qa/bf702-source-gates-20261129/dependencies.json | 1571260 bytes | 0fdc382c30cb50bb6ab93096a4ad7c9fbbccc2d007e2e898a17fac69db58604e
- .bodyforge-qa/bf702-source-gates-20261129/build-after.json | 12490 bytes | cb1f478f05e0c974b6d9665c751765cd8fda8a32ecc0a31bf4cfe945ce8f4b67
- .bodyforge-qa/bf702-source-gates-20261129/gates.json | 964 bytes | f49f9d02dc630929fe9b10841b171e41b0cbab1e8794dd85088fb9cd773cdcc2
- .bodyforge-qa/bf702-source-gates-20261129/live-unit.log | 2767 bytes | bb0865d7ee30b1b3740fd7e491be0209f4baa5430f6fb6dc5a1171c89874855a
- .bodyforge-qa/bf702-source-gates-20261129/live-drift.json | 260 bytes | 0e3302e036a2133010fce7dc7e4c06813d12e79d7e7c1dc2c212ef7a9a2ff07e
- .bodyforge-qa/bf702-source-gates-20261129/unit-gates.json | 330 bytes | 16c59447d85a00e423939827bd72bc53d6e408f520352bfe6698352eabcdacab
- .bodyforge-qa/bf702-source-gates-20261129/red.log | 7126 bytes | f3db4582660e8c5845ef5465de1f0de52c68013ff6bf03e40babbba2c55ee203
- .bodyforge-qa/bf702-source-gates-20261129/green.log | 1990 bytes | e6f07ad2b29b8c49354850b0913a944553907e507b3b119d0249afb52a28f176
- .bodyforge-qa/bf702-source-gates-20261129/prior-parser-compatibility.json | 758 bytes | 40899700e6fd6bd6e02da41767ee29bf70a697ea637e93d50170fbcfad2338f9
- .bodyforge-qa/bf702-source-gates-20261129/release-gates.mjs.before | 15096 bytes | 2f1b34b4074e6b6e57971255dbd8cd67cbe4f5dc4f388bdf41e7e9b49cc93527
- .bodyforge-qa/bf702-source-gates-20261129/release-gate-diagnostics.mjs.before | 10435 bytes | af04a033395fe3fa5b1617555de9b8c09501812304f18c02f38fe4952a1c3f16
- .bodyforge-qa/bf702-source-gates-20261129/release-gate-diagnostics.test.mjs.before | 11501 bytes | 06a7ba201b3ac5724e95c7650ddce9e53e0d4965941b5444d26b69dea65dc5c9
- .bodyforge-qa/bf702-source-gates-20261129/bodyforge-verification.yml.before | 872 bytes | 95ffadaf58e7115a39d644670589f30a2f9a937047a5406e6bccb4ac2cbd2940
- .bodyforge-qa/bf702-source-gates-20261129/diagnostic-unit.stdout.log | 2766 bytes | 69941b8164d59d31371a43778b7e3509c9a6d3fd41ec8ae9c670f4cfaa62880d
- .bodyforge-qa/bf702-source-gates-20261129/diagnostic-unit.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf702-source-gates-20261129/release.stdout.log | 28032 bytes | 387868cb1abce8c5194c1e311211b4db60f1f8119b7e5d926a5b0c60c65e3c26
- .bodyforge-qa/bf702-source-gates-20261129/release.stderr.log | 2760 bytes | eef2fc87429283da58ed4b938f0860d7bd57ec08cac5a948473248cbad38ad52

References: https://vite.dev/guide/api-javascript.html ; https://nodejs.org/api/child_process.html ; https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax .

Delta: required persistence source regressions and strict evidence. Trace: RED/GREEN, exact source/build manifests, full local release and live hashes. Confidence: high in tested local scope. Revisit: current integration, clean-commit CI, physical device field evidence.
