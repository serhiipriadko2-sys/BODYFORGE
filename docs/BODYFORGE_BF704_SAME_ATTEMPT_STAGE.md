# BF-704 same-attempt staging

The existing verification job now captures the exact receipt, independently
reverifies it, stages only the verified distribution, and independently
reverifies the stage using both producing-step digests. No artifact upload,
deployment, branch protection change, or completed-workflow claim is made.

Schema 1 historical staging is unchanged. Schema 2 includes the checkout
revision, repository, string run ID and attempt, actual workflow job key
and workflow revision; no numeric job ID is invented. The public build-info
contains only bounded metadata, never the full verification report, test
fixtures, credentials, local paths, or raw logs.

The stage directory is fixed by the current Actions context:
.bodyforge-qa/ci-stage-<run-id>-<attempt>-unit-build-synthetic.
It is created once. Its release-manifest.json is outside site/. The
receipt hash comes from the verification step's output, and the manifest
hash comes from the staging step's output. Both must still match the
independently verified current checkout, distribution, and metadata.

This is an exact-byte same-job consistency check, not an attestation.
A green stage is not qualification of the historical rollback target,
a successful workflow conclusion, or a permission to deploy.
The four-probe local gate can read either stage schema. Hosted full
qualification still requires reviewed fixture delivery and same-attempt
orchestration with the independently rebuilt baseline.