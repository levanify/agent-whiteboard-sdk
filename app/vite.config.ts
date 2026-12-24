import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import babel from '@rolldown/plugin-babel'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { type PageFiles, releaseIn, releases } from './src/worker/page-files.ts'

const worker = 'sw.js'
/** Tells the service worker which files make up this release, and the page which release it is. */
const release = (): Plugin => ({
  name: 'release',
  enforce: 'post',
  generateBundle(_, bundle) {
    const { [worker]: code, 'index.html': page } = bundle
    if (code?.type !== 'chunk' || code.imports.length > 0) throw new Error('The service worker has to be one file')
    if (page?.type !== 'asset') throw new Error('The build has no page')
    // What else there is serves to read a PDF, whose pages need the server anyway.
    const names = Object.keys(bundle)
        .filter((name) => /^assets\/.*\.(js|css|wasm)$/.test(name))
        .sort(),
      html = String(page.source)
    const made = createHash('sha256').update([code.code, html, ...names].join('\n')),
      name = releases + made.digest('hex').slice(0, 16)
    const files: PageFiles = { release: name, files: names.map((name) => `/${name}`) }
    code.code = `globalThis.pageFiles=${JSON.stringify(files)};${code.code}`
    page.source = html.replace('</head>', `${releaseIn(name)}</head>`)
  },
})

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), babel({ exclude: [/node_modules/], presets: [reactCompilerPreset()] }), release()],
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 2_000,
    rolldownOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        sw: resolve(import.meta.dirname, 'src/worker/service-worker.ts'),
      },
      output: { entryFileNames: ({ name }) => (name === 'sw' ? worker : 'assets/[name]-[hash].js') },
    },
  },
})
