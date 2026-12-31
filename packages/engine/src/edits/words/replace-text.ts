import { Result, Schema } from 'effect'
import { defineEdit, defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { listOf, type NonEmpty, record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { oneBy } from '../../kernel/define/one-by.ts'
import type { Touch } from '../../kernel/define/place.ts'
import { ifReads, readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { cardHeight } from '../../layout/card.ts'
import { redescribe } from '../../model/about.ts'
import { replaceBranches } from '../../model/branch-change.ts'
import { Board, type BoardReader, type Frame, type FrameId, frame } from '../../model/frame.ts'
import {
  applyFrame,
  checkFrame,
  frameTouches,
  pictureFaceOf,
  readdress,
  relabel,
  rename,
  replaceCalendar,
  replaceChart,
  replaceTable,
  revisePicture,
  rewrite,
} from '../../model/frame-change.ts'
import { kanbanOf, laid } from '../../model/kanban.ts'
import { relink, webAddress, webLink } from '../../model/link.ts'
import { rework, reworking } from '../../model/rework.ts'
import { joinedRuns, runsBetween, type WrittenRun, wordsOf } from '../../model/run.ts'
import { cardWords, chartTitles, find, patternOf } from '../../read/find.ts'
import { edgesChange, patches, revising } from '../undo/restore-connectors.ts'

const rewording = oneBy('kind', [
  rename,
  rewrite,
  replaceTable,
  replaceCalendar,
  replaceBranches,
  revisePicture,
  readdress,
  relink,
  replaceChart,
  redescribe,
])
type Rewording = typeof rewording.Type
const most = 4_000
const rewordings = record({
  frames: listOf(rewording).check(Schema.makeFilter((list) => list.length <= most)),
  /** The labels of lines, if there are any. */
  edges: Schema.optional(
    patches.fields.changes.check(Schema.makeFilter((list) => list.length > 0 && list.length <= most)),
  ),
  /** What cards say below their title, and the room that they take, also in their kanban. */
  cards: Schema.optional(rework),
})
type Rewordings = typeof rewordings.Type
/** Each new word looks like the start of the one it stands for. */
function reworded(runs: readonly WrittenRun[], pattern: RegExp, by: string): readonly WrittenRun[] {
  const text = wordsOf(runs),
    parts: WrittenRun[] = []
  let at = 0
  for (const { index, 0: found } of text.matchAll(pattern)) {
    parts.push(...runsBetween(runs, at, index), { ...runsBetween(runs, index, index + 1)[0], text: by })
    at = index + found.length
  }
  return joinedRuns([...parts, ...runsBetween(runs, at, text.length)])
}

/** These cards, and their kanbans around them with room for each. */
function withRoom(state: BoardReader, cards: readonly Frame[]): readonly Frame[] {
  const next = new Board('', [...state.frames.values()]),
    around = new Set<FrameId>()
  for (const card of cards) next.put(card)
  for (const { id } of cards) {
    const kanban = around.has(id) ? undefined : kanbanOf(next, id)
    for (const item of kanban === undefined ? [] : laid(kanban)) {
      next.put(item)
      around.add(item.id)
    }
  }
  const ids = new Set([...cards.map(({ id }) => id), ...around])
  return [...next.frames.values()].filter(({ id }) => ids.has(id))
}

const change = Object.freeze({
  version: 1,
  stored: rewordings,
  refuses: ['invalid', 'locked', 'deleted', 'changed_since'] as const,
  check: (state: BoardReader, { frames, edges, cards }: Rewordings) => {
    if (frames.length === 0 && edges === undefined && cards === undefined)
      return refuse('invalid', 'There is nothing to replace')
    if (new Set(frames.map(({ id, kind }) => `${id}/${kind}`)).size !== frames.length)
      return refuse('invalid', 'Name each part of a frame once')
    for (const one of cards === undefined ? frames : [cards, ...frames]) {
      const no = checkFrame(state, one)
      if (no !== undefined) return no
    }
    return edges && edgesChange.check(state, { changes: edges })
  },
  touches: (state: BoardReader, { frames, edges, cards }: Rewordings): NonEmpty<Touch> => {
    const [first, ...rest] = [
      ...(cards === undefined ? frames : [cards, ...frames]).flatMap((one) => frameTouches(state, one)),
      ...(edges === undefined ? [] : edgesChange.touches(state, { changes: edges })),
    ]
    if (first === undefined) throw new Error('Missing checked words')
    return [first, ...rest]
  },
  apply: (state: Board, { frames, edges, cards }: Rewordings) => {
    if (edges !== undefined) edgesChange.apply(state, { changes: edges })
    return undoWith(restoreText, {
      ...(cards && { cards: mustBe(rework, applyFrame(state, cards)) }),
      frames: frames.map((one) => mustBe(rewording, applyFrame(state, one))),
      ...(edges && { edges: edges.map(({ id, before, after }) => ({ id, before: after, after: before })) }),
    })
  },
})
export const restoreText: Inverse<BoardReader, Board, 'restoreText', Rewordings> = defineInverse<BoardReader, Board>()({
  ...change,
  name: 'restoreText',
})

export const replaceText = defineEdit<BoardReader, Board>()({
  ...change,
  name: 'replaceText',
  role: 'editor',
  says: 'Find words everywhere on the board, or in some frames, and write other words in their place: labels of frames and connectors, table texts, chart titles, tasks, cards, mind map branches, code, links and descriptions. Comments, tags, numbers, what is locked and a link that would no longer be an address stay as they are',
  input: exactly({
    find: Schema.String.check(Schema.isMinCodePoints(1), isUpTo(500)),
    by: Schema.String.check(isUpTo(2_000)),
    matchCase: Schema.optional(Schema.Boolean),
    ids: Schema.optional(
      Schema.Array(Schema.String)
        .check(Schema.isMinLength(1), Schema.isMaxLength(1_000))
        .annotate({ description: 'Only in these frames and connectors. Left out, everywhere' }),
    ),
    at: Schema.optional(
      Schema.String.check(isUpTo(300)).annotate({
        description:
          'Only in this one text: the ID of a frame or connector for its label, or that and the ID of a part of it, as in "b_1/r_1/c_1" for a cell, "b_1/c_1" for a heading and "b_1/title" for the title of a chart',
      }),
    ),
  }),
  example: { find: 'Q3', by: 'Q4' },
  resolve: (state, { find: text, by, matchCase, ids, at }) => {
    const search = { text, ...(matchCase === undefined ? {} : { matchCase }) },
      only = ids === undefined ? undefined : new Set(ids),
      pattern = patternOf(search)
    const places = new Map<string, Set<string>>()
    for (const { on, key, keeps } of find(state, search))
      if (keeps === undefined && only?.has(on) !== false && (at === undefined || at === key))
        places.set(on, (places.get(on) ?? new Set()).add(key))
    const frames: Rewording[] = [],
      cards: Frame[] = []
    for (const [id, item] of state.frames) {
      const keys = places.get(id)
      if (keys === undefined) continue
      const written = (key: string, before: string) => (keys.has(key) ? before.replace(pattern, () => by) : before)
      const named = <Item extends { readonly id: string; readonly label: string }>(items: readonly Item[]) =>
        items.map((one) => {
          const label = written(`${id}/${one.id}`, one.label)
          // A heading, a task and a branch cannot be without words.
          return label.trim() === '' ? one : { ...one, label }
        })
      const { label, matrix, calendar, branches, link, artwork, chart, alt } = item,
        face = pictureFaceOf(item),
        // Other words can make an address that nobody could open.
        linked = link && (ifReads(webLink, written(`${id}/link`, link)) ?? link),
        address = artwork?.kind === 'link' ? artwork.address : undefined,
        addressed =
          address !== undefined && keys.has(`${id}/address`)
            ? (webAddress(written(`${id}/address`, address))?.href ?? address)
            : address
      /** Without the words that are gone. */
      const kept = <Part extends object, Key extends keyof Part & string>(part: Part, names: readonly Key[]): Part => {
        const now = { ...part }
        for (const name of names) {
          const before = part[name]
          if (typeof before !== 'string' || !keys.has(`${id}/${name}`)) continue
          const after = written(`${id}/${name}`, before)
          if (after.trim() === '') delete now[name]
          else Object.assign(now, { [name]: after })
        }
        return now
      }
      if (item.card !== undefined) {
        const next = readAs(frame, {
          ...item,
          runs: undefined,
          label: written(id, label),
          card: kept(item.card, cardWords),
        })
        if (Result.isFailure(next) || next.success.card === undefined)
          return refuse('invalid', `The words would be too long for ${id}`)
        const { card } = next.success
        cards.push(mustBe(frame, { ...item, card, height: cardHeight(item, { ...next.success, card }) }))
      }
      const parts = [
        relabel(item, written(id, label), item.runs && keys.has(id) ? reworded(item.runs, pattern, by) : item.runs),
        ...(matrix === undefined
          ? []
          : [
              {
                kind: 'matrix',
                before: matrix,
                after: {
                  ...matrix,
                  ...(matrix.plot && { plot: kept(matrix.plot, chartTitles) }),
                  columns: named(matrix.columns),
                  rows: matrix.rows.map((row) => ({
                    ...row,
                    cells: row.cells.map((cell, index) =>
                      typeof cell === 'string' ? written(`${id}/${row.id}/${matrix.columns[index]?.id}`, cell) : cell,
                    ),
                  })),
                },
              },
            ]),
        ...(calendar === undefined
          ? []
          : [{ kind: 'calendar', before: calendar, after: { ...calendar, tasks: named(calendar.tasks) } }]),
        ...(chart === undefined
          ? []
          : [{ kind: 'chart', before: chart, after: { ...chart, plot: kept(chart.plot, chartTitles) } }]),
        ...(branches === undefined ? [] : [{ kind: 'branches', before: branches, after: named(branches) }]),
        ...(link === undefined ? [] : [{ kind: 'link', before: link, after: linked }]),
        ...(alt === undefined ? [] : [{ kind: 'alt', before: alt, after: written(`${id}/alt`, alt).trim() || null }]),
        ...(address === undefined ? [] : [{ kind: 'address', before: address, after: addressed }]),
        ...(face?.alt === undefined
          ? []
          : [
              {
                kind: 'picture',
                before: face,
                after: { ...face, alt: written(`${id}/picture`, face.alt).trim() || undefined },
              },
            ]),
      ]
      for (const part of parts) {
        if (JSON.stringify(part.before) === JSON.stringify(part.after)) continue
        const next = readAs(rewording, { ...part, id })
        if (Result.isFailure(next)) return refuse('invalid', `The words would be too long for ${id}`)
        frames.push(next.success)
      }
    }
    const lines = [...state.edges.values()].filter(({ id }) => places.has(id)),
      edges: (typeof patches.Type)['changes'][number][] = []
    for (const { id, label, moreLabels = [] } of lines) {
      const keys = places.get(id),
        others = moreLabels.flatMap(({ id: which, at, text }) => {
          if (keys?.has(`${id}/${which}`) !== true) return []
          const next = text.replace(pattern, () => by)
          return [{ id: which, is: next.trim() === '' ? null : { text: next, at } }]
        })
      const next = revising(state, [id], {
        ...(keys?.has(id) === true ? { label: label.replace(pattern, () => by) } : {}),
        moreLabels: others,
      })
      if (isRefusal(next)) return refuse('invalid', `The words would be too long for ${id}`)
      edges.push(...next.changes)
    }
    const roomy = cards.filter(({ id, card, height }) => {
      const now = state.frames.get(id)
      return now?.height !== height || JSON.stringify(now.card) !== JSON.stringify(card)
    })
    const change =
      roomy.length === 0
        ? undefined
        : reworking(
            state,
            withRoom(state, roomy),
            roomy.map(({ id }) => id),
          )
    if (isRefusal(change)) return change
    if (frames.length === 0 && edges.length === 0 && change === undefined)
      return refuse('invalid', 'There is nothing to replace')
    return frames.length > most || edges.length > most
      ? refuse('invalid', 'Replace in fewer frames at a time')
      : { frames, ...(edges.length === 0 ? {} : { edges }), ...(change && { cards: change }) }
  },
})
