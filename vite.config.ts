import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { localGemmaRuntime } from './scripts/local-ai-vite-plugin';

export default defineConfig(({ mode }) => {
  return {
    base: '/',
    server: {
      port: 3000,
      host: '0.0.0.0',
      headers: {
        'Cross-Origin-Opener-Policy': 'unsafe-none',
        'Cross-Origin-Embedder-Policy': 'unsafe-none'
      }
    },
    plugins: [
      react(),
      localGemmaRuntime()
    ],
    worker: {
      format: 'es',
      plugins: () => [localGemmaRuntime()],
    },
    resolve: {
      alias: [
        { find: '@', replacement: path.resolve(__dirname, './src') },
        ...(mode === 'extension' ? [
          {
            find: /^firebase\/app$/,
            replacement: path.resolve(__dirname, './src/shims/firebase-app-extension.ts')
          },
          {
            find: /^firebase\/auth(?:\/web-extension)?$/,
            replacement: path.resolve(__dirname, './src/shims/firebase-auth-extension.ts')
          }
        ] : [])
      ]
    },
    build: {
      outDir: mode === 'extension' ? 'dist_extension' : 'dist',
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          popup: path.resolve(__dirname, 'popup.html'),
          background: path.resolve(__dirname, 'src/background.ts'),
        },
        output: {
          entryFileNames: 'assets/[name].js',
          chunkFileNames: 'assets/[name].[hash].js',
          assetFileNames: 'assets/[name].[ext]',
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              if (id.includes('@mlc-ai/web-llm') || id.includes('/loglevel/')) {
                return 'vendor-local-gemma';
              }
              if (id.includes('firebase')) {
                return 'vendor-firebase';
              }
              if (id.includes('@supabase')) {
                return 'vendor-supabase';
              }
              return 'vendor';
            }
          }
        },
      },
    },
  };
});
