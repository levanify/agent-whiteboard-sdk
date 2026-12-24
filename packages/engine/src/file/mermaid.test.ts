import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { boards, checkBoard, mermaidFault, mermaidLeftOut, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))

function host() {
  let next = 0
  return {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  }
}
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
/** What a text draws, after checking that one undo takes all of it away. */
function drawn(source: string, edit: 'importDiagram' | 'importFlow' = 'importDiagram') {
  const session = boards.create('Mermaid', host()),
    before = session.save()
  value(session.edit([{ edit, x: 0, y: 0, source }]))
  const frames = scene(session.reader),
    edges = [...(session.reader?.edges.values() ?? [])],
    saved = value(session.save()),
    faults = session.reader === undefined ? [] : checkBoard(session.reader, fonts).map(({ says }) => says)
  expect(value(boards.open(saved, host())).save()).toEqual(saved)
  value(session.undo())
  expect(session.save()).toEqual(before)
  const nameOf = (end: (typeof edges)[number]['from']) =>
    'id' in end ? frames.find(({ id }) => id === end.id)?.label.split('\n')[0] : undefined
  return {
    ...{ frames, faults },
    arrows: edges.map(({ id: _id, from, to, ...rest }) => ({ ...rest, ends: [nameOf(from), nameOf(to)] })),
    ends: edges.map(({ from, to }) => `${nameOf(from)} > ${nameOf(to)}`),
    frame: (label: string) => frames.find((one) => one.label === label) ?? expect.fail(`No ${label}`),
    parent: (label: string) => {
      const id = frames.find((one) => one.label === label)?.parent
      return frames.find((one) => one.id === id)?.label
    },
  }
}
const refused = (source: string) =>
  boards.create('Mermaid', host()).edit([{ edit: 'importDiagram', x: 0, y: 0, source }])

test('draws subgraphs as sections, one inside another, with their titles and directions, and lines between them', () => {
  const { frame, parent, ends, frames, faults } = drawn(`flowchart TD
    A[Order] --> shop
    subgraph shop [The shop]
      direction LR
      B[Pick] --> C[Pack]
      subgraph back["Back room"]
        direction TB
        D[Count] --> E[Label]
      end
      C --> back
    end
    subgraph "Later on"
      F[Ship]
    end
    shop --> F
    E --> G[Bill]
    G --> A`)
  // The arrow back goes round the shop, and not along the arrows through it.
  expect(faults).toEqual([])
  expect(frames.filter(({ style }) => style?.preset === 'section').map(({ label }) => label)).toEqual([
    ...['The shop', 'Back room', 'Later on'],
  ])
  expect(['Pick', 'Pack', 'Back room', 'Count', 'Label', 'Ship', 'Order', 'Bill'].map(parent)).toEqual([
    ...['The shop', 'The shop', 'The shop', 'Back room', 'Back room', 'Later on', undefined, undefined],
  ])
  expect(ends).toEqual([
    ...[
      'Order > The shop',
      'Pick > Pack',
      'Count > Label',
      'Pack > Back room',
      'The shop > Ship',
      'Label > Bill',
      'Bill > Order',
    ],
  ])
  // The outer one goes down, the shop to the right and the back room down again.
  expect(frame('The shop').y).toBeGreaterThan(frame('Order').y + frame('Order').height)
  expect(frame('Pack').x).toBeGreaterThan(frame('Pick').x + frame('Pick').width)
  expect(frame('Label').y).toBeGreaterThan(frame('Count').y + frame('Count').height)
  for (const [inner, outer] of [
    ['Back room', 'The shop'],
    ['Pick', 'The shop'],
    ['Label', 'Back room'],
  ] as const) {
    const a = frame(inner),
      b = frame(outer)
    expect(a.x).toBeGreaterThan(b.x)
    expect(a.y).toBeGreaterThan(b.y)
    expect(a.x + a.width).toBeLessThan(b.x + b.width)
    expect(a.y + a.height).toBeLessThan(b.y + b.height)
  }
})

test('reads what people paste every day: &, chains, every shape and arrow, entities, comments and settings', () => {
  const { frames, arrows, ends } = drawn(
    `---
title: "How it goes"
config:
  theme: forest
---
%%{init: {'theme': 'dark'}}%%
flowchart LR
  %% a comment; with a semicolon
  a1["Say #quot;hi#quot; &amp; go<br/>on (now)"] & b.2(["\`**Bold** words\`"]) --> c-3{{Both}} & d(((Ring)));
  c-3 --o e[/In/] --x f[\\Out\\] <--> g[/Up\\] ==>|"why not"| h[\\Down/] -. perhaps .-> i>Flag]
  i -- "a; b" --- j@{ shape: cyl, label: "Kept here" } ~~~ k
  Überprüfung --> k`,
    'importFlow',
  )
  expect(frames.map(({ label, style }) => [label, style?.preset])).toEqual([
    ['How it goes', 'text'],
    ['Say "hi" & go\non (now)', 'rect'],
    ['Bold words', 'terminator'],
    ['Both', 'hexagon'],
    ['Ring', 'ellipse'],
    ['In', 'parallelogram'],
    ['Out', 'parallelogram'],
    ['Up', 'trapezoid'],
    ['Down', 'manualOperation'],
    ['Flag', 'step'],
    ['Kept here', 'cylinder'],
    ['k', 'rect'],
    ['Überprüfung', 'rect'],
  ])
  expect(frames[2]?.runs).toEqual([{ text: 'Bold', bold: true }, { text: ' words' }])
  expect(ends.slice(0, 4)).toEqual([
    ...['Say "hi" & go > Both', 'Say "hi" & go > Ring', 'Bold words > Both', 'Bold words > Ring'],
  ])
  expect(arrows.slice(4)).toMatchObject([
    { ends: ['Both', 'In'], toHead: 'circle' },
    { ends: ['In', 'Out'], toHead: 'bar' },
    { ends: ['Out', 'Up'], fromHead: 'triangle' },
    { ends: ['Up', 'Down'], label: 'why not', width: 4 },
    { ends: ['Down', 'Flag'], label: 'perhaps', dash: 'dashed' },
    { ends: ['Flag', 'Kept here'], label: 'a; b', toHead: 'none' },
    { ends: ['Überprüfung', 'k'] },
  ])
})

test('styles and links come along, and words stay readable on a dark fill', () => {
  const source = `flowchart TD
    A[Start]:::hot --> B[Read]
    B --> C[End]
    classDef hot fill:#f96,stroke:#333,stroke-width:4px,color:navy;
    classDef default fill:#222
    class B,C calm
    classDef calm font-weight:bold,rx:5px
    style C fill:rgb(255, 0, 0),stroke-dasharray: 5 5
    linkStyle 0 stroke:red,stroke-width:3px
    linkStyle default stroke:#00f
    click A "https://example.com/start" "Go there" _blank
    click B href "javascript:alert(1)"
    click C callback "Tip"`
  const { frame, arrows } = drawn(source)
  expect(frame('Start')).toMatchObject({
    style: { fill: '#ff9966', borderColour: '#333333', borderWidth: 4, colour: '#000080' },
    link: 'https://example.com/start',
  })
  expect(frame('Read')).toMatchObject({ style: { fill: '#222222', colour: '#ffffff', bold: true } })
  expect(frame('Read').link).toBeUndefined()
  expect(frame('End').style).toMatchObject({ fill: '#ff0000', dash: 'dashed' })
  expect(arrows).toMatchObject([{ colour: '#ff0000', width: 3 }, { colour: '#0000ff' }])
  expect(mermaidLeftOut(source)).toBe(
    'Drawn without these, which a board has no place for: The style rx:5px; A text that shows over a step; The link “javascript:alert(1)”, which is no web address; A click that runs a program.',
  )
})

test('says what of a text is not drawn, and nothing if all of it is', () => {
  expect(mermaidLeftOut('flowchart TD; A --> B')).toBeUndefined()
  expect(mermaidLeftOut('hello')).toBeUndefined()
  expect(mermaidFault('flowchart TD; A --> B')).toBeUndefined()
  expect(mermaidFault('hello')).toMatch(/^Start with flowchart TD/)
  expect(mermaidLeftOut('flowchart TD\nA --> A\nA@{ shape: bolt }\nclass A gone')).toBe(
    'Drawn without these, which a board has no place for: The arrow from “A” to itself; The shape bolt, drawn as a rectangle; The class “gone”, which has no classDef.',
  )
})

test('flowcharts also go up and to the left', () => {
  const up = drawn('flowchart BT; A --> B'),
    left = drawn('flowchart RL; A --> B; B --> A')
  expect(up.frame('B').y).toBeLessThan(up.frame('A').y)
  expect(left.frame('B').x).toBeLessThan(left.frame('A').x)
})

test('draws a sequence diagram from Mermaid text', () => {
  const { frames, arrows } = drawn(`sequenceDiagram
  autonumber
  activate Bob
  participant A as Ann Lee
  actor Bob
  A->>+Bob: Hello: how are you?
  Bob-->>-A: Fine
  Bob-)Mail Box: Later`)
  expect(frames.map(({ label, entity, height }) => [label, entity, height])).toEqual([
    ['Ann Lee', 'sequence', 188],
    ['Bob', 'sequence', 188],
    ['Mail Box', 'sequence', 188],
  ])
  expect(arrows).toMatchObject([
    { ends: ['Ann Lee', 'Bob'], label: 'Hello: how are you?', semantic: { kind: 'message', order: 0 } },
    { ends: ['Bob', 'Ann Lee'], label: 'Fine', dash: 'dashed', semantic: { order: 1 } },
    { ends: ['Bob', 'Mail Box'], label: 'Later', semantic: { order: 2 } },
  ])
})

test('draws boxes around the messages of a loop or a choice, and notes beside them', () => {
  const source = `sequenceDiagram
    participant W as Web
    participant order-api as API
    W->>order-api: Ask
    Note right of order-api: It thinks<br/>for a while
    loop Every minute
      W->>order-api: Ready?
      alt it is
        order-api-->>W: Yes
      else it is not
        order-api--xW: No
      end
    end
    W->>W: Show it
    rect rgb(0, 0, 0)
      W->>order-api: Thanks
    end
    opt never
    end`
  const { frame, frames, arrows, faults } = drawn(source)
  expect(faults).toEqual([])
  expect(arrows.map(({ label }) => label)).toEqual(['Ask', 'Ready?', 'Yes', 'No', 'Thanks'])
  expect(
    frames.filter(({ entity, style }) => entity === undefined && style?.fill === 'none').map(({ label }) => label),
  ).toEqual([...['loop Every minute', 'alt it is', 'else it is not']])
  const [loop, yes, no] = [frame('loop Every minute'), frame('alt it is'), frame('else it is not')]
  expect(yes.y).toBeGreaterThan(loop.y)
  expect(no.y).toBe(yes.y + yes.height)
  expect(no.y + no.height).toBe(loop.y + loop.height)
  expect(loop.x).toBeLessThan(yes.x)
  expect(loop.x + loop.width).toBeGreaterThanOrEqual(frame('API').x + frame('API').width)
  expect(frame('API\nIt thinks\nfor a while').y).toBeLessThan(frame('Web\nShow it').y)
  expect(mermaidLeftOut(source)).toBe(
    'Drawn without these, which a board has no place for: The cross at the end of a lost message; The arrow of a message to oneself, whose words stand beside the diagram; A coloured background; The box “opt never”, which has no messages in it.',
  )
})

test('class diagrams keep their notes, and say what else is not drawn', () => {
  const source = `classDiagram
    direction LR
    class Box~T~ { +List~T~ items }
    namespace Shop {
      class Till
    }
    Box~T~ --> Till:::big : fills
    Till --> Till : next
    note for Till "Never empty"
    note "All of it"
    style Till fill:#fff`
  const { frames, ends } = drawn(source)
  expect(frames.map(({ label }) => label)).toEqual(['Box<T>\n+List<T> items', 'Till', 'Never empty', 'All of it'])
  expect(ends).toEqual(['Box<T> > Till', 'Till > Never empty'])
  expect(mermaidLeftOut(source)).toContain('The direction; The box “Shop” around classes; A style of one box')
  expect(mermaidLeftOut(source)).toContain('The line from “Till” to itself')
})

test('draws states, states inside states, choices and notes', () => {
  const source = `---
title: Orders
---
stateDiagram-v2
  [*] --> New
  New --> Paid : pays
  state "Was given up" as Gone
  New --> Gone
  state Paid {
    direction LR
    [*] --> Packing
    state check <<choice>>
    Packing --> check
    check --> Sent : fits
    Sent --> [*]
  }
  Paid --> Paid : again
  Paid --> [*]
  note right of New : Waits for a day
  note left of Gone
    Ask why
    they left
  end note
  classDef bad fill:#f9c5d8
  class Gone bad`
  const { frame, frames, parent, ends, arrows } = drawn(source)
  expect(frame('Paid').style?.preset).toBe('section')
  expect(['Packing', 'Sent', 'New', 'Was given up'].map(parent)).toEqual(['Paid', 'Paid', undefined, undefined])
  expect(frame('Was given up').style?.fill).toBe('#f9c5d8')
  expect(frame('Sent').x).toBeGreaterThan(frame('Packing').x + frame('Packing').width)
  expect(frames.filter(({ style }) => style?.preset === 'diamond')).toHaveLength(1)
  // A start and an end outside, and another two inside.
  expect(frames.filter(({ label, style }) => label === '' && style?.preset === 'ellipse')).toHaveLength(4)
  expect(ends).toContain('New > Paid')
  expect(ends).toContain('Was given up > Ask why')
  expect(arrows.find(({ label }) => label === 'pays')).toMatchObject({ ends: ['New', 'Paid'] })
  expect(mermaidLeftOut(source)).toBe(
    'Drawn without these, which a board has no place for: The arrow from “Paid” to itself.',
  )
  expect(refused('stateDiagram-v2\nstate A {\nB')).toMatchObject({ message: 'Close the state “A” with }' })
  expect(refused('stateDiagram-v2\nnote left of A\nB')).toMatchObject({ message: 'Close the note with end note' })
})

test('a mindmap is a mind map here, with its branches in order', () => {
  const source = `mindmap
  root((Holiday))
    Where
      By the sea
      ::icon(fa fa-sun)
      In the hills (north)
    id1[When]
      June`
  const { frames } = drawn(source)
  expect(frames).toHaveLength(1)
  expect(frames[0]).toMatchObject({ label: 'Holiday', style: { preset: 'ellipse' } })
  const branches = frames[0]?.branches ?? [],
    nameOf = (id: string | null) => branches.find((one) => one.id === id)?.label
  expect(branches.map(({ label, parent }) => [label, nameOf(parent)])).toEqual([
    ['Where', undefined],
    ['By the sea', 'Where'],
    ['In the hills (north)', 'Where'],
    ['When', undefined],
    ['June', 'When'],
  ])
  expect(mermaidLeftOut(source)).toContain('The icon of a branch; The shape of a branch')
  expect(refused('mindmap\n  A\n  B')).toMatchObject({ message: expect.stringContaining('one middle') })
  expect(refused('mindmap')).toMatchObject({ refused: 'invalid' })
})

test('a gantt is a schedule here: lengths, waiting, days off and dates as they are written', () => {
  const { frames } = drawn(`gantt
    title Launch
    dateFormat DD/MM/YYYY
    excludes weekends
    section Design
    Sketch :done, a1, 01/07/2026, 3d
    Review :after a1, 2d
    section Build
    Code :b1, after a1, 1w
    Ship :10/08/2026, 12/08/2026`)
  expect(frames).toHaveLength(1)
  const plan = frames[0]?.calendar
  expect(frames[0]?.label).toBe('Launch')
  // The first of July is a Wednesday, so two days after Friday end on a Tuesday.
  expect(plan?.tasks.map(({ label, start, end }) => [label, start, end])).toEqual([
    ['Design: Sketch', '2026-07-01', '2026-07-03'],
    ['Design: Review', '2026-07-04', '2026-07-07'],
    ['Build: Code', '2026-07-04', '2026-07-14'],
    ['Build: Ship', '2026-08-10', '2026-08-11'],
  ])
  expect(plan?.links.map(({ from, to }) => [from, to])).toEqual([
    ['r_1', 'r_2'],
    ['r_1', 'r_3'],
  ])
  const wrong = (task: string) => refused(`gantt\n${task}`)
  expect(wrong('A :after b, 2d')).toMatchObject({ message: expect.stringContaining('no task “b”') })
  expect(wrong('A :a, after b, 2d\nB :b, after a, 2d')).toMatchObject({ message: expect.stringContaining('circle') })
  expect(wrong('A :2026-02-30, 2d')).toMatchObject({ message: expect.stringContaining('dateFormat') })
  expect(wrong(`excludes weekends, monday tuesday wednesday thursday friday\nA :2026-01-01, 2d`)).toMatchObject({
    message: expect.stringContaining('at least one day'),
  })
  expect(wrong('A :2d')).toMatchObject({ message: expect.stringContaining('day it starts') })
})

test('a pie is a table with a chart that follows it', () => {
  const { frames } = drawn('pie showData title Pets\n  "Dogs" : 386\n  "Cats" : 85.9')
  expect(frames).toHaveLength(2)
  expect(frames[0]?.matrix?.rows.map(({ cells }) => cells)).toEqual([
    ['Dogs', 386],
    ['Cats', 85.9],
  ])
  expect(frames[1]).toMatchObject({
    label: 'Pets',
    chart: { table: frames[0]?.id, plot: { kind: 'pie', title: 'Pets' } },
  })
  expect(refused('pie\n"Dogs" : -3')).toMatchObject({ message: expect.stringContaining('"Dogs" : 386') })
})

test('names the kinds that are not drawn, with what to do instead', () => {
  for (const kind of ['sankey-beta', 'gitGraph', 'journey', 'quadrantChart', 'timeline'])
    expect(refused(`---\ntitle: X\n---\n${kind}\n  a b c`)).toMatchObject({
      refused: 'unsupported',
      message: expect.stringMatching(new RegExp(`^A Mermaid ${kind} is not drawn here\\. (?:Add|Write) `)),
    })
  expect(refused('constructor')).toMatchObject({ message: expect.stringContaining('Start with flowchart TD') })
  expect(refused('flowchart TD\nsubgraph A\nB')).toMatchObject({ message: 'Close the subgraph “A” with end' })
  expect(refused('flowchart TD\nend')).toMatchObject({ refused: 'invalid' })
})

test('large and hostile texts end quickly', () => {
  const most = 131_000,
    lines = [
      'a'.repeat(most),
      'a '.repeat(most / 2),
      'a' + ' '.repeat(most - 10) + '!',
      'A["'.repeat(most / 3),
      'A[('.repeat(most / 3),
      'A[(x]&'.repeat(most / 6),
      'A & '.repeat(most / 4),
      'A -- '.repeat(most / 5),
      'A --> '.repeat(most / 6),
      '"'.repeat(most),
      '%%{'.repeat(most / 3),
      '`'.repeat(most),
      '<b '.repeat(most / 3),
      `A["${'<span '.repeat(most / 7)}"]`,
      `A["${'#'.repeat(most - 10)}"]`,
      `A["${'**'.repeat(60_000)}"]`,
      `A["\`${'** a '.repeat(25_000)}\`"]`,
      'subgraph x\n'.repeat(most / 11),
      `${'subgraph x\n'.repeat(5_900)}${'end\n'.repeat(5_900)}`,
      Array.from({ length: 900 }, (_, i) => `subgraph s${i}\nn${i}\nend`).join('\n'),
      Array.from({ length: 1_000 }, (_, i) => `n${i} --> n${(i * 7) % 1_000}`).join('\n'),
      'style A ' + 'fill:#fff,'.repeat(most / 11),
      'style A ' + '('.repeat(most - 20),
      'class ' + 'a,'.repeat(60_000) + ' x',
      'click A "' + 'x" "'.repeat(30_000),
      'A->>B: ' + 'x'.repeat(100_000),
      'A->>B\n'.repeat(20_000),
      '-'.repeat(most),
      'loop x\n'.repeat(18_000),
      'loop x\nend\n'.repeat(11_000),
      'Note over ' + 'A,'.repeat(60_000) + ': x',
      'participant ' + 'as '.repeat(40_000),
      'A : ' + '~a'.repeat(60_000),
      '~'.repeat(most),
      'a::'.repeat(40_000),
      '<<'.repeat(60_000),
      'class A { ' + '{'.repeat(100_000),
      `${'-->'.repeat(most / 3 - 10)} !`,
      'state A {\n'.repeat(13_000),
      'state "' + 'a'.repeat(most - 20),
      'note left of A\n' + 'b\n'.repeat(60_000),
      Array.from({ length: 1_100 }, (_, i) => `${' '.repeat(Math.min(i, 100))}n${i}`).join('\n'),
      '('.repeat(most),
      `dateFormat ${'D'.repeat(60)}\nA :${'1'.repeat(100)}x, 1d`,
      `excludes weekends\n${'A :2026-01-01, 39000d\n'.repeat(500)}`,
      `excludes monday tuesday wednesday thursday friday saturday sunday\n${'A :2026-01-01, 9d\n'.repeat(500)}`,
      Array.from({ length: 500 }, (_, i) => `T :t${i}, after t${i + 1}, 1d`).join('\n'),
      `A :a, 2026-01-01, 1d\nB :after${' a'.repeat(60_000)}, 1d`,
      '"a" : 1\n'.repeat(16_000),
    ]
  for (const kind of [
    ...['flowchart TD', 'sequenceDiagram', 'classDiagram', 'erDiagram'],
    ...['stateDiagram-v2', 'mindmap', 'gantt', 'pie'],
  ])
    for (const line of lines) {
      const started = performance.now()
      refused(`${kind}\n${line}`.slice(0, 131_072))
      expect(performance.now() - started, `${kind} ${line.slice(0, 30)}`).toBeLessThan(6_000)
    }
}, 240_000)
