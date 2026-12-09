# BF-704 finish-save transport incident

Cloud PR #51 run 48318925141, job 148355797574, reported exit 14 at the
finish-save CDP timeout callback, with one owned browser launched and
cleaned, zero completed cases and no success report. This identifies
the observed transport failure boundary, not the underlying cause.
The required gate did not reach V3 in that run. PR #52 failed separately
during mobile fighter creation, where persisted wallet evidence was
absent; parallel mobile work owns that issue.

On the exact current app index and entry hashes, the unmodified local
finish-save scenario passed all 77 assertions in four disposable browsers.
Do not infer that the cloud incident is resolved merely from that run.

The finish-save scenario now reuses the already tested pilot-cdp
connection lifecycle instead of its independent pending-request map.
A timeout or disconnected socket is terminal; no uncertain command is
resent and no release retry is authorized. The bounded stderr diagnostic
records only the synthetic case, fixed phase, typed error, allowlisted
method and completed assertion count. The release runner preserves this
diagnostic and rejects contradictory success, malformed, duplicated or
wrong-channel evidence. No arbitrary CDP parameters, wallet values,
private paths or browser response payloads are added to release receipts.

The existing four-case evidence contract, functional assertions and
command timeout stay unchanged. Any missing response remains a failure.
Local regression and fault-injection evidence do not certify cloud
recovery. Re-run the required checks for the updated PR commit.
