import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { posix } from 'node:path';
import { localAvatarHeadReview } from './qa/local-avatar-head-review.ts';
import { localAvatarGroomReview } from './qa/local-avatar-groom-review.ts';
import { localAvatarFoundationReview } from './qa/local-avatar-foundation-review.ts';
import { offlineWorkerBuild } from './qa/offline-worker-build.mjs';
import { localMediapipeWasm } from './qa/local-mediapipe-wasm.ts';

// Vite is accessible over Wi-Fi on port 5174. Never allow the browser to read
// project-level Codex instructions, canon mirrors or local automation policy.
// Vite's built-in fs.deny protects module/file routes; early middleware also
// blocks direct URL requests and preserves 403 instead of SPA fallback.
// Frozen QA trees and audit backups are developer-only too.
function blockPrivateAgentFiles() {
  const configure = (server: { middlewares: { use: (handler: (
      req: { url?: string },
      res: { statusCode: number; setHeader: (key: string, value: string) => void; end: (body: string) => void },
      next: () => void
    ) => void) => void } }, isPreview = false) => {
      server.middlewares.use((req, res, next) => {
        let pathname: string;
        try {
          pathname = decodeURIComponent((req.url ?? '/').split('?')[0])
            .replace(/\\/g, '/').toLowerCase();
        } catch {
          res.statusCode = 400;
          res.end('Bad request');
          return;
        }
        // Check both requested and normalized path segments. Windows may
        // resolve trailing spaces or periods as aliases of the same file.
        const canonical = pathname.split('/').map(segment =>
          segment === '.' || segment === '..' ? segment : segment.replace(/[. ]+$/g, ''),
        ).join('/');
        const restricted = (value: string) =>
          /(^|\/)\.(?:iskra|agents|codex|git|vscode|bodyforge-qa)(?:\/|$)/.test(value) ||
          /(^|\/)docs\/audits(?:\/|$)/.test(value) ||
          /(^|\/)(?:agents|codex_iskra)\.md$/.test(value);
        const candidates = [pathname, canonical, posix.normalize(canonical)];
        if (candidates.some(restricted)) {
          res.statusCode = 403;
          res.setHeader('Cache-Control', 'no-store');
          res.end('Forbidden');
          return;
        }
        // Review endpoints are deliberately dev-only. Do not let preview's SPA
        // fallback disguise an unavailable binary or JSON resource as HTTP 200.
        if (isPreview && candidates.some(value => /^\/_bodyforge\/review(?:\/|$)/.test(value))) {
          res.statusCode = 404;
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.end('Review unavailable');
          return;
        }
        next();
      });
  };
  return {
    name: 'bodyforge-block-private-agent-files',
    enforce: 'pre' as const,
    configureServer: configure,
    configurePreviewServer: (server: Parameters<typeof configure>[0]) => configure(server, true),
  };
}

export default defineConfig({
  plugins: [blockPrivateAgentFiles(), localMediapipeWasm(), localAvatarHeadReview(), localAvatarGroomReview(), localAvatarFoundationReview(), react(), offlineWorkerBuild()],
  // Keep the eager React runtime separately cacheable. Rolldown 1.5 otherwise
  // folds shared modules into the app entry, exceeding its mobile size budget.
  // QA also caps the full static graph, including this runtime chunk.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{
            name: 'react-runtime',
            test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
            includeDependenciesRecursively: false,
          }],
        },
      },
    },
  },
  // Only the live SPA entry, not frozen HTML copies under .bodyforge-qa.
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime',
      'lucide-react', 'three', '@mediapipe/tasks-vision',
      'three/addons/environments/RoomEnvironment.js', 'three/addons/loaders/GLTFLoader.js',
      'three/addons/loaders/HDRLoader.js', 'three/addons/utils/BufferGeometryUtils.js',
    ],
  },
  server: {
    watch: { ignored: ['**/.bodyforge-qa/**', '**/docs/audits/**'] },
    fs: {
      // Preserve Vite's sensitive-file defaults when extending its deny list.
      deny: [
        '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc', '.yarnrc.yml', '**/.git/**',
        '**/.iskra/**', '**/.agents/**', '**/.codex/**', '**/.vscode/**',
        '**/.bodyforge-qa/**', '**/docs/audits/**',
        '**/AGENTS.md', '**/CODEX_ISKRA.md',
      ],
    },
  },
  preview: {
    // Arena's browser proxy uses port-prefixed subdomains of e2b.app.
    // Allow only that suffix; do not disable Vite's host validation globally.
    allowedHosts: ['.e2b.app'],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
