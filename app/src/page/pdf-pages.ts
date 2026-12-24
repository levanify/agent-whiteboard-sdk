/// <reference types="vite/client" />
import { byteLimit, type PageShown } from '@agent-whiteboard/engine'
import { phrase } from '@agent-whiteboard/react'
import { getDocument, PDFWorker } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

const mostTogether = 7.5 * 1024 * 1024,
  largestFile = 100 * 1024 * 1024,
  longestSide = 2_000,
  patience = 20_000,
  shownWidth = 800

interface Asked {
  readonly kind: string
  readonly filename: string
}
/** What some files need and do not have in them: the fonts and letters that every reader of PDF has. All from this server. */
const resources = import.meta.glob<string>(
  [
    '/node_modules/pdfjs-dist/cmaps/*.bcmap',
    '/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
    '/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm',
  ],
  { query: '?url&no-inline', import: 'default', eager: true },
)
async function resource({ filename }: Asked): Promise<Uint8Array> {
  const address = Object.entries(resources).find(([path]) => path.endsWith(`/${filename}`))?.[1]
  if (address === undefined) throw new Error(phrase('There is no {filename}', { filename }))
  return new Uint8Array(await (await fetch(address)).arrayBuffer())
}

export interface PdfFile {
  readonly count: number
  /** Draws these pages one after another. Nothing on them runs, and nothing they point to is fetched. */
  readonly draw: (
    pages: readonly number[],
    tell: (says: string) => void,
    isWanted: () => boolean,
  ) => Promise<readonly PageShown[]>
  readonly close: () => void
}
export async function openPdf(file: File): Promise<PdfFile> {
  if (file.size > largestFile) throw new Error(phrase('Choose a PDF of at most 100 MB'))
  const thread = new Worker(worker, { type: 'module' }),
    port = PDFWorker.create({ port: thread })
  const loading = getDocument({
    data: await file.arrayBuffer(),
    worker: port,
    BinaryDataFactory: class {
      readonly fetch = resource
    },
    useWorkerFetch: false,
    useSystemFonts: false,
    enableXfa: false,
    maxImageSize: 100_000_000,
  })
  const close = () => {
    void loading.destroy()
    port.destroy()
    thread.terminate()
  }
  const inTime = <Value>(work: Promise<Value>, what: string): Promise<Value> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => {
        close()
        fail(new Error(phrase('{what} takes longer than {patience} seconds', { what, patience: patience / 1_000 })))
      }, patience)
    })
    return Promise.race([work, late]).finally(() => clearTimeout(timer))
  }
  let document: Awaited<typeof loading.promise>
  try {
    document = await inTime(loading.promise, phrase('This PDF'))
  } catch (error) {
    close()
    const name = error instanceof Error ? error.name : ''
    if (name === 'PasswordException') throw new Error(phrase('This PDF has a password. Save it without one first'))
    if (name === 'InvalidPDFException') throw new Error(phrase('This is not a PDF, or it is damaged'))
    throw error
  }
  const called = file.name.replace(/\.pdf$/i, '')
  return {
    count: document.numPages,
    close,
    draw: async (pages, tell, isWanted) => {
      const drawn: PageShown[] = []
      let left = mostTogether
      for (const [index, number] of pages.entries()) {
        if (!isWanted()) return []
        tell(phrase('Page {index} of {pages}', { index: index + 1, pages: pages.length }))
        const page = await inTime(document.getPage(number), phrase('Page {number}', { number })),
          plain = page.getViewport({ scale: 1 }),
          scale = longestSide / Math.max(plain.width, plain.height),
          viewport = page.getViewport({ scale })
        const canvas = new OffscreenCanvas(Math.max(1, viewport.width), Math.max(1, viewport.height)),
          // Its context does all that the one of a page can do here.
          canvasContext = canvas.getContext('2d') as unknown as CanvasRenderingContext2D | null
        if (canvasContext === null) throw new Error(phrase('This browser cannot draw the pages'))
        // As for print, because a browser draws nothing for the screen while its tab is hidden.
        await inTime(
          page.render({ canvas: null, canvasContext, viewport, intent: 'print' }).promise,
          phrase('Page {number}', { number }),
        )
        const { items } = await inTime(page.getTextContent(), phrase('Page {number}', { number })),
          picture = await smallEnough(canvas, Math.min(byteLimit, left / (pages.length - index)))
        left -= picture.length
        drawn.push({
          label: pages.length === 1 && document.numPages === 1 ? called : `${called}, page ${number}`,
          picture,
          width: (shownWidth * plain.width) / Math.max(1, Math.min(plain.width, plain.height)),
          words: items.map((item) => ('str' in item ? `${item.str}${item.hasEOL ? '\n' : ''}` : '')).join(' '),
        })
        page.cleanup()
      }
      return drawn
    },
  }
}
/** Letters stay sharpest as PNG. A page with photos is a JPEG, and a smaller one if that is still too much. */
async function smallEnough(page: OffscreenCanvas, most: number): Promise<Uint8Array> {
  const bytesOf = async (canvas: OffscreenCanvas, type: string, quality?: number) =>
    new Uint8Array(
      await (await canvas.convertToBlob({ type, ...(quality === undefined ? {} : { quality }) })).arrayBuffer(),
    )
  for (const [type, quality] of [['image/png'], ['image/jpeg', 0.9], ['image/jpeg', 0.75]] as const) {
    const bytes = await bytesOf(page, type, quality)
    if (bytes.length <= most) return bytes
  }
  for (let scale = 0.8; scale > 0.05; scale *= 0.8) {
    const smaller = new OffscreenCanvas(Math.max(1, page.width * scale), Math.max(1, page.height * scale))
    smaller.getContext('2d')?.drawImage(page, 0, 0, smaller.width, smaller.height)
    const bytes = await bytesOf(smaller, 'image/jpeg', 0.75)
    if (bytes.length <= most) return bytes
  }
  throw new Error(phrase('A page is too large to keep on a board'))
}
