# BF-704 fourth local qualification probe

The V3 cross-version scenario in PR #51 already runs against real pinned
production bytes. The release-v3-gate module makes it a reusable live gate
for the parallel three-probe rollback runner. It does not accept a past
transcript as a substitute for running the child process.

The enclosing runner must first independently verify its staged release,
current distribution, baseline distribution, model and SDK. Pass the same
prepare callback used before/between/after the three probes; it must return
the same proof shape (including pins) and independently reverify all bytes
on each invocation. Do not construct pins from an unverified receipt.

```js
import {runV3CutoverGate} from './release-v3-gate.mjs';
import {combineV3Qualification} from './release-v3-evidence.mjs';
const v3 = await runV3CutoverGate({baselineRoot, prepare});
const receipt = combineV3Qualification(previousVerifiedReceipt, v3.receipt);
```

The V3 gate creates and closes its own loopback preview, checks the exact
index and JavaScript entry, rechecks the pinned PR #51 probe sources and
baseline, launches one fresh owned browser, requires the existing 407-check
cutover evidence plus all six ordered V3 stages, verifies the browser and
three child servers closed, then rechecks the artifact proof. Keep stdout
and stderr separately; their hashes bind the resulting receipt. The
enclosing runner owns exclusive output creation and read-back, and must
not write a success receipt unless every live probe passes. On timeout or
failure, cleanup is not assumed; inspect the disposable QA profile before
another run. No automatic replay is authorized.

The composed schema-3 result has 537 total assertions across four probes
(130 + 407), including 60 named V3 stage assertions already counted in 407,
and seven owned browsers. The functions validate consistency, not signatures
or authenticity of external receipts. They do not authenticate CI or
authorize rollback. Cold CDN, full training-worker rollback, actual workout
recognition, power loss, physical devices and live deployment remain outside
the claim. Wiring into the separate staging runner and its receipt read-back
is required before calling the four-probe qualification mandatory.
