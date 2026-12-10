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
  test: {
    exclude: ['**/e2e/**']
  }
})
