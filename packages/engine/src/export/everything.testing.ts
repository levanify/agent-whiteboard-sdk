import { crc32, deflateSync } from 'node:zlib'
import { type BoardEdit, boards, isRefusal, type RawEdit } from '../index.ts'
import { heads } from '../model/connector.ts'
import { isScattered, isSingle, plotKind } from '../model/matrix.ts'
import { presets, shapeKinds } from '../model/shape.ts'
import { fontNames } from '../model/style.ts'

/** A picture that shows it when it is turned, flipped or cut off: a sun at the top right over a hill. */
export function photo(across = 240, down = 160): Uint8Array {
  const rows = Buffer.alloc((across * 3 + 1) * down)
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      const isSun = Math.hypot(x - across * 0.8, y - down * 0.25) < down * 0.14,
        isHill = y > down * (0.65 + 0.18 * Math.sin((x / across) * 6))
      rows.set(
        isSun ? [255, 214, 64] : isHill ? [46, 110 + (60 * x) / across, 74] : [120 + (90 * y) / down, 190, 235],
        y * (across * 3 + 1) + 1 + x * 3,
      )
    }
  const part = (name: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(name), data]),
      [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const size = Buffer.alloc(13)
  size.writeUInt32BE(across)
  size.writeUInt32BE(down, 4)
  size.set([8, 2], 8)
  return Buffer.concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10),
    ...[part('IHDR', size), part('IDAT', deflateSync(rows)), part('IEND', new Uint8Array())],
  ])
}

type More = Readonly<Record<string, unknown>>
type Box = readonly [x: number, y: number, width: number, height: number]
const wide = 1080,
  high = 640
/** Where the sections stand: three in a row, with room between them. */
const placeOf = (nth: number) => ({ x: (nth % 3) * 1160, y: Math.floor(nth / 3) * 760 })

/**
 * The edits that make a board with one of everything that a board can show, a batch for each part of it. The whole board
 * has a section for each part, so that it can be looked at piece by piece.
 */
export function everythingEdits(): readonly (readonly RawEdit[])[] {
  let sections = 0
  const section = (id: string, label: string, make: (at: ReturnType<typeof tools>) => readonly RawEdit[]) => {
    const { x, y } = placeOf(sections++)
    return [
      { edit: 'addFrame', id, x, y, width: wide, height: high, label, clip: true },
      { edit: 'restyleFrames', ids: [id], set: { preset: 'section', fill: '#ffffff' } },
      ...make(tools(id, x, y)),
    ]
  }
  const tools = (section: string, left: number, top: number) => {
    const inside = (id: string): RawEdit => ({ edit: 'reparentFrame', id, parent: section })
    return {
      inside,
      x: (x: number) => left + x,
      y: (y: number) => top + y,
      put: (id: string, [x, y, width, height]: Box, label: string, set?: More): readonly RawEdit[] => [
        { edit: 'addFrame', id, x: left + x, y: top + y, width, height, label, clip: false },
        ...(set === undefined ? [] : [{ edit: 'restyleFrames', ids: [id], set }]),
        inside(id),
      ],
    }
  }
  const shapes = section('b_shapes', 'Shapes 形状', ({ put }) =>
    presets
      .filter((one) => one !== 'section')
      .flatMap((preset, at) =>
        put(
          `b_shape${at}`,
          [24 + (at % 9) * 116, 24 + Math.floor(at / 9) * 102, 96, 76],
          shapeKinds[preset].says.split(' ').slice(0, 2).join(' '),
          { preset, size: 12, ...(at % 2 === 0 ? { fill: '#e3eef7' } : {}) },
        ),
      ),
  )
  const words = section('b_words', 'Words 文字 🎉', ({ put, x, y, inside }) => [
    ...put('b_cjk', [24, 24, 200, 90], '中文 日本語 한국어 தமிழ்', { preset: 'rect', fill: '#e3eef7', size: 18 }),
    ...put('b_emoji', [244, 24, 200, 90], 'Emoji 😀👩‍💻🇸🇬👍🏽 ❤️', { preset: 'rounded', size: 18 }),
    ...put('b_bullets', [464, 24, 210, 110], 'Ship Q3 today\nSecond item that wraps onto a line\nThird', {
      ...{ preset: 'text', fill: 'none', list: 'bullets', align: 'left', size: 15 },
    }),
    {
      edit: 'writeFrame',
      id: 'b_bullets',
      runs: [
        { text: 'Ship Q3 ' },
        { text: 'today', bold: true, colour: '#c22f2f', link: 'https://example.com/plan' },
        { text: '\nSecond item that wraps onto a line\nThird' },
      ],
    },
    ...put('b_numbers', [694, 24, 170, 110], 'One\nTwo\nThree', {
      ...{ preset: 'rect', list: 'numbers', align: 'left', verticalAlign: 'top', italic: true },
    }),
    ...put('b_low', [884, 24, 170, 110], 'Bottom right', {
      ...{ preset: 'rect', align: 'right', verticalAlign: 'bottom', borderWidth: 4, borderColour: '#c0392b' },
    }),
    ...fontNames.flatMap((font, at) =>
      put(`b_font${at}`, [24 + at * 174, 150, 160, 50], font, { preset: 'text', fill: 'none', font, size: 16 }),
    ),
    ...put('b_marked', [24, 214, 250, 50], 'Struck & bold <b>', {
      ...{ preset: 'text', fill: 'none', strike: true, underline: true, bold: true, colour: '#7a5af8' },
    }),
    ...put('b_code', [24, 280, 260, 120], 'def add(a, b):\n\treturn a + b  # 加法', {
      preset: 'code',
      language: 'python',
    }),
    ...put('b_sticky', [304, 230, 170, 170], 'A note with tags', { preset: 'note' }),
    { edit: 'reactToFrame', id: 'b_sticky', emoji: '👍', on: true },
    { edit: 'reactToFrame', id: 'b_sticky', emoji: '❤️', on: true },
    {
      edit: 'tagFrames',
      ids: ['b_sticky'],
      add: [
        { name: 'Risk', colour: '#ffc9b0' },
        { name: '风险', colour: '#bfe8d0' },
      ],
    },
    ...put('b_linked', [500, 230, 160, 70], 'Linked', { preset: 'rounded' }),
    { edit: 'linkFrame', id: 'b_linked', link: 'https://example.com/a?b=1&c=(2)' },
    { edit: 'addFormula', id: 'b_formula', source: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', x: x(690), y: y(225) },
    inside('b_formula'),
    ...put('b_faint', [500, 330, 160, 70], 'Half there', {
      preset: 'ellipse',
      opacity: 0.5,
      dash: 'dashed',
      fill: '#bfe8d0',
    }),
    ...put('b_dots', [690, 330, 160, 70], 'Dotted', { preset: 'rounded', dash: 'dotted', borderWidth: 3 }),
    ...put('b_bare', [880, 330, 160, 70], 'No border', { preset: 'rect', dash: 'none', fill: '#ffe27a' }),
    ...put('b_turned', [40, 450, 170, 90], 'Turned 30°', { preset: 'hexagon', degrees: 30, fill: '#bfe8d0' }),
    ...put('b_flipped', [260, 450, 190, 100], 'Flipped both ways', {
      ...{ preset: 'callout', degrees: 20, flipX: true, flipY: true, fill: '#ffe27a' },
    }),
    ...put('b_drawn', [500, 440, 140, 110], 'Drawn', {
      preset: 'rect',
      outline: 'M0 10000C0 4000 3000 0 5000 0L10000 10000ZM4000 9500L6000 9500L5000 7500Z',
      ...{ fill: '#8fc27f', borderColour: '#c00000', borderWidth: 3 },
    }),
    ...put('b_mirrored', [690, 440, 140, 110], 'Mirrored', {
      ...{ preset: 'rect', outline: 'M0 10000L0 0L10000 10000Z', fill: '#ffc9b0', flipX: true, degrees: 15 },
    }),
    ...put('b_cuts', [880, 440, 120, 100], 'Cuts off', { preset: 'rect', fill: '#e3eef7' }),
    { edit: 'addFrame', id: 'b_sticksOut', x: x(940), y: y(490), width: 130, height: 60, label: 'Out', clip: false },
    { edit: 'reparentFrame', id: 'b_sticksOut', parent: 'b_cuts' },
    ...put('b_locked', [24, 570, 200, 44], 'Locked', { preset: 'rounded' }),
    { edit: 'lockFrame', id: 'b_locked', locked: true },
    ...put('b_hidden', [250, 570, 200, 44], 'HIDDEN SECRET', { preset: 'rounded' }),
    { edit: 'hideFrame', id: 'b_hidden', hidden: true },
    { edit: 'groupFrame', id: 'b_bare', group: 'g_1' },
    { edit: 'groupFrame', id: 'b_dots', group: 'g_1' },
    { edit: 'addComment', at: 'b_dots/0.25/0.5', text: 'Is this right?' },
  ])
  const numbers = {
    columns: [
      { id: 'c_1', label: 'City 城市', width: 120 },
      { id: 'c_2', label: 'Orders', width: 80 },
      { id: 'c_3', label: 'Returns', width: 80 },
      { id: 'c_4', label: 'Sum', width: 90 },
    ],
    rows: [
      { id: 'r_1', height: 28, cells: ['Oslo', 1200, 300, '=B1-C1'] },
      { id: 'r_2', height: 28, cells: ['東京', 2050, 140, '=B2-C2'] },
      { id: 'r_3', height: 28, cells: ['São Paulo', 700.5, 90, '=B3-C3'] },
      { id: 'r_4', height: 28, cells: ['All', '=SUM(B1:B3)', null, '=SUM(D1:D3)'] },
    ],
  }
  const cell = (row: number, column: number) => ({ row: `r_${row}`, column: `c_${column}` })
  const tables = section('b_tables', 'Tables and plans', ({ put, x, y, inside }) => [
    ...put('b_sums', [24, 24, 370, 140], 'Orders'),
    { edit: 'setBoardTable', id: 'b_sums', ...numbers },
    { edit: 'mergeBoardCells', id: 'b_sums', from: cell(4, 2), to: cell(4, 3) },
    { edit: 'styleBoardCells', id: 'b_sums', from: cell(4, 1), to: cell(4, 4), fill: '#ffe27a', bold: true },
    ...put('b_own', [430, 24, 370, 140], 'Own colours', {
      accent: '#7a3fb0',
      fill: '#f7f0ff',
      borderColour: '#7a3fb0',
    }),
    { edit: 'setBoardTable', id: 'b_own', ...numbers },
    { edit: 'styleBoardCells', id: 'b_own', from: cell(1, 1), to: cell(4, 1), align: 'center' },
    {
      ...{ edit: 'styleBoardCells', id: 'b_own', from: cell(1, 2), to: cell(2, 3), borders: 'outer', vertical: 'top' },
      ...{ borderColour: '#c00000', colour: '#7a3fb0', italic: true, underline: true },
    },
    { edit: 'setBoardTable', id: 'b_own', headingColumn: true, footer: true, stripes: true },
    { edit: 'filterBoardTable', id: 'b_own', column: 'c_2', test: 'larger', value: 1000 },
    ...put('b_bareTable', [830, 24, 220, 84], 'No headings'),
    {
      edit: 'setBoardTable',
      id: 'b_bareTable',
      columns: [
        { id: 'c_1', label: 'A', width: 110 },
        { id: 'c_2', label: 'B', width: 110 },
      ],
      rows: [
        { id: 'r_1', height: 28, cells: ['Long words that need a second line', 1] },
        { id: 'r_2', height: 28, cells: [null, '=B1/0'] },
      ],
    },
    { edit: 'showBoardHeading', id: 'b_bareTable', shown: false },
    ...put('b_plotted', [24, 440, 300, 180], 'A table as a chart'),
    { edit: 'setBoardTable', id: 'b_plotted', ...numbers },
    { edit: 'plotBoardTable', id: 'b_plotted', kind: 'column', labels: 'c_1', values: 'c_2' },
    ...put('b_plan', [24, 220, 620, 200], 'Plan 计划'),
    {
      edit: 'setCalendar',
      id: 'b_plan',
      calendar: {
        kind: 'standalone',
        tasks: [
          { id: 'r_1', label: 'Build 建造', start: '2026-07-01', end: '2026-07-03', lane: 0 },
          { id: 'r_2', label: 'Test', start: '2026-07-04', end: '2026-07-07', lane: 1 },
          { id: 'r_3', label: 'Launch', start: '2026-07-08', end: '2026-07-08', lane: 2 },
        ],
        links: [
          { from: 'r_1', to: 'r_2', lag: 0 },
          { from: 'r_2', to: 'r_3', lag: 0 },
        ],
      },
    },
    { edit: 'addCard', id: 'b_alone', title: 'A card by itself', x: x(690), y: y(220), status: 'Doing', person: 'Ana' },
    inside('b_alone'),
    {
      edit: 'addCard',
      id: 'b_full',
      title: 'All a card can have',
      x: x(690),
      y: y(330),
      description: 'A longer text about it, over two lines',
      due: '2026-07-03',
      person: '李',
      tags: ['Risk', 'docs'],
    },
    inside('b_full'),
  ])
  const charts = section('b_charts', 'Charts', ({ x, y, inside }) =>
    plotKind.literals.flatMap((kind, at) => {
      const id = `b_chart${at}`,
        labels = isScattered(kind) ? 'c_2' : 'c_1',
        values = isSingle(kind) ? ['c_2'] : isScattered(kind) ? ['c_3'] : ['c_2', 'c_3']
      return [
        {
          ...{ edit: 'addChart', id, table: 'b_sums', kind, labels, values, width: 250, height: 195 },
          ...{ x: x(20 + (at % 4) * 264), y: y(20 + Math.floor(at / 4) * 205), title: `${kind} 图` },
          ...(kind === 'line' ? { xTitle: 'City', yTitle: 'Orders', format: 'compact' } : {}),
          ...(kind === 'column' ? { lines: ['c_3'], rightTitle: 'Returns 退', numbers: true } : {}),
          ...(kind === 'bubble' ? { sizes: 'c_4' } : {}),
          ...(kind === 'area' ? { stack: 'percent', colours: [{ column: 'c_2', colour: '#7a3fb0' }] } : {}),
          ...(kind === 'bar' ? { prefix: '$', stack: 'normal' } : {}),
        },
        inside(id),
      ]
    }),
  )
  const lines = section('b_lines', 'Lines', ({ put, x, y, inside }) => {
    const free = (id: string, from: readonly [number, number], to: readonly [number, number], more: More): RawEdit => ({
      ...{ edit: 'connectFrames', id, from: { x: x(from[0]), y: y(from[1]) }, to: { x: x(to[0]), y: y(to[1]) } },
      ...more,
    })
    return [
      ...put('b_ask', [24, 60, 130, 70], 'Ask 问', { preset: 'rounded', fill: '#e3eef7' }),
      ...put('b_decide', [440, 60, 130, 70], 'Decide?', { preset: 'diamond', fill: '#ffe27a' }),
      ...put('b_do', [900, 60, 130, 70], 'Do', { preset: 'ellipse', fill: '#bfe8d0' }),
      ...put('b_stop', [440, 300, 130, 70], 'Stop', { preset: 'terminator' }),
      {
        ...{
          edit: 'connectFrames',
          id: 'e_1',
          from: { id: 'b_ask', side: 'right' },
          to: { id: 'b_decide', side: 'left' },
        },
        ...{ label: 'middle', flow: 'medium', toHead: 'triangle', fromHead: 'circle' },
        moreLabels: [
          { text: 'start 开始', at: 0.15 },
          { text: 'end', at: 0.85 },
        ],
      },
      {
        ...{
          edit: 'connectFrames',
          id: 'e_2',
          from: { id: 'b_decide', side: 'right' },
          to: { id: 'b_do', side: 'left' },
        },
        ...{ line: 'curved', label: 'yes', colour: '#22aa44', width: 4, dash: 'dashed', toHead: 'arrow', flow: 'fast' },
      },
      {
        ...{
          edit: 'connectFrames',
          id: 'e_3',
          from: { id: 'b_decide', side: 'bottom' },
          to: { id: 'b_stop', side: 'top' },
        },
        ...{
          line: 'straight',
          label: 'no',
          labelColour: '#c22f2f',
          labelSize: 18,
          toHead: 'diamondOpen',
          flow: 'slow',
        },
      },
      {
        ...{
          edit: 'connectFrames',
          id: 'e_4',
          from: { id: 'b_stop', side: 'left' },
          to: { id: 'b_ask', side: 'bottom' },
        },
        ...{ line: 'elbow', toHead: 'triangleOpen', dash: 'dotted', width: 3, colour: '#7a5af8', label: 'back' },
      },
      free('e_5', [640, 240], [1000, 380], {
        ...{ line: 'curved', toHead: 'bar', fromHead: 'circleOpen', label: 'free' },
        bends: [
          { x: x(720), y: y(380) },
          { x: x(860), y: y(230) },
        ],
      }),
      ...heads.map((toHead, at) =>
        free(
          `e_h${at}`,
          [24 + (at % 5) * 210, 420 + Math.floor(at / 5) * 40],
          [190 + (at % 5) * 210, 420 + Math.floor(at / 5) * 40],
          {
            ...{ line: 'straight', toHead, fromHead: heads.at(-1 - at), width: 1 + (at % 3) },
          },
        ),
      ),
      {
        ...{ edit: 'drawStroke', id: 'b_pen', colour: '#1f5eff', width: 6, smooth: true },
        samples: Array.from({ length: 40 }, (_, at) => ({
          ...{ x: x(40 + at * 9), y: y(560 + Math.sin(at / 3) * 28) },
          pressure: 0.3 + 0.7 * Math.abs(Math.sin(at / 4)),
        })),
      },
      inside('b_pen'),
      ...put('b_underlined', [560, 530, 260, 60], 'Highlighted words', { preset: 'text', fill: 'none', size: 20 }),
      {
        ...{ edit: 'drawStroke', id: 'b_marker', colour: '#ffdd00', width: 24, highlighter: true },
        samples: [
          { x: x(600), y: y(560), pressure: 1 },
          { x: x(780), y: y(560), pressure: 1 },
        ],
      },
      inside('b_marker'),
    ]
  })
  const pictures = section('b_pictures', 'Pictures and links', ({ x, y, inside }) => {
    const picture = (id: string, across: number, down: number, set?: More, look?: More): readonly RawEdit[] => [
      { edit: 'insertPicture', id, upload: 'a', x: x(across), y: y(down), width: 200, label: id.slice(2) },
      ...(set === undefined ? [] : [{ edit: 'setPicture', id, ...set }]),
      ...(look === undefined ? [] : [{ edit: 'restyleFrames', ids: [id], set: look }]),
      inside(id),
    ]
    const crop = { x: 100, y: 10, width: 130, height: 90 }
    return [
      ...picture('b_photo', 24, 30, { alt: 'A hill under the sun' }),
      ...picture('b_cropped', 260, 30, { crop, corner: 30, border: { colour: '#c0392b', width: 6 } }),
      ...picture('b_turnedPhoto', 560, 60, undefined, { degrees: 25 }),
      ...picture('b_flippedPhoto', 830, 30, undefined, { flipX: true }),
      ...picture('b_allPhoto', 60, 260, { crop }, { flipX: true, flipY: true, degrees: -20, opacity: 0.6 }),
      {
        edit: 'insertLink',
        id: 'b_card1',
        address: 'https://example.com/plan',
        title: 'The plan 计划',
        x: x(340),
        y: y(260),
      },
      inside('b_card1'),
      {
        edit: 'insertLink',
        id: 'b_card2',
        address: 'https://www.youtube.com/watch?v=abcdefghijk',
        title: 'Film',
        x: x(340),
        y: y(350),
        width: 380,
        height: 260,
      },
      inside('b_card2'),
    ]
  })
  const kanban = (({ x, y }): readonly RawEdit[] => [
    {
      ...{ edit: 'addKanban', id: 'b_kanban', x, y, title: 'Launch 上线' },
      columns: ['b_todo', 'b_doing', 'b_done'].map((id, at) => ({ id, title: ['To do', 'Doing 进行中', 'Done'][at] })),
    },
    {
      edit: 'addCard',
      id: 'b_k1',
      column: 'b_todo',
      title: 'Write the release notes ✍️',
      person: 'Ana',
      due: '2026-07-03',
      tags: ['docs'],
    },
    { edit: 'addCard', id: 'b_k2', column: 'b_todo', title: 'Ask for a quote' },
    { edit: 'addCard', id: 'b_k3', column: 'b_doing', title: '修复错误', description: 'All of Q3', person: '李' },
  ])(placeOf(sections++))
  const lanes = (['across', 'down'] as const).map((direction, nth): readonly RawEdit[] => {
    const { x, y } = placeOf(sections++),
      isAcross = direction === 'across',
      name = (what: string) => `b_${what}${nth}`
    const step = (what: string, lane: string, along: number, across: number, label: string): readonly RawEdit[] => [
      {
        ...{ edit: 'addFrame', id: name(what), width: 130, height: 60, label, clip: false },
        ...{ x: x + (isAcross ? along : across), y: y + (isAcross ? across : along) },
      },
      { edit: 'restyleFrames', ids: [name(what)], set: { preset: 'rounded', fill: '#e3eef7' } },
      { edit: 'reparentFrame', id: name(what), parent: name(lane) },
    ]
    const line = (from: string, to: string, label: string): RawEdit => ({
      ...{ edit: 'connectFrames', id: `e_${from}${nth}`, label },
      ...{ from: { id: name(from), side: 'auto' }, to: { id: name(to), side: 'auto' } },
    })
    return [
      {
        ...{ edit: 'addSwimlanes', id: name('pool'), x, y, title: `Orders ${direction}`, direction, length: 620 },
        lanes: ['customer', 'sales', 'store'].map((id) => ({ id: name(id), title: `${id} 部门` })),
      },
      ...step('order', 'customer', 160, 50, 'Order'),
      ...step('check', 'sales', 300, 210, 'Check'),
      ...step('send', 'store', 460, 370, 'Send'),
      ...[line('order', 'check', 'new'), line('check', 'send', 'ok'), line('send', 'order', 'done')],
    ]
  })
  const mind = (({ x, y }): readonly RawEdit[] => [
    { edit: 'addFrame', id: 'b_mind', x, y: y + 120, width: 180, height: 80, label: 'Launch 🚀', clip: false },
    ...[
      ['n_1', null, 0, 'Product 产品'],
      ['n_2', null, 1, 'People'],
      ['n_3', 'n_1', 0, 'Price'],
      ['n_4', 'n_1', 1, 'A longer name of a branch'],
      ['n_5', 'n_4', 0, 'Deep'],
      ['n_6', 'n_2', 0, 'Hiring'],
    ].map(([branch, parent, position, label]) => ({
      edit: 'addBranch',
      id: 'b_mind',
      branch,
      parent,
      position,
      label,
    })),
  ])(placeOf(sections++))
  const [first, second, third] = [placeOf(sections++), placeOf(sections++), placeOf(sections++)]
  const diagrams: readonly RawEdit[] = [
    {
      ...{ edit: 'insertDiagram', kind: 'class', ...first },
      participants: [
        { key: 'a', label: 'Account 帐户', members: ['+id: string', '+close()'] },
        { key: 's', label: 'Savings' },
        { key: 'o', label: 'Owner', members: ['+name'] },
        { key: 'k', label: 'Card' },
      ],
      relations: [
        { from: 's', to: 'a', kind: 'inheritance', label: '' },
        { from: 'a', to: 'o', kind: 'association', label: 'belongs to' },
        { from: 'a', to: 'k', kind: 'composition', label: 'has', counts: { from: '1', to: '*' } },
      ],
    },
    {
      ...{ edit: 'insertDiagram', kind: 'er', ...second },
      participants: [
        { key: 'c', label: 'CUSTOMER', members: ['string name PK'] },
        { key: 'r', label: 'ORDER' },
        { key: 'l', label: 'LINE' },
      ],
      relations: [
        { from: 'c', to: 'r', kind: 'er', start: 'one', end: 'zeroOrMany', label: 'places' },
        { from: 'r', to: 'l', kind: 'er', start: 'one', end: 'oneOrMany', label: 'has', dash: 'dashed' },
      ],
    },
    {
      ...{ edit: 'insertDiagram', kind: 'sequence', x: second.x, y: second.y + 340 },
      participants: [
        { key: 'u', label: 'User' },
        { key: 's', label: 'Server 服务器' },
      ],
      relations: [
        { from: 'u', to: 's', kind: 'message', label: 'Ask' },
        { from: 's', to: 'u', kind: 'message', label: 'Answer', dash: 'dashed' },
      ],
    },
    {
      ...{ edit: 'importFlow', ...third },
      source: 'flowchart TD; A([Start 开始]) --> B{Ready?}; B -->|yes| C[Publish]; B -->|no| A',
    },
  ]
  const slides = ['b_shapes', 'b_words', 'b_tables', 'b_charts', 'b_lines', 'b_pictures']
  return [
    ...[shapes, words, tables, charts, lines, pictures, kanban, ...lanes, mind, diagrams],
    [
      { edit: 'arrangeSlides', slides },
      { edit: 'growFrame', id: 'b_charts', grows: true },
      { edit: 'describeFrame', id: 'b_plan', alt: 'Build, then test, then launch' },
      { edit: 'setFrameData', id: 'b_k1', data: { ticket: 'SHOP-1' } },
      { edit: 'setMindMap', id: 'b_mind', line: 'curved' },
      { edit: 'styleConnectors', ids: ['e_4'], dash: 'dashDot', opacity: 0.5, labelFill: '#ffe27a' },
      { edit: 'setBackground', colour: '#f4f6f8', pattern: 'dots' },
      { edit: 'setSlide', id: 'b_words', notes: 'Say hello 你好\nThen begin', staged: true },
    ],
  ]
}

export type Dress = 'usual' | 'ocean' | 'contrast' | 'own'
export const dresses: readonly Dress[] = ['usual', 'ocean', 'contrast', 'own']
const themeOf = (dress: Dress) =>
  dress === 'own'
    ? {
        ...{ name: 'Night market', text: '#3a0f2c', shape: '#ffd9a8', paper: '#fff6ea', note: '#ffc2d1' },
        ...{ line: '#a03050', font: 'Cambria' },
      }
    : dress

/** The board with everything on it, in the colours that people choose for it afterwards. */
export function everything(dress: Dress = 'usual') {
  let id = 0
  const session = boards.create('Everything 全部 🎉', {
    context: () => ({
      ids: { next: () => `n${++id}` },
      author: 'u_1',
      now: '2026-07-01T00:00:00Z',
      upload: () => photo(),
    }),
  })
  const batches = [...everythingEdits(), ...(dress === 'usual' ? [] : [[{ edit: 'setTheme', theme: themeOf(dress) }]])]
  for (const batch of batches) {
    const done = session.edit(batch as readonly BoardEdit[])
    if (isRefusal(done)) throw new Error(done.message)
  }
  const { reader } = session
  if (reader === undefined) throw new Error('No board')
  return reader
}
