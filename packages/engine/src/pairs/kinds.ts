import { type Preset, presets } from '../model/shape.ts'
import { firstStyle } from '../model/style.ts'

type Json = Readonly<Record<string, unknown>>
/** What a frame of this kind has. The frame that is asked about is always b_1, as in the examples of the edits. */
export interface Kind {
  readonly it: Json
  /** Others that take the places of b_2 to b_5, or stand beside them. */
  readonly others?: readonly (Json & { readonly id: string })[]
  readonly edges?: readonly Json[]
  readonly comments?: readonly Json[]
}

const styled = (preset: Preset, more: Json = {}) => ({ style: { ...firstStyle(preset), ...more } })
const table = {
  columns: [
    { id: 'c_1', label: 'Region', width: 90 },
    { id: 'c_2', label: 'Orders', width: 90 },
    { id: 'c_3', label: 'Returns', width: 90 },
  ],
  rows: [
    { id: 'r_1', height: 24, cells: ['East', 12, 3] },
    { id: 'r_2', height: 24, cells: ['West', 30, 4] },
    { id: 'r_3', height: 24, cells: ['North', 7, 0] },
  ],
}
const tableSize = { width: 270, height: 100 }
const plan = {
  kind: 'standalone',
  tasks: [
    { id: 'r_1', label: 'Build', start: '2026-07-01', end: '2026-07-03', lane: 0 },
    { id: 'r_2', label: 'Launch', start: '2026-07-06', end: '2026-07-08', lane: 1 },
  ],
  links: [{ from: 'r_1', to: 'r_2', lag: 0 }],
}
export const dot = {
  kind: 'picture',
  type: 'image/png',
  across: 1,
  down: 1,
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
}
const ink = {
  kind: 'ink',
  colour: '#102040',
  width: 4,
  samples: [
    { x: 2, y: 2, pressure: 1 },
    { x: 60, y: 30, pressure: 0.5 },
    { x: 100, y: 10, pressure: 1 },
  ],
}
const kanban = { id: 'b_4', parent: null, x: 900, y: 0, width: 584, height: 400, label: 'Launch', kanban: 'board' }
const column = (id: string, x: number, label: string) => ({
  ...{ id, parent: 'b_4', x, y: 48, width: 264, height: 320, label, kanban: 'column' },
})
const inColumn = { parent: 'b_2', x: 12, width: 240, height: 42, ...styled('rounded', { size: 13, bold: true }) }
const secondCard = { ...inColumn, id: 'b_5', y: 96, label: 'Write the Q3 notes', card: { person: 'Ana' } }
const twoColumns = [kanban, column('b_2', 16, 'To do'), column('b_3', 292, 'Done')]
const pool = { x: 0, y: 0, width: 600, height: 320, label: 'Orders' }
const lane = (id: string, y: number, label: string, parent = 'b_4') => ({
  ...{ id, parent, x: 0, y, width: 600, height: 160, label, lane: 'across' },
})
const down = (id: string, x: number, label: string) => ({
  ...{ id, parent: 'b_4', x, y: 0, width: 200, height: 320, label, lane: 'down' },
})
const inLane = { id: 'b_5', parent: 'b_2', x: 160, y: 40, width: 120, height: 60, label: 'Pay' }
const note = (id: string, more: Json = {}) => ({ id, label: 'Inside', x: 20, y: 40, width: 80, height: 60, ...more })
const comment = {
  ...{ id: 'm_1', at: 'b_1/0.25/0.5', by: 'u_1', byName: 'Ann', when: '2026-07-01T00:00:00Z' },
  ...{ text: 'Is this right?', open: true, replies: [] },
}

const own = {
  'a note': { it: { ...styled('note'), noteOwner: 'Ann' } },
  'a frame without a style': { it: {} },
  'a section with frames in it': { it: styled('section'), others: [note('b_6', { parent: 'b_1' })] },
  'a section that grows': {
    it: { ...styled('section'), grows: true },
    others: [note('b_6', { parent: 'b_1', x: 60, y: 30 })],
  },
  'a formula': {
    it: {
      ...styled('rect', { fill: 'none', dash: 'none', size: 24 }),
      label: '',
      formula: '\\frac{a}{b} + \\sqrt{Q3}',
    },
  },
  code: { it: { ...styled('code', { language: 'python' }), label: 'def add(a):\n\treturn a # Q3' } },
  'styled text': {
    it: {
      ...styled('text', { underline: true, list: 'bullets' }),
      label: 'Ship Q3 today',
      runs: [{ text: 'Ship Q3 ' }, { text: 'today', bold: true, link: 'https://example.com/plan' }],
    },
  },
  'a note with a bold word': {
    it: { ...styled('note'), label: 'Q3 plan', runs: [{ text: 'Q3', bold: true }, { text: ' plan' }] },
  },
  'a frame with a link': { it: { ...styled('rounded'), link: 'https://example.com/plan' } },
  'a link card': { it: { artwork: { kind: 'link', address: 'https://example.com/plan' } } },
  'a picture': { it: { width: 120, height: 120, artwork: { ...dot, corner: 4, alt: 'A dot' } } },
  'a stroke': { it: { artwork: ink } },
  'a highlight': { it: { artwork: { ...ink, highlighter: true, smooth: true } } },
  'a mind map': {
    it: {
      branches: [
        { id: 'n_1', parent: null, label: 'Idea' },
        { id: 'n_2', parent: 'n_1', label: 'Detail' },
      ],
    },
  },
  'a folded mind map with looks': {
    it: {
      branches: [
        { id: 'n_1', parent: null, label: 'Idea', bold: true },
        { id: 'n_2', parent: 'n_1', label: 'Detail', collapsed: true, colour: '#e0457b' },
        { id: 'n_3', parent: 'n_2', label: 'Hidden' },
        { id: 'n_4', parent: null, label: 'Other side' },
      ],
      mapStyle: { layout: 'both', line: 'curved' },
    },
  },
  'a table': { it: { ...tableSize, matrix: table } },
  'a table with looks and no heading': {
    it: {
      ...tableSize,
      matrix: {
        ...table,
        heading: false,
        rows: table.rows.map((row) => ({ ...row, looks: [{ column: 'c_2', fill: '#ffe27a', bold: true }] })),
      },
    },
  },
  'a table with borders, letters of its own, totals and stripes': {
    it: {
      ...tableSize,
      matrix: {
        ...table,
        ...{ headingColumn: true, footer: true, stripes: true },
        rows: table.rows.map((row) => ({
          ...row,
          looks: [
            {
              ...{ column: 'c_2', colour: '#b42318', italic: true, underline: true, size: 14, vertical: 'top' },
              lines: { top: '#1c4fa8', right: 'ink', bottom: 'none' },
            },
          ],
        })),
      },
    },
  },
  'a table with a filter': {
    it: { ...tableSize, matrix: { ...table, filter: [{ column: 'c_2', test: 'larger', value: 15 }] } },
  },
  'a stacked chart': {
    it: {
      ...{ width: 320, height: 200 },
      chart: { table: 'b_2', plot: { kind: 'column', labels: 'c_1', values: ['c_2', 'c_3'], stack: 'percent' } },
    },
    others: [{ id: 'b_2', ...tableSize, matrix: table }],
  },
  'a table with merged cells and formulas': {
    it: {
      ...tableSize,
      matrix: {
        columns: table.columns,
        rows: [
          { id: 'r_1', height: 24, cells: ['East', 12, { formula: '={c_2 r_1}*2' }] },
          { id: 'r_2', height: 24, cells: [null, 30, { formula: '={c_2 r_2}/0' }] },
          { id: 'r_3', height: 24, cells: ['Total', { formula: '=SUM({c_2 r_1}:{c_2 r_2})' }, null] },
        ],
        merges: [
          { row: 'r_1', column: 'c_1', toRow: 'r_2', toColumn: 'c_1' },
          { row: 'r_3', column: 'c_2', toRow: 'r_3', toColumn: 'c_3' },
        ],
      },
    },
  },
  'a table shown as a chart': {
    it: { width: 300, height: 200, matrix: { ...table, plot: { kind: 'column', labels: 'c_1', values: 'c_2' } } },
  },
  'a chart': {
    it: {
      ...{ width: 300, height: 200 },
      chart: { table: 'b_2', plot: { kind: 'line', labels: 'c_1', values: ['c_2', 'c_3'], title: 'Orders' } },
    },
    others: [{ id: 'b_2', ...tableSize, matrix: table }],
  },
  'columns with a line at the right': {
    it: {
      ...{ width: 320, height: 200 },
      chart: {
        table: 'b_2',
        plot: {
          ...{ kind: 'column', labels: 'c_1', values: ['c_2', 'c_3'], lines: ['c_3'], rightTitle: 'Share' },
          numbers: true,
        },
      },
    },
    others: [{ id: 'b_2', ...tableSize, matrix: table }],
  },
  'a table shown as a radar': {
    it: {
      width: 320,
      height: 200,
      matrix: { ...table, plot: { kind: 'radar', labels: 'c_1', values: ['c_2', 'c_3'] } },
    },
  },
  'a table with a chart': {
    it: { ...tableSize, matrix: table },
    others: [{ id: 'b_2', chart: { table: 'b_1', plot: { kind: 'pie', labels: 'c_1', values: 'c_2' } } }],
  },
  'a schedule': { it: { width: 400, height: 200, calendar: plan } },
  'a participant of a sequence': {
    it: { entity: 'sequence' },
    others: [{ id: 'b_2', entity: 'sequence' }],
    edges: [
      {
        ...{ id: 'e_1', from: { id: 'b_1', side: 'bottom' }, to: { id: 'b_2', side: 'bottom' }, label: 'Ask' },
        semantic: { kind: 'message', order: 0 },
      },
    ],
  },
  'a class': {
    it: { entity: 'class', label: 'Account\n+id' },
    others: [{ id: 'b_2', entity: 'class' }],
    edges: [
      {
        ...{ id: 'e_1', from: { id: 'b_1', side: 'auto' }, to: { id: 'b_2', side: 'auto' }, label: '' },
        semantic: { kind: 'inheritance' },
      },
    ],
  },
  'an entity of a data model': {
    it: { entity: 'er', label: 'Account\nid' },
    others: [{ id: 'b_2', entity: 'er' }],
    edges: [
      {
        ...{ id: 'e_1', from: { id: 'b_1', side: 'auto' }, to: { id: 'b_2', side: 'auto' }, label: 'has' },
        semantic: { kind: 'er', from: 'one', to: 'zeroOrMany' },
      },
    ],
  },
  'a frame with a line that has several labels and moving dots': {
    it: styled('rounded'),
    edges: [
      {
        ...{ id: 'e_1', from: { id: 'b_1', side: 'auto' }, to: { id: 'b_2', side: 'auto' }, label: 'Q3', labelAt: 0.5 },
        ...{ flow: 'slow', fromHead: 'arrow', toHead: 'none' },
        moreLabels: [
          { id: 'w_1', text: 'Start of Q3', at: 0.1 },
          { id: 'w_2', text: 'End', at: 0.9 },
        ],
      },
    ],
  },
  'a frame with a see-through line that has crow’s feet and a colour behind its label': {
    it: styled('rounded'),
    edges: [
      {
        ...{
          id: 'e_1',
          from: { id: 'b_1', side: 'auto' },
          to: { id: 'b_2', side: 'auto' },
          label: 'has',
          labelAt: 0.3,
        },
        ...{ dash: 'dashDot', opacity: 0.5, labelFill: '#ffec99', fromHead: 'bars', toHead: 'zeroOrMany' },
      },
    ],
  },
  'a drawn shape': {
    it: styled('rect', {
      outline: 'M0 10000C0 4000 3000 0 5000 0L10000 10000ZM4000 8000L6000 8000L5000 5000Z',
      fill: '#4a7d3c',
    }),
  },
  'a kanban': {
    it: { ...kanban, ...styled('rounded') },
    others: [
      { ...column('b_2', 16, 'To do'), parent: 'b_1' },
      { ...column('b_3', 292, 'Doing'), parent: 'b_1' },
      { ...column('b_4', 568, 'Done'), parent: 'b_1' },
      secondCard,
    ],
  },
  'a column': {
    it: { ...column('b_1', 568, 'Doing'), ...styled('rounded') },
    others: [{ ...kanban, width: 860 }, ...twoColumns.slice(1), { ...secondCard, y: 44, parent: 'b_1' }],
  },
  swimlanes: {
    it: { ...pool, ...styled('section') },
    others: [lane('b_2', 0, 'Sales', 'b_1'), lane('b_3', 160, 'Store', 'b_1'), inLane],
  },
  'a swimlane': {
    it: { ...down('b_1', 200, 'Sales'), ...styled('rect') },
    others: [
      { ...pool, id: 'b_4' },
      down('b_2', 0, 'Customer'),
      down('b_3', 400, 'Store'),
      { ...inLane, x: 20, y: 60 },
    ],
  },
  'a card in a kanban': {
    it: { ...inColumn, y: 44, card: { due: '2026-07-01', description: 'All of Q3' }, height: 62 },
    others: [...twoColumns, { ...secondCard, y: 116 }],
  },
  'a card on its own': { it: { ...styled('rounded'), height: 90, card: { status: 'Doing', person: 'Ana' } } },
  'a tagged frame': {
    it: {
      ...styled('rounded'),
      tags: [
        { name: 'Draft', colour: '#ffc9b0' },
        { name: 'Q3', colour: '#bfe8d0' },
      ],
    },
  },
  'a described frame with values of programs': {
    it: {
      ...styled('rounded'),
      alt: 'The plan for Q3',
      data: [
        { name: 'owner', value: 'ops' },
        { name: 'ticket', value: 'SHOP-41' },
      ],
    },
  },
  'a frame with reactions': {
    it: { ...styled('note'), reactions: [{ emoji: '👍', by: 'u_2', byName: 'Bob' }] },
  },
  'a locked frame': { it: { ...styled('rounded'), locked: true } },
  'a frame in a locked one': { it: { ...styled('note'), parent: 'b_5' }, others: [{ id: 'b_5', locked: true }] },
  'a hidden frame': { it: { ...styled('rounded'), hidden: true } },
  'a turned frame': { it: styled('ellipse', { degrees: 30, dash: 'dashed', opacity: 0.5 }) },
  'a flipped frame': { it: styled('callout', { degrees: 20, flipX: true, flipY: true }) },
  'a flipped picture': { it: { ...styled('rect', { flipX: true }), artwork: dot, width: 120, height: 120 } },
  'a flipped stroke': { it: { ...styled('rect', { flipY: true }), artwork: ink } },
  'a frame in a group': { it: { ...styled('rounded'), group: 'g_1' }, others: [{ id: 'b_2', group: 'g_1' }] },
  'a frame in a section': {
    it: { ...styled('note'), parent: 'b_5', x: 20, y: 40 },
    others: [{ id: 'b_5', ...styled('section'), width: 400, height: 300 }],
  },
  'a slide': {
    it: { ...styled('section'), slide: 1, speakerNotes: 'Start with Q3', staged: true },
    others: [{ id: 'b_2', slide: 2 }],
  },
  'a frame with a comment': { it: styled('rounded'), comments: [comment] },
  'a frame that cuts off what sticks out': {
    it: { ...styled('rect'), clip: true },
    others: [note('b_6', { parent: 'b_1', x: 180 })],
  },
} as const satisfies Readonly<Record<string, Kind>>

/** Every kind of frame that people meet, and every shape that a frame can have. */
export const kinds: readonly (readonly [name: string, kind: Kind])[] = Object.entries(own)
export const shapes: readonly (readonly [name: string, kind: Kind])[] = presets.map((preset) => [
  `the shape ${preset}`,
  { it: styled(preset) },
])

/** A saved board with this frame, four neighbours, two lines and a comment. */
export function boardWith({ it, others = [], edges = [], comments }: Kind) {
  const plain = { parent: null, y: 0, width: 200, height: 120, label: 'Q3 plan', clip: false, locked: false }
  const given = [{ ...it, id: 'b_1' }, ...others],
    frames = ['b_1', 'b_2', 'b_3', 'b_4', 'b_5'].flatMap((id, at) =>
      given.some((one) => one.id === id) ? [] : [{ ...plain, ...styled('rounded'), id, x: at * 240 }],
    )
  const line = (id: string, from: string, to: string) => ({
    ...{ id, from: { id: from, side: 'auto' }, to: { id: to, side: 'auto' }, label: 'Q3' },
  })
  return {
    version: 1,
    title: 'Board',
    frames: [...given.map((one) => ({ ...plain, x: Number(one.id.slice(2)) * 240 - 240, ...one })), ...frames],
    edges: [...edges, line('e_1', 'b_1', 'b_2'), line('e_2', 'b_2', 'b_3')].filter(
      (edge, at, all) => all.findIndex((one) => one['id'] === edge['id']) === at,
    ),
    comments: comments ?? [{ ...comment, at: 'b_3' }],
  }
}
