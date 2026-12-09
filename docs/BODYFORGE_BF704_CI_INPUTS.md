# BF-704 CI input boundary

The separate baseline-reproducibility job checks the fixed 6dd8a5f
rollback input, not rollback eligibility. It rebuilds from that clean
checkout and requires the independently recorded manifest digest
7f240fa6202857b492a5aa2e531c99c21c6504c1c3600b20b345c22d38a28b74.
A new manifest is not accepted merely because its hashes agree with itself.
The ordinary verification workflow and branch protection are unchanged.

Local commands (run from candidate):

    node qa/release-ci-inputs.mjs --prepare-baseline <fresh-baseline-checkout>
    node qa/release-ci-inputs.mjs --verify-baseline <built-baseline-checkout>
    node qa/release-ci-inputs.mjs --prepare-fixture <authorized-fixture-root> <new-fixture-root>
    node qa/release-ci-inputs.mjs --verify-fixture <fixture-root>

Prepare-baseline requires Node v24.18.1 and previously installed locked
dependencies; it does not install or download them. It refuses to overwrite
an existing dist or rehearsal manifest. The baseline build must produce the
same exact file inventory as the earlier local experiment.

Prepare-fixture copies only the exact pinned synthetic image and verified
model into a new directory under the same relative paths expected by the
existing browser probe. No actual player media, profiles, credentials,
logs, or whole worktrees are transferred. It is local-only; the receipt
does not authorize model redistribution, artifact upload, or deployment.

The full four-probe gate still needs an authorized immutable fixture
source accessible to a hosted runner. Schema 2 staging in the ordinary
verification job now consumes the current attempt's receipt; integrating
that stage with hosted rollback qualification is still separate. Do not copy the existing local
receipt into a new CI run or invent a GitHub run/job identity. A green
baseline job is NOT a green BF-704 rollback gate.

No workflow uses privileged pull_request_target, self-hosted runner,
secrets, write tokens, model acquisition or deployment. Required status
checks are not changed by this patch.
