import { addressOf, takeFile } from './files.ts'

/** Each picture on a page of its own, as large as fits. The browser asks which printer, and can make a PDF of it. */
export async function printPages(drawings: readonly string[]): Promise<void> {
  const book = document.createElement('div')
  book.className = 'aw-print'
  // What this is belongs to the paper. The board itself can be read on the page.
  book.setAttribute('aria-hidden', 'true')
  const pictures = drawings.map((drawing) => {
    const page = document.createElement('section'),
      picture = document.createElement('img')
    picture.src = addressOf(drawing)
    page.append(picture)
    book.append(page)
    return picture
  })
  document.body.append(book)
  try {
    await Promise.all(pictures.map((picture) => picture.decode()))
    for (const { naturalWidth, naturalHeight, parentElement } of pictures)
      if (naturalWidth > naturalHeight) parentElement?.setAttribute('data-wide', '')
    // Some browsers go on while their window for it is still open.
    addEventListener('afterprint', () => book.remove(), { once: true })
    window.print()
  } catch (error) {
    book.remove()
    throw error
  }
}
/** A list for each page: what is on it, or nothing for the whole board. */
export async function takePages(board: string, pages: readonly (readonly string[] | undefined)[]) {
  const drawings: string[] = [],
    leftOut = new Set<string>()
  for (const ids of pages) {
    const taken = await takeFile(board, { format: 'svg', ids })
    drawings.push(await taken.file.text())
    for (const one of taken.leftOut) leftOut.add(one)
  }
  return { drawings, leftOut: [...leftOut] }
}
