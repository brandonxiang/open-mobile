/* eslint-disable no-undef */
import path, { dirname } from 'path';
import { defineConfig, loadEnv } from 'vite-plus';
import type { Plugin } from 'vite-plus';
import react from '@vitejs/plugin-react';
import { createHtmlPlugin } from 'vite-plugin-html';
import { fileURLToPath } from 'url';
import { createAgentMiddleware } from './server/routes';

// https://vitejs.dev/config/
const mode = process.env.NODE_ENV ?? 'development';
const isDev = mode === 'development';
const viteEnv = loadEnv('', process.cwd());
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Serves the Pi agent API from the dev and preview servers (same handler as `server/index.ts`). */
function agentServerPlugin(): Plugin {
  return {
    name: 'openmobile-agent-server',
    configureServer(server) {
      server.middlewares.use(createAgentMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createAgentMiddleware());
    },
  };
}

export default defineConfig({
  test: {
    // Vitest v4 compatibility: preserve mock call history.
    // Remove after tests no longer rely on calls from setup or earlier tests.
    // https://viteplus.dev/guide/vitest-v5#remove-unneeded-compatibility-settings
    // https://vitest.dev/guide/migration/#clearmocks-is-enabled-by-default
    clearMocks: false,
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'server/**/*.{test,spec}.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.d.ts',
        'src/**/*.env.*',
        'src/test/**',
        'src/pages/**',
        'src/layouts/**',
        'src/router/**',
      ],
    },
  },
  base: './',
  fmt: {
    singleQuote: true,
  },
  lint: {
    ignorePatterns: ['dist/', 'node_modules/'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  staged: {
    '*.{js,jsx,ts,tsx}': ['vp lint --fix', 'vp fmt'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  define: {
    'process.env.APP_ENV': JSON.stringify(viteEnv.VITE_APP_ENV),
    'process.env.__DEV__': isDev,
  },
  optimizeDeps: {
    exclude: [
      '@yume-chan/adb',
      '@yume-chan/adb-credential-web',
      '@yume-chan/adb-daemon-webusb',
      '@yume-chan/adb-scrcpy',
      '@yume-chan/fetch-scrcpy-server',
      '@yume-chan/scrcpy',
      '@yume-chan/scrcpy-decoder-webcodecs',
      '@yume-chan/stream-extra',
    ],
  },
  build: {
    target: 'es2020',
    sourcemap: mode === 'production',
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /\/react(?:-dom|-router)?/ },
            { name: 'antd', test: /\/antd\/.*/ },
            { name: 'antv', test: /[\\/]node_modules[\\/]@antv[\\/]/ },
          ],
        },
      },
    },
  },
  css: {
    preprocessorOptions: {
      scss: {
        charset: false,
      },
    },
  },
  plugins: [
    react(),
    createHtmlPlugin({
      minify: true,
    }),
    agentServerPlugin(),
  ],
});
