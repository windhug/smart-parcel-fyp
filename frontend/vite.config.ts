import { defineConfig, searchForWorkspaceRoot } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const trackingModel = createRequire(import.meta.url).resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')
const trackingModelPath = 'assets/tracking-ocr-v6/eng.traineddata.gz'

// Vite config — https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const emitSourcemaps = mode === 'development'

  return {
    build: {
      sourcemap: emitSourcemaps ? 'inline' : false,
      minify: !emitSourcemaps,
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'tracking-ocr-model',
        async generateBundle() {
          this.emitFile({ type: 'asset', fileName: trackingModelPath, source: await readFile(trackingModel) })
        },
        configureServer(server) {
          server.middlewares.use('/' + trackingModelPath, async (_request, response, next) => {
            try {
              const model = await readFile(trackingModel)
              response.setHeader('Content-Type', 'application/gzip')
              response.end(model)
            } catch (error) { next(error) }
          })
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: parseInt(process.env.PORT || '8443'),
      strictPort: true,
      fs: { allow: [searchForWorkspaceRoot(__dirname), path.resolve(__dirname, '../backend/src/ocr/trackingText.ts')] },
      proxy: {
        '/api': 'http://127.0.0.1:3000',
      },
    },
    preview: {
      host: '0.0.0.0',
      port: parseInt(process.env.PORT || '8443'),
    },
  }
})
