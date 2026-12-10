import { defineConfig } from '@ownclouders/extension-sdk'

export default defineConfig({
  name: 'web-app-dicom-viewer',
  server: {
    port: 9743
  },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: 'js/web-app-dicom-viewer.js'
      }
    }
  },
  // resolve emitted worker and wasm URLs relative to the app bundle, which is served from the app's own folder
  base: './',
  // cornerstone's DICOM image loader decodes in module web workers
  worker: {
    format: 'es'
  },
  test: {
    exclude: ['**/e2e/**']
  }
})
