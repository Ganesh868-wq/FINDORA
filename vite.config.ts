import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { compile } from 'tailwindcss';

function collectSourceFiles(dir: string, results: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, results);
    } else if (/\.(tsx?|html)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function scanCandidateTokens(rootDir: string): string[] {
  const files = [
    path.join(rootDir, 'index.html'),
    ...collectSourceFiles(path.join(rootDir, 'src')),
  ].filter((f) => fs.existsSync(f));

  const tokens = new Set<string>();
  const tokenRegex = /[a-zA-Z0-9_:/[\].!%-]+/g;
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(content)) !== null) {
      tokens.add(match[0]);
    }
  }
  return Array.from(tokens);
}

/**
 * Pure-JS Tailwind CSS v4 compiler plugin (avoids WASI/native oxide scanner issues on Windows App Control).
 */
function tailwindPureJsPlugin(): Plugin {
  const indexCssPath = path.resolve(__dirname, 'src/index.css');
  return {
    name: 'findora-tailwind-pure-js',
    enforce: 'pre',
    async transform(code, id) {
      const cleanId = id.split('?')[0] ?? '';
      if (path.resolve(cleanId) !== indexCssPath) {
        return null;
      }

      const compiler = await compile(code, {
        loadStylesheet: async (sheetId, base) => {
          if (sheetId === 'tailwindcss') {
            const twPath = path.resolve(__dirname, 'node_modules/tailwindcss/index.css');
            return {
              content: fs.readFileSync(twPath, 'utf8'),
              base: path.dirname(twPath),
              path: twPath,
            };
          }
          const resolved = path.resolve(base, sheetId);
          return {
            content: fs.readFileSync(resolved, 'utf8'),
            base: path.dirname(resolved),
            path: resolved,
          };
        },
      });

      const candidates = scanCandidateTokens(__dirname);
      return {
        code: compiler.build(candidates),
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [tailwindPureJsPlugin(), react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  preview: {
    host: '0.0.0.0',
    port: Number(process.env['PORT']) || 4173,
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
          firebase: [
            'firebase/app',
            'firebase/auth',
            'firebase/firestore',
            'firebase/functions',
          ],
          maps: ['leaflet', 'react-leaflet'],
        },
      },
    },
  },
});
