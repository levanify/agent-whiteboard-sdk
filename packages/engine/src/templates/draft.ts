import type { FrameGroup } from '../edits/frames/insert-frames.ts'
import { mustBe } from '../kernel/define/read-as.ts'
import { cardLayout } from '../layout/card.ts'
import { scheduleHeight } from '../layout/schedule.ts'
import { calendar } from '../model/calendar.ts'
import { connector } from '../model/connector.ts'
import { type Frame, frame } from '../model/frame.ts'
import { kanbanGrid, kanbanLook, laid } from '../model/kanban.ts'

type Given = typeof frame.Encoded
type Style = NonNullable<Given['style']>
type Line = typeof connector.Encoded
type Side = Extract<Line['from'], { readonly id: string }>['side']
type LineLook = Omit<Line, 'id' | 'from' | 'to' | 'label'>
interface Look extends Partial<Style>, Pick<Given, 'matrix' | 'branches' | 'tags'> {
  readonly in?: string
}
interface Task {
  readonly label: string
  readonly start: string
  readonly end: string
  /** The places in the list of those that have to be done first. */
  readonly after?: readonly number[]
}
type Place = readonly [x: number, y: number, width: number, height: number]

export interface TaskCard extends NonNullable<Given['card']> {
  readonly title: string
}
export interface Lane {
  readonly title: string
  readonly fill: string
  readonly cards: readonly TaskCard[]
}

export const paper = '#ffffff'
export const pale = {
  grey: '#f4f6f9',
  blue: '#e3eef7',
  green: '#e2f3e9',
  red: '#fbe7e4',
  gold: '#fdf3dc',
  violet: '#ece8f9',
}
export const sticky = {
  gold: '#ffe27a',
  peach: '#ffc9b0',
  pink: '#f9c5d8',
  violet: '#d9ccf5',
  blue: '#c4dcfb',
  green: '#bfe8d4',
}

/** Puts together the frames and connectors of a template. Places inside a frame count from its corner. */
export class Draft {
  readonly #frames: Given[] = []
  readonly #connectors: Line[] = []
  readonly #next = (): string => `b_t${this.#frames.length + 1}`
  box(
    label: string,
    [x, y, width, height]: Place,
    { in: parent = '', matrix, branches, tags, ...style }: Look = {},
  ): string {
    const id = this.#next()
    this.#frames.push({
      id,
      parent: parent === '' ? null : parent,
      x,
      y,
      width,
      height,
      label,
      clip: branches === undefined,
      locked: false,
      ...(matrix === undefined
        ? { style: { preset: 'rect', fill: paper, colour: '#192738', size: 14, bold: false, italic: false, ...style } }
        : { matrix }),
      ...(branches === undefined ? {} : { branches }),
      ...(tags === undefined ? {} : { tags }),
    })
    return id
  }
  /** A kanban that people can drag cards in, as large as its cards need. */
  kanban(title: string, lanes: readonly Lane[], width = kanbanGrid.width): void {
    const base = { parent: null, x: 0, y: 0, width, height: kanbanGrid.least, locked: false }
    let count = 0
    const make = (given: Omit<Given, keyof typeof base | 'id' | 'clip'>): Frame =>
      mustBe(frame, { ...base, clip: given.card !== undefined, ...given, id: `b_t${++count}` })
    const board = make({ label: title, kanban: 'board', style: kanbanLook.board })
    const columns = lanes.map(({ title, fill, cards }) => ({
      frame: make({ label: title, kanban: 'column', style: { ...kanbanLook.column, fill } }),
      cards: cards.map(({ title, ...card }) => {
        const item = make({ label: title, card, style: kanbanLook.card }),
          inside = width - 2 * kanbanGrid.inset
        return mustBe(frame, { ...item, height: cardLayout({ ...item, width: inside, card: item.card ?? {} }).height })
      }),
    }))
    this.#frames.push(...laid({ board, columns }))
  }
  /** A schedule. Each task has a row of its own, and waits for those that it names. */
  schedule(label: string, width: number, tasks: readonly Task[]): void {
    const plan = mustBe(calendar, {
      kind: 'standalone',
      tasks: tasks.map(({ after: _after, ...task }, lane) => ({ ...task, id: `r_${lane + 1}`, lane })),
      links: tasks.flatMap(({ after = [] }, to) =>
        after.map((from) => ({ from: `r_${from + 1}`, to: `r_${to + 1}`, lag: 0 })),
      ),
    })
    const place = { parent: null, x: 0, y: 0, width, height: scheduleHeight(plan) }
    this.#frames.push({ id: this.#next(), ...place, label, clip: true, locked: false, calendar: plan })
  }
  /** Draws a table that is on the board already, and follows it. */
  chart(label: string, [x, y, width, height]: Place, chart: NonNullable<Given['chart']>, parent: string): void {
    this.#frames.push({ id: this.#next(), parent, x, y, width, height, label, clip: true, locked: false, chart })
  }
  note(label: string, x: number, y: number, look: Look): string {
    return this.box(label, [x, y, 160, 96], { preset: 'note', fill: sticky.gold, ...look })
  }
  /** The section that holds the template, with its name above it. */
  sheet(title: string, width: number, height: number): string {
    return this.box(title, [0, 0, width, height], { preset: 'section', size: 20, bold: true })
  }
  /** A part of a sheet. Its name takes the first 40 units. */
  part(title: string, place: Place, fill: string, parent: string): string {
    return this.box(title, place, { in: parent, fill, bold: true, verticalAlign: 'top' })
  }
  arrow(
    from: string,
    to: string,
    sides: readonly [Side, Side] = ['right', 'left'],
    label = '',
    look: LineLook = {},
  ): void {
    const id = `e_t${this.#connectors.length + 1}`
    this.#connectors.push({ id, from: { id: from, side: sides[0] }, to: { id: to, side: sides[1] }, label, ...look })
  }
  done(): FrameGroup {
    return {
      frames: this.#frames.map((item) => mustBe(frame, item)),
      connectors: this.#connectors.map((edge) => mustBe(connector, edge)),
    }
  }
}
