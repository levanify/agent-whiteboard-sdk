import { setImmediate } from 'node:timers/promises'
import { isRefusal, preview, wordsOn } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import type { Store } from './store.ts'

/**
 * A small picture and the words of each board, for the list and for search.
 * They are made when somebody asks and the board has changed since, so editing pays nothing for them.
 */
export class Previews {
  readonly #store: Store
  readonly #boards: Boards
  constructor(store: Store, boards: Boards) {
    this.#store = store
    this.#boards = boards
  }
  #refresh(board: string, revision: number): void {
    const made = this.#store.one('SELECT revision FROM previews WHERE board = ?', board)
    if (made?.['revision'] === revision) return
    const now = this.#boards.at(board, revision)
    if (isRefusal(now)) return
    const words = wordsOn(now.reader).join('\n')
    this.#store.run(
      'INSERT OR REPLACE INTO previews (board, revision, preview, words, searched) VALUES (?, ?, ?, ?, ?)',
      board,
      revision,
      preview(now.reader),
      words,
      words.toLowerCase(),
    )
  }
  /** Callers have checked access. */
  preview(board: string): string {
    this.#refresh(board, this.#boards.read(board).revision)
    return String(this.#store.one('SELECT preview FROM previews WHERE board = ?', board)?.['preview'])
  }
  /** The boards of this person that have every word in their title or somewhere on them, and where. */
  async search(actor: Actor, text: string): Promise<readonly { readonly id: string; readonly found?: string }[]> {
    const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
    if (terms.length === 0) return []
    const result: { id: string; found?: string }[] = []
    for (const { id, title, revision } of this.#boards.list(actor)) {
      this.#refresh(id, revision)
      const inTitle = terms.filter((term) => title.toLowerCase().includes(term)),
        others = terms.filter((term) => !inTitle.includes(term))
      if (others.length === 0) result.push({ id })
      else {
        const has = others.map(() => 'instr(searched, ?) > 0').join(' AND ')
        const row = this.#store.one(`SELECT words FROM previews WHERE board = ? AND ${has}`, id, ...others)
        if (row !== undefined) result.push({ id, found: bestLine(String(row['words']), others) })
      }
      // The first search after an update reads every board. Others get their turn in between.
      await setImmediate()
    }
    return result
  }
}
/** The text that has the most of the words, cut to what is around the first of them. */
function bestLine(words: string, terms: readonly string[]): string {
  let best = '',
    most = 0
  for (const line of words.split('\n')) {
    const lower = line.toLowerCase(),
      count = terms.filter((term) => lower.includes(term)).length
    if (count > most) {
      best = line
      most = count
    }
  }
  const at = Math.max(0, Math.min(...terms.map((term) => best.toLowerCase().indexOf(term)).filter((i) => i >= 0)) - 30)
  return `${at > 0 ? '…' : ''}${best.slice(at, at + 100)}${best.length > at + 100 ? '…' : ''}`
}
