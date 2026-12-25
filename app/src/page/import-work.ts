import {
  boardFileEnd,
  type FontBook,
  isRefusal,
  nextSlide,
  type OfficeContents,
  officeContents,
  pagesOf,
  readExcalidraw,
  readOffice,
  readTable,
} from '@agent-whiteboard/engine'
import { boardPicture, type LiveBoard, phrase, reasonOf } from '@agent-whiteboard/react'
import { isBoardFile, newId, openBoardFile, putBeside, putPicture, withBoardPictures } from './files.ts'
import { mostPages } from './page-numbers.ts'
import type { PdfFile } from './pdf-pages.ts'
import { messageOf } from './resource.ts'

const isTable = (name: string): boolean => /\.(?:csv|tsv|tab|txt)$/i.test(name)
const isPicture = ({ name, type }: File): boolean =>
  type.startsWith('image/') || /\.(?:png|jpe?g|gif|bmp|svg|webp|avif)$/i.test(name)
const isOffice = (name: string): boolean =>
  /\.(?:docx|docm|dotx|xlsx|xlsm|xltx|pptx|pptm|potx|ppsx|doc|xls|ppt)$/i.test(name)
const isPdf = ({ name, type }: File): boolean => type === 'application/pdf' || /\.pdf$/i.test(name)

/** What a person chooses from a file with several pages, slides or sheets. */
export type Choice =
  | { readonly kind: 'pdf'; readonly name: string; readonly count: number }
  | (Exclude<OfficeContents, { kind: 'docx' }> & { readonly name: string })
export type Wish =
  | { readonly pages: readonly number[] }
  | { readonly slides: readonly number[] }
  | { readonly sheet: string; readonly range: string }
export type Step =
  | { readonly at: 'start'; readonly error?: string }
  | { readonly at: 'busy'; readonly says: string; readonly choice?: Choice }
  | { readonly at: 'choose'; readonly choice: Choice; readonly error?: string }
  | { readonly at: 'done'; readonly leftOut: readonly string[] }

/** All of a file is in memory while it is read. */
const mostBytes = 100 * 1024 * 1024

interface Point {
  readonly x: number
  readonly y: number
}
/** One import, from the file that a person brings to what is on the board. It lives outside of the page that shows it. */
export class ImportWork {
  readonly #board: LiveBoard
  readonly #fonts: FontBook
  readonly #at: Point | undefined
  readonly #done: () => void
  readonly #listeners = new Set<() => void>()
  #step: Step = { at: 'start' }
  #bytes: Uint8Array | undefined
  #pdf: PdfFile | undefined
  #isClosed = false
  /** `at` is where a person dropped the file. Without it, it goes to the right of everything. */
  constructor(board: LiveBoard, fonts: FontBook, done: () => void, at?: Point) {
    this.#board = board
    this.#fonts = fonts
    this.#done = done
    this.#at = at
  }
  readonly read = (): Step => this.#step
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  /** Whatever is still being read does not come to the board any more. */
  readonly close = (): void => {
    this.#isClosed = true
    this.#pdf?.close()
    this.#done()
  }
  readonly open = (files: readonly File[], formulas = false): Promise<void> =>
    this.#run(undefined, async () => {
      const [file] = files
      if (file === undefined) return
      if (files.length > 1)
        throw new Error(phrase('Bring in one file at a time. Several at once only work for pictures'))
      if (file.size > mostBytes) throw new Error(phrase('This file is too large. Choose one of at most 100 MB'))
      this.#pdf?.close()
      this.#pdf = undefined
      const name = file.name.replace(/\.\w+$/, '')
      if (isPdf(file)) {
        // Only people who bring in a PDF load what reads it.
        this.#pdf = await (await import('./pdf-pages.ts')).openPdf(file)
        const choice = { kind: 'pdf', name, count: this.#pdf.count } as const
        if (choice.count > 1) this.#show({ at: 'choose', choice })
        else await this.#pages([1])
      } else if (isOffice(file.name)) {
        this.#bytes = new Uint8Array(await file.arrayBuffer())
        const contents = await officeContents(this.#bytes)
        if (isRefusal(contents)) throw new Error(reasonOf(contents))
        if (contents.kind === 'docx' || (contents.kind === 'pptx' && contents.slides.length === 1))
          await this.#office(contents.kind === 'docx' ? {} : { slides: [1] })
        else this.#show({ at: 'choose', choice: { ...contents, name } })
      } else if (isPicture(file)) {
        await putPicture(this.#board, file, this.#at)
        this.#finish([])
      } else {
        const source = await file.text()
        if (isTable(file.name)) this.#put(readTable(source, name, newId, { formulas }), 'Import a table')
        else if (file.name.endsWith(boardFileEnd) || isBoardFile(source)) {
          location.hash = await openBoardFile(file, { beside: this.#board.view().id })
          this.close()
        } else if (!/\.(excalidraw|json)$/i.test(file.name) && !source.trimStart().startsWith('{'))
          throw new Error(phrase('A board cannot take in this kind of file'))
        else this.#put(readExcalidraw(await withBoardPictures(source), newId), 'Import a drawing')
      }
    })
  readonly bring = (choice: Choice, wish: Wish): Promise<void> =>
    this.#run(choice, () => ('pages' in wish ? this.#pages(wish.pages) : this.#office(wish)))
  readonly addCells = (cells: string, formulas: boolean): Promise<void> =>
    this.#run(undefined, async () => this.#put(readTable(cells, 'Table', newId, { formulas }), 'Import a table'))

  async #run(choice: Choice | undefined, work: () => Promise<void>): Promise<void> {
    if (this.#step.at === 'busy') return
    this.#show({ at: 'busy', says: phrase('Reading'), ...(choice === undefined ? {} : { choice }) })
    try {
      await work()
    } catch (error) {
      const said = messageOf(error)
      this.#show(choice === undefined ? { at: 'start', error: said } : { at: 'choose', choice, error: said })
    }
  }
  async #pages(pages: readonly number[]): Promise<void> {
    if (pages.length > mostPages)
      throw new Error(phrase('Choose at most {mostPages} pages at a time, so that they stay sharp', { mostPages }))
    const drawn = await this.#pdf?.draw(
      pages,
      (says) => this.#show({ ...this.#step, at: 'busy', says }),
      () => !this.#isClosed,
    )
    if (drawn !== undefined) this.#put(pagesOf(drawn, newId), 'Import a PDF')
  }
  async #office(wish: { slides?: readonly number[]; sheet?: string; range?: string }): Promise<void> {
    if (this.#bytes === undefined) return
    const read = await readOffice(
      this.#bytes,
      { ...wish, from: nextSlide(this.#board.view().reader) },
      {
        fonts: this.#fonts,
        next: newId,
        picture: async (bytes, most) => (await boardPicture(new Blob([new Uint8Array(bytes)]), most))?.bytes,
      },
    )
    const says = { pptx: 'Import slides', xlsx: 'Import a table', docx: 'Import a document' } as const
    this.#put(read, isRefusal(read) ? '' : says[read.kind])
  }
  #put(read: Parameters<typeof putBeside>[1], says: string): void {
    if (this.#isClosed) return
    this.#finish(putBeside(this.#board, read, says, this.#at))
  }
  #finish(leftOut: readonly string[]): void {
    if (leftOut.length === 0) this.close()
    else this.#show({ at: 'done', leftOut })
  }
  #show(step: Step): void {
    if (this.#isClosed) return
    this.#step = step
    for (const listener of this.#listeners) listener()
  }
}
