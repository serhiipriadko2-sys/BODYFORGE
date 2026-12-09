# BF-704 same-run CI receipt

The existing unit-build-synthetic job keeps its existing release-gates
command and checks. On GitHub-hosted Windows Actions, the gate preflights
the checkout and a fresh output directory. Only after every required check,
source and distribution read-back, and server cleanup succeed, it writes:

    .bodyforge-qa/ci-receipt-<run-id>-<attempt>-unit-build-synthetic/release-ci-receipt.json

The receipt binds repository, event checkout SHA (including PR merge SHA),
workflow SHA and reference, job key, run ID and attempt, actual workflow
and lockfile byte hashes, the original successful verification report,
and the exact distribution. A replay is accepted only for the existing
three transport-replay paths and must have its successful replay result.
Run IDs stay strings; GITHUB_JOB is a job key, not a numeric API job ID.

The producing step sets receipt-sha256 via GITHUB_OUTPUT. The next
unconditional step independently reads the receipt and recomputes source
and distribution evidence using that step output and its own current
Actions context. A different attempt, missing check, or byte drift blocks
the job. The original release-gates JSON remains in the log.

This is same-job consistency, not a signature, attestation, authenticated
GitHub API response, or proof of a final workflow conclusion. The receipt
explicitly says workflowConclusion:not-observed. Local tests use synthetic
contexts; do not generate fake GitHub receipts to stage a release. No
artifact is uploaded, no branch protection is changed and no site is
deployed. Schema 2 same-attempt staging now consumes this receipt in the
same verification job; see BODYFORGE_BF704_SAME_ATTEMPT_STAGE.md. The full
four-probe gate is local until hosted fixture delivery is authorized.
