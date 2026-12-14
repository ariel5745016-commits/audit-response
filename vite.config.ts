import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// BASE_PATH is set by the GitHub Pages workflow (e.g. /audit-response/); "/" for local dev.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [
    react(),
    {
      // The list of files that src/offline.ts stores on the device, so every screen works without reception.
      name: 'precache-list',
      apply: 'build',
      generateBundle(_, bundle) {
        const files = Object.keys(bundle).filter((f) => !/\.(woff|html|map)$/.test(f))
        this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) })
      },
    },
  ],
})
