import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Browser-only Vite shim so all existing ERP route modules (core, quotations,
 * trade, parties, finance, operations, admin), calc, and seed execute directly
 * inside the browser on top of sql.js + Firebase Firestore — enabling 100% static
 * hosting (Netlify, AI Studio, Vercel) with zero backend server required.
 */
function browserErpShims(): Plugin {
  const engineDir = path.resolve(__dirname, 'src/engine');
  const expressShim = path.join(engineDir, 'expressShim.ts');
  const browserDb = path.join(engineDir, 'browserDb.ts');
  const browserSecurity = path.join(engineDir, 'browserSecurity.ts');
  const serverDir = path.resolve(__dirname, 'server').replace(/\\/g, '/');

  return {
    name: 'browser-erp-shims',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer) return null;
      const normImporter = importer.replace(/\\/g, '/');
      if (!normImporter.startsWith(serverDir)) return null;

      if (source === 'express') {
        return expressShim;
      }
      if (source === './db.ts' || source === '../db.ts' || source === './db' || source === '../db') {
        return browserDb;
      }
      if (source === './security.ts' || source === '../security.ts' || source === './security' || source === '../security') {
        return browserSecurity;
      }
      return null;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      browserErpShims(),
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'sql.js'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
