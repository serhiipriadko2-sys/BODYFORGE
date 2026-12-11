import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import type { Plugin } from 'vite';

const ASSETS = new Map([
  ['/_bodyforge/review/reference-body-garment-hem-reserve.glb', { path: '.bodyforge-qa/reference-canon/reference-garment-hem-reserve-run01/reference-body-garment-hem-reserve.glb', bytes: 27132468, sha: '821a054bf5d3cfbfb0013afcdb43b6abacb6f8b61bc318d1c9edd591dfc092b6' }],
  ['/_bodyforge/review/reference-body-garment-hem-finish.glb', { path: '.bodyforge-qa/reference-canon/reference-garment-hem-finish-run01/reference-body-garment-hem-finish.glb', bytes: 27130752, sha: '300ff3866324a219356e9efea3b28b3cf05fecf88363e25a76d355598633cd7b' }],
  ['/_bodyforge/review/reference-body-garment-hem.glb', { path: '.bodyforge-qa/reference-canon/reference-garment-hem-run01/reference-body-garment-hem.glb', bytes: 27131728, sha: '8492aaab34f0ce9259e4693f35e3651e6ee282531ade97742c2bd017061d6912' }],
  ['/_bodyforge/review/reference-body-foot-repair.glb', { path: '.bodyforge-qa/reference-canon/reference-foot-repair-run01/reference-body-foot-repair.glb', bytes: 27135000, sha: 'b82f5a8a8358e46faeebb6c5c4f1a40db047a96d9f2e4cd5e2a93955e505a837' }],
  ['/_bodyforge/review/reference-body-leg-detail.glb', { path: '.bodyforge-qa/reference-canon/reference-leg-detail-run02/reference-body-leg-detail.glb', bytes: 27105240, sha: 'e9b4686812454196a959a1a1d989be0bff49763a260bd5cdf151f14527206ad8' }],
  ['/_bodyforge/review/reference-body-tailoring.glb', { path: '.bodyforge-qa/reference-canon/reference-tailoring-run02/reference-body-tailoring.glb', bytes: 27103048, sha: 'fda75ac69c7d91b135ec2c3410f3414c5d885148d5331f20b5b765f087bc1b43' }],
  ['/_bodyforge/review/reference-body-posterior.glb', { path: '.bodyforge-qa/reference-canon/reference-posterior-run02/reference-body-posterior.glb', bytes: 24402352, sha: '117e9ae87ba0fe6d5753cf855eac804e6f79eb42e1883c956fb2a7081c7a060f' }],
  ['/_bodyforge/review/reference-body-axilla.glb', { path: '.bodyforge-qa/reference-canon/reference-axilla-run01/reference-body-axilla.glb', bytes: 24395720, sha: '01295e52ddf15ce39d7db98f5dc460a634f686303f77f29d091b53f6674fdc40' }],
  ['/_bodyforge/review/reference-body-pectoral.glb', { path: '.bodyforge-qa/reference-canon/reference-pectoral-run03/reference-body-pectoral.glb', bytes: 24415804, sha: '968cb0be8b3bc734f2df256bb4ea6c6742e5b0d232a2976661ffc0855814a462' }],
  ['/_bodyforge/review/reference-body-projection.glb', { path: '.bodyforge-qa/reference-canon/reference-projection-run03/reference-body-projection.glb', bytes: 24412520, sha: 'e73bc8089d2962f1e68ecaaeea7fb2536d8f8883d1cddf8a3ac3f4dc1c421c77' }],
  ['/_bodyforge/review/reference-body-relief.glb', { path: '.bodyforge-qa/reference-canon/reference-relief-run03/reference-body-relief.glb', bytes: 24295688, sha: 'e96c7b91a850cf45beb1aaf8c3ec0b817535089e85f20c7642b3e5623acb753b' }],
  ['/_bodyforge/review/reference-body-eye-lids.glb', { path: '.bodyforge-qa/reference-canon/reference-eye-lids-run02/reference-body-eye-lids.glb', bytes: 24297868, sha: '7c5a93195e424fc2ffdae6d78de7add7b4857e999efa3b70f729f299e3b19a97' }],
  ['/_bodyforge/review/reference-body-portrait.glb', { path: '.bodyforge-qa/reference-canon/reference-portrait-lashes-run01/reference-body-portrait.glb', bytes: 24265052, sha: '110d096f64bf016bcccd4dee22c27bd59b7cf45729acdafcdcfd79fbded9fb1b' }],
  ['/_bodyforge/review/reference-body-identity.glb', { path: '.bodyforge-qa/reference-canon/reference-identity-surface-run01/reference-body-identity.glb', bytes: 24087788, sha: 'a82accda838e867608f596b9b3103bb67ef31eed625d6daf14584674ef14d61c' }],
  ['/_bodyforge/review/reference-body-anatomy.glb', { path: '.bodyforge-qa/reference-canon/reference-anatomy-run02/reference-body-anatomy.glb', bytes: 23370448, sha: '5c7a3590f0b4881beba8c79301cb442ed35c7663ddf6e377050587ab2c410609' }],
  ['/_bodyforge/review/reference-body-torso.glb', { path: '.bodyforge-qa/reference-canon/reference-torso-run02/reference-body-torso.glb', bytes: 14867628, sha: '670fbc2e0f900918697a9f514af8a91ad3dd93e6f96551480ca903bae1fa5c99' }],
  ['/_bodyforge/review/reference-body-fit.glb', { path: '.bodyforge-qa/reference-canon/reference-fit-run02/reference-body-fit.glb', bytes: 14871792, sha: 'af737e1aba7face8bf14fdf0058979c533c022c6e3b00f6d5ab8e917f538c357' }],
  ['/_bodyforge/review/owner-reference.png', { path: '.bodyforge-qa/reference-canon/owner-reference.png', bytes: 2099224, sha: '915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119' }],
  ['/_bodyforge/review/reference-body-draft.glb', { path: '.bodyforge-qa/reference-canon/authoring-run02/reference-body-draft.glb', bytes: 14554716, sha: '6b5bfb5e9bf0746b0da70e9d4b8cc6f460dd0d8533df6dfa80721350d751e568' }],
  ['/_bodyforge/review/bf310-abs-relief-candidate.bin', { path: '.bodyforge-qa/bf310-abs-relief-run02/abs-relief-candidate.bin', bytes: 5193028, sha: 'b5845934b0ae05dde171e6e185dc2168ae52210596bbc8b2261dbb0fb7fc5582' }],
  ['/_bodyforge/review/bf310-core-volume-candidate.bin', { path: '.bodyforge-qa/bf310-core-volume-run01/core-volume-candidate.bin', bytes: 5195072, sha: 'b3c3d65e7ee84f333d68aff66817672a1356389093df4c8cd72da33adcf4d162' }],
  ['/_bodyforge/review/bf310-arm-volume-candidate.bin', { path: '.bodyforge-qa/bf310-arm-volume-run02/arm-volume-candidate.bin', bytes: 5126692, sha: '88952d421546f080c5c4ad1714c2edfa87f1f88645ef59b183e3bdf1c506515e' }],
  ['/_bodyforge/review/bf310-elbow-relief-candidate.bin', { path: '.bodyforge-qa/bf310-elbow-relief-run02/elbow-relief-candidate.bin', bytes: 4678824, sha: '7e09895978d6c676a8f2c56e07bd7a46151c6e9ee5cc565bb2a9d96da953ad34' }],
  ['/_bodyforge/review/bf310-anatomy-candidate.bin', { path: '.bodyforge-qa/bf310-anatomy-browser/anatomy-candidate.bin', bytes: 4678824, sha: 'b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d' }],
  ['/_bodyforge/review/scan-pigment-v39.bin', { path: '.bodyforge-qa/agent-v39-scan-transfer-20261129-run01/scan-pigment-v39.bin', bytes: 2591823, sha: 'ff63eb8d7c576e87602d491ac7e3d7aa47500b0133ccb1c5c1d5701c723e7722' }],
  ['/_bodyforge/review/scalp-planar-v37.bin', { path: '.bodyforge-qa/agent-v37-packed-scalp-20261129-run01/scalp-planar-v37.bin', bytes: 1081661, sha: '8115688a9f86d1b35b15bc5f5cc95c5830fd30b2adf7745a1354b966420587dd' }],
  ['/_bodyforge/review/v32-nose-shape-tight22.bin', { path: '.bodyforge-qa/agent-v32-nose-20261128-run01/nose-shape-tight22.bin', bytes: 10088, sha: 'bf21644f459f4e13b98436615b52ff3606f4fc0cc93fe524f80cf5ed50eeea22' }],
  ['/_bodyforge/review/v32-nose-visibility-tight22.bin', { path: '.bodyforge-qa/agent-v32-nose-20261128-run01/nose-visibility-tight22.bin', bytes: 35168, sha: 'e66e668f54ad23c53e65ea1c89c520b47522ad43c25839fc67a961c2abe8b383' }],
  ['/_bodyforge/review/v31-nose-cavity-20.bin', { path: '.bodyforge-qa/agent-v31-nasal-20261128-run01/nose-cavity-20.bin', bytes: 35168, sha: 'cc8da4f056b79c848353a7967212ba31d741ba5b03239fb4c86ce81f9819ef1b' }],
  ['/_bodyforge/review/v30-radial-fade-25.bin', { path: '.bodyforge-qa/agent-v30-lids-20261128-run01/v30-radial-fade-25.bin', bytes: 2155484, sha: '94c4dedbf2d5917c18ad93b42005c9a2b880fc9cc02dcc406bfd49a8de7d496c' }],
  ['/_bodyforge/review/v28-fields-graph30protected.bin', { path: '.bodyforge-qa/agent-v27-pectoral-20261128-run01/v28-fields-graph30protected.bin', bytes: 4678824, sha: 'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27' }],
  ['/_bodyforge/review/v27-fields-upper30r20.bin', { path: '.bodyforge-qa/agent-v27-pectoral-20261128-run01/v27-fields-upper30r20.bin', bytes: 4621504, sha: '824a1024479f06540fb93594c9e7da75488060138ae6ee356860a5dd596a883f' }],
  ['/_bodyforge/review/v26-fields-surface8b.bin', { path: '.bodyforge-qa/agent-v25-contact-20261128-run01/v26-fields-surface8b.bin', bytes: 4498384, sha: '00d4ac77ff853c0c98f02ff46aeb73d5e200550088fce2d6e1ff7d936ee6865c' }],
  ['/_bodyforge/review/v24-fields-diffuse20.bin', { path: '.bodyforge-qa/avatar-zones-20261127/v24-fields-diffuse20.bin', bytes: 4452744, sha: '4925275f728b70ed78b10c62fcdb7aae612f5c36f6266ca7ce4bd0120c68e531' }],
  ['/_bodyforge/review/v23-lip-compress65.bin', { path: '.bodyforge-qa/avatar-zones-20261127/v23-lip-compress65.bin', bytes: 67028, sha: '85ee73cd51102fc2584354670018faf3163cbbd0a6aa9fb9316c8028d3861d12' }],
  ['/_bodyforge/review/v17-eye-aperture.bin', { path: '.bodyforge-qa/avatar-zones-20261127/v17-eye-aperture.bin', bytes: 21504, sha: 'e333f033d5737c6d7dfe1a37226e149d649e9fd77e0b45aeadd7363f714118fc' }],
  ['/_bodyforge/review/hair-buzz-v14b.bin', { path: '.bodyforge-qa/avatar-zones-20261127/hair-buzz-v14b.bin', bytes: 1488676, sha: '0930dcd9db4ec47fb92cf3425c4c977cd42989a6303f251beb7b11101b55bdac' }],
  ['/_bodyforge/review/hair-crop-v14b.bin', { path: '.bodyforge-qa/avatar-zones-20261127/hair-crop-v14b.bin', bytes: 1482844, sha: '48ea16e6036fb51a30a7a32d0fbeab35bfcae1ec4fa378ab4a9d58319e59fd87' }],
  ['/_bodyforge/review/hair-swept-v14b.bin', { path: '.bodyforge-qa/avatar-zones-20261127/hair-swept-v14b.bin', bytes: 1471828, sha: '4b3dcf0e55144505acbb379cf64e34b7234ba9975899295f51cd3e47724104ab' }],
  ['/_bodyforge/review/lashes-v13.bin', { path: '.bodyforge-qa/avatar-zones-20261127/lashes-v13.bin', bytes: 1826456, sha: '7316a020ed6a74395c9555231010fa90721dfe9856c0a39728225a6542cf64e3' }],
  ['/_bodyforge/review/brows-v12.bin', { path: '.bodyforge-qa/avatar-zones-20261127/brows-v12.bin', bytes: 674216, sha: '47fa746dc1f45e0e5f9914327c41d489b8a1c5772ab3dca5e31949a5c61dd5cb' }],
  ['/_bodyforge/review/blink-fields-v10.bin', { path: '.bodyforge-qa/avatar-zones-20261127/blink-fields-v10.bin', bytes: 1161064, sha: 'bc555c9b64821269ffc9deffab56cafe00737a9b601a02e6db6fcce63182324a' }],
  ['/_bodyforge/review/foundation-zones-v6.glb', { path: '.bodyforge-qa/avatar-zones-20261127/v5d/foundation-zones-v5.glb', bytes: 14719772, sha: '7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1' }],
  ['/_bodyforge/review/zone-fields-v6.bin', { path: '.bodyforge-qa/avatar-zones-20261127/v5d/zone-fields-v5.bin', bytes: 4258496, sha: '85344dd7f012f8a284b4fae5d3b28150615b9985e7f0141163ca05f483654331' }],
  ['/_bodyforge/review/zone-fields-v5.bin', { path: '.bodyforge-qa/avatar-zones-20261127/v5a/zone-fields-v5.bin', bytes: 4602748, sha: '812e24f55a137afcda1d0cfc06b502680dff28249f66f28de1d9fd3c32b5b49d' }],
  ['/_bodyforge/review/foundation-v1.glb', { path: '.bodyforge-qa/avatar-foundation-20261127/foundation-v1/foundation-v1.glb', bytes: 6723504, sha: '1112838b29a6a467399088310d56aeb2f4f17fc134ef2b14d592e213bd74a648' }],
  ['/_bodyforge/review/foundation-v3.glb', { path: '.bodyforge-qa/avatar-foundation-20261127/foundation-v3c/foundation-v3.glb', bytes: 15400816, sha: '433c70d951eb71f13618a3671375e1e284914da1e43eb3badd6bad275aa827f0' }],
  ['/_bodyforge/review/foundation-zones-v4.glb', { path: '.bodyforge-qa/avatar-zones-20261127/v4e/foundation-zones-v4.glb', bytes: 14719768, sha: 'ac3582ac80564ad386a2e6b178ef9d1ef80baecc66f15ae8c41cd05b0bea1251' }],
  ['/_bodyforge/review/zone-fields-v4.bin', { path: '.bodyforge-qa/avatar-zones-20261127/v4e/zone-fields-v4.bin', bytes: 4083096, sha: '7ae100ed39c1bb46ba555637f500f61d312cd95c54d26d6fb9aa2047f2eed9ad' }],
]);

/** Pinned local CC0-derived review assets. No source ZIP, .blend or arbitrary
 * path exposure; not installed on preview or production servers. */
export function localAvatarFoundationReview(): Plugin {
  return {
    name: 'bodyforge-local-foundation-review',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const route = req.url?.split('?')[0] ?? '', asset = ASSETS.get(route);
        if (!asset) return next();
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const host = req.headers.host ?? '', addr = req.socket.remoteAddress ?? '';
        if (req.url !== route || req.method !== 'GET' ||
            !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr) ||
            !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host) ||
            req.headers.forwarded || req.headers['x-forwarded-for'] || req.headers['x-forwarded-host'] ||
            (req.headers.origin && req.headers.origin !== 'http://' + host) ||
            ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) {
          res.statusCode = 403; res.end('Forbidden'); return;
        }
        try {
          const base = realpathSync(server.config.root), path = resolve(base, asset.path);
          const stat = lstatSync(path), actual = realpathSync(path), rel = relative(base, actual);
          if (isAbsolute(rel) || rel.startsWith('..') || actual !== path ||
              !stat.isFile() || stat.isSymbolicLink() || stat.size !== asset.bytes) throw Error('Unavailable');
          const bytes = readFileSync(path);
          if (createHash('sha256').update(bytes).digest('hex') !== asset.sha) throw Error('Unavailable');
          res.setHeader('Content-Type', route.endsWith('.png') ? 'image/png' : route.endsWith('.bin') ? 'application/octet-stream' : 'model/gltf-binary');
          res.setHeader('Content-Length', String(bytes.length));
          res.end(bytes);
        } catch { res.statusCode = 404; res.end('Review unavailable'); }
      });
    },
  };
}
