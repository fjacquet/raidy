import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Base path for GitHub Pages deployment (https://fjacquet.github.io/raidy/)
  base: '/raidy/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
      '@engines': resolve(import.meta.dirname, './src/engines'),
      '@components': resolve(import.meta.dirname, './src/components'),
      '@store': resolve(import.meta.dirname, './src/store'),
      '@types': resolve(import.meta.dirname, './src/types'),
      '@utils': resolve(import.meta.dirname, './src/utils'),
      '@data': resolve(import.meta.dirname, './src/data'),
      '@hooks': resolve(import.meta.dirname, './src/hooks'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'esnext',
    sourcemap: true,
    rollupOptions: {
      output: {
        // Function form: Vite 8 / Rollup tightened the OutputOptions union so the
        // static-object form of manualChunks no longer type-checks under `tsc -b`
        // (TS picks the ManualChunksFunction overload and rejects the object
        // literal). Path-based routing also avoids a brittle exact-name list.
        manualChunks(id) {
          // React core
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
            return 'vendor-react'
          }
          // State management
          if (id.includes('node_modules/zustand')) return 'vendor-state'
          return undefined
        },
      },
    },
  },
})
