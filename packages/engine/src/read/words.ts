import { altOf } from '../model/about.ts'
import { wordsOnLine } from '../model/connector.ts'
import { shownTable } from '../model/formula/results.ts'
import type { BoardReader } from '../model/frame.ts'
import { cardWords, chartTitles } from './find.ts'

/** Every text that somebody can read on the board, one thing after another. Search looks through these. */
export function wordsOn(state: BoardReader): readonly string[] {
  const words: string[] = []
  for (const frame of state.frames.values()) {
    const { label, formula, matrix, calendar, branches, artwork, link, card, tags, runs, speakerNotes } = frame,
      plot = frame.chart?.plot ?? matrix?.plot
    words.push(label, formula ?? '', link ?? '', speakerNotes ?? '', altOf(frame) ?? '')
    for (const run of runs ?? []) words.push(run.link ?? '')
    for (const part of cardWords) words.push(card?.[part] ?? '')
    for (const title of chartTitles) words.push(plot?.[title] ?? '')
    for (const { name } of tags ?? []) words.push(name)
    if (artwork?.kind === 'link') words.push(artwork.address)
    for (const column of matrix?.columns ?? []) words.push(column.label)
    for (const row of matrix === undefined ? [] : shownTable(matrix).rows)
      words.push(...row.cells.map((cell) => String(cell ?? '')))
    for (const task of calendar?.tasks ?? []) words.push(task.label)
    for (const branch of branches ?? []) words.push(branch.label)
  }
  for (const edge of state.edges.values()) words.push(...wordsOnLine(edge))
  for (const { text, replies } of state.margin.comments) words.push(text, ...replies.map((reply) => reply.text))
  return words.map((text) => text.replaceAll(/\s+/g, ' ').trim()).filter((text) => text !== '')
}
