import type { FrameGroup } from '../edits/frames/insert-frames.ts'
import { Draft, pale, paper, sticky } from './draft.ts'

export interface Template {
  readonly id: string
  readonly title: string
  readonly says: string
  /** The dates in it count from this day, such as the Monday of this week. */
  readonly content: (start: string) => FrameGroup
}
/** The Monday of a week, for the dates in templates. */
export function mondayOf(now: Date): string {
  const day = now.getDate() - ((now.getDay() + 6) % 7)
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), day)).toISOString().slice(0, 10)
}
/** The date so many days after the start. */
type Day = (after: number) => string
const template = (id: string, title: string, says: string, draw: (draft: Draft, day: Day) => void): Template => {
  let last: { readonly start: string; readonly content: FrameGroup } | undefined
  return {
    id,
    title,
    says,
    content: (start) => {
      if (last?.start === start) return last.content
      const draft = new Draft()
      draw(draft, (after) => new Date(Date.parse(start) + after * 86_400_000).toISOString().slice(0, 10))
      last = { start, content: draft.done() }
      return last.content
    },
  }
}
type Column = readonly [title: string, fill: string, note: string, notes: readonly string[]]
/** Columns of sticky notes under one title, side by side. */
function columns(draft: Draft, title: string, parts: readonly Column[], height: number, width = 208): void {
  const sheet = draft.sheet(title, 24 + parts.length * (width + 24), height + 48)
  for (const [index, [name, fill, colour, notes]] of parts.entries()) {
    const part = draft.part(name, [24 + index * (width + 24), 24, width, height], fill, sheet)
    for (const [row, text] of notes.entries())
      draft.note(text, (width - 160) / 2, 56 + row * 112, { in: part, fill: colour })
  }
}

export const templates: readonly Template[] = [
  template('kanban', 'Kanban board', 'Cards that move from to do to done', (draft, day) =>
    draft.kanban('Kanban board', [
      {
        title: 'To do',
        fill: pale.grey,
        cards: [
          { title: 'Write the brief', description: 'One page: who it is for and what it has to do', due: day(4) },
          { title: 'Ask three customers', person: 'Ana' },
          { title: 'Book the room' },
        ],
      },
      {
        title: 'Doing',
        fill: pale.blue,
        cards: [
          {
            title: 'Draw the first screens',
            description: 'Only the way from start to finish',
            person: 'Ben',
            due: day(2),
          },
          { title: 'Check the prices', person: 'Ana' },
        ],
      },
      {
        title: 'Review',
        fill: pale.violet,
        cards: [{ title: 'Text of the front page', person: 'Chris', due: day(1) }],
      },
      { title: 'Done', fill: pale.green, cards: [{ title: 'Choose a name' }, { title: 'Agree on the goal' }] },
    ]),
  ),
  template('retrospective', 'Retrospective', 'What went well, what did not, and what to do about it', (draft) =>
    columns(
      draft,
      'Retrospective',
      [
        ['Went well', pale.green, sticky.green, ['We shipped on time', 'Quick answers in the team']],
        ['Could be better', pale.red, sticky.pink, ['Tests were slow', 'Too many meetings']],
        ['Ideas', pale.gold, sticky.gold, ['Pair on hard parts']],
        ['Next steps', pale.blue, sticky.blue, ['Who does what, by when?']],
      ],
      288,
    ),
  ),
  template('swot', 'SWOT analysis', 'Strengths, weaknesses, opportunities and threats', (draft) => {
    const sheet = draft.sheet('SWOT analysis', 840, 616)
    const parts = [
      ['Strengths', pale.green, sticky.green, 'What do we do better than others?', 'What do people praise?'],
      ['Weaknesses', pale.red, sticky.pink, 'What do we lack?', 'What do people complain about?'],
      ['Opportunities', pale.blue, sticky.blue, 'What is changing in our favour?', 'Which need does nobody meet?'],
      ['Threats', pale.gold, sticky.gold, 'What are others doing?', 'What could stop us?'],
    ] as const
    for (const [index, [name, fill, colour, first, second]] of parts.entries()) {
      const place = [24 + (index % 2) * 408, 24 + Math.floor(index / 2) * 296, 384, 272] as const
      const part = draft.part(name, place, fill, sheet)
      draft.note(first, 24, 64, { in: part, fill: colour })
      draft.note(second, 200, 64, { in: part, fill: colour })
    }
  }),
  template('business-model', 'Business model canvas', 'How a business works, on one page', (draft) => {
    const sheet = draft.sheet('Business model canvas', 1248, 768)
    const parts = [
      ['Key partners', 0, 0, 1, 2, pale.violet, 'Who helps us?'],
      ['Key activities', 1, 0, 1, 1, pale.blue, 'What must we do well?'],
      ['Key resources', 1, 1, 1, 1, pale.blue, 'What do we need for it?'],
      ['Value propositions', 2, 0, 1, 2, pale.gold, 'Which problem do we solve, and for whom?'],
      ['Customer relationships', 3, 0, 1, 1, pale.green, 'How do we keep in touch?'],
      ['Channels', 3, 1, 1, 1, pale.green, 'How do we reach people?'],
      ['Customer segments', 4, 0, 1, 2, pale.green, 'Who are our most important customers?'],
    ] as const
    for (const [name, x, y, across, down, fill, question] of parts) {
      const place = [24 + x * 240, 24 + y * 248, across * 240, down * 248] as const
      draft.note(question, 40, 72, { in: draft.part(name, place, fill, sheet) })
    }
    const costs = draft.part('Costs', [24, 520, 600, 224], pale.red, sheet)
    draft.note('What costs the most?', 40, 72, { in: costs })
    const income = draft.part('Income', [624, 520, 600, 224], pale.green, sheet)
    draft.note('What do people pay for, and how?', 40, 72, { in: income })
  }),
  template('user-journey', 'User journey', 'What somebody does, thinks and feels, step by step', (draft) => {
    const stages = ['Discover', 'Compare', 'Start', 'Use', 'Recommend'],
      rows = [
        [
          'Does',
          sticky.blue,
          ['Hears of us from a friend', 'Reads the prices', 'Signs up', 'Works with it daily', 'Tells others'],
        ],
        [
          'Thinks',
          sticky.gold,
          [
            'Is this for me?',
            'What do I get for it?',
            'What do I do first?',
            'Can it also do this?',
            'Who else needs this?',
          ],
        ],
        ['Feels', sticky.pink, ['Curious', 'Unsure', 'A little lost', 'Quick and in control', 'Proud']],
        [
          'We could',
          sticky.green,
          [
            'Show an example at once',
            'Say plainly what it costs',
            'Guide the first step',
            'Teach short cuts',
            'Make sharing easy',
          ],
        ],
      ] as const
    const sheet = draft.sheet('User journey', 1088, 592)
    for (const [index, stage] of stages.entries())
      draft.box(stage, [144 + index * 184, 24, 176, 48], { in: sheet, preset: 'step', fill: pale.grey, bold: true })
    for (const [row, [name, fill, notes]] of rows.entries()) {
      const y = 88 + row * 120
      draft.box(name, [24, y, 104, 96], { in: sheet, fill: pale.grey, bold: true })
      for (const [index, text] of notes.entries()) draft.note(text, 152 + index * 184, y, { in: sheet, fill })
    }
  }),
  template('flowchart', 'Flowchart', 'Steps and decisions of a process', (draft) => {
    const start = draft.box('Request comes in', [0, 60, 160, 72], {
        preset: 'terminator',
        fill: pale.green,
        bold: true,
      }),
      check = draft.box('Check the details', [240, 60, 160, 72]),
      complete = draft.box('Is it complete?', [480, 36, 200, 120], { preset: 'diamond', fill: pale.blue }),
      work = draft.box('Do the work', [780, 60, 160, 72]),
      done = draft.box('Tell the customer', [1020, 60, 160, 72], {
        preset: 'terminator',
        fill: pale.green,
        bold: true,
      }),
      ask = draft.box('Ask for what is missing', [480, 260, 200, 72], { preset: 'data', fill: pale.gold })
    draft.arrow(start, check)
    draft.arrow(check, complete)
    draft.arrow(complete, work, ['right', 'left'], 'Yes')
    draft.arrow(work, done)
    draft.arrow(complete, ask, ['bottom', 'top'], 'No')
    // The bend, counted from the middle between both frames, lies below the step it goes back to.
    draft.arrow(ask, check, ['left', 'bottom'], '', { via: [{ x: -130, y: 100 }] })
  }),
  template('swimlane', 'Swimlane process', 'Who does which step of a process', (draft) => {
    const sheet = draft.sheet('Swimlane process', 1120, 480)
    const lanes = [
      ['Customer', pale.gold],
      ['Sales', pale.blue],
      ['Workshop', pale.green],
    ].map(([name = '', fill = paper], index) =>
      draft.box(name, [0, index * 160, 1120, 160], { in: sheet, fill, bold: true, align: 'left' }),
    )
    const step = (label: string, lane: number, column: number, preset: 'rect' | 'terminator' = 'rect') =>
      draft.box(label, [168 + column * 240, 44, 160, 72], { in: lanes[lane] ?? sheet, preset })
    const order = step('Places an order', 0, 0, 'terminator'),
      offer = step('Makes an offer', 1, 0),
      agrees = step('Agrees', 0, 1),
      plans = step('Plans the work', 1, 1),
      builds = step('Builds it', 2, 2),
      hands = step('Hands it over', 1, 3),
      pays = step('Pays', 0, 3, 'terminator')
    draft.arrow(order, offer, ['bottom', 'top'])
    draft.arrow(offer, agrees, ['right', 'left'])
    draft.arrow(agrees, plans, ['bottom', 'top'])
    draft.arrow(plans, builds, ['right', 'left'])
    draft.arrow(builds, hands, ['right', 'left'])
    draft.arrow(hands, pays, ['top', 'bottom'])
  }),
  template('org-chart', 'Org chart', 'Who works with whom', (draft) => {
    const person = (label: string, x: number, y: number, fill: string) => draft.box(label, [x, y, 176, 72], { fill })
    const head = draft.box('Name\nManaging director', [464, 0, 208, 80], { fill: sticky.violet, bold: true })
    const teams = [
      ['Name\nProduct', 'Name\nDesign', 'Name\nEngineering'],
      ['Name\nSales', 'Name\nCustomers', 'Name\nPartners'],
      ['Name\nOperations', 'Name\nFinance', 'Name\nPeople'],
    ]
    for (const [index, [lead = '', ...members]] of teams.entries()) {
      const x = index * 392
      const top = person(lead, x + 88, 176, pale.violet)
      draft.arrow(head, top, ['bottom', 'top'], '', { toHead: 'none' })
      for (const [place, member] of members.entries())
        draft.arrow(top, person(member, x - 8 + place * 192, 344, paper), ['bottom', 'top'], '', { toHead: 'none' })
    }
  }),
  template('mind-map', 'Mind map', 'One topic and what belongs to it', (draft) => {
    const topics = [
      ['Why', 'What gets better', 'What it is worth'],
      ['Who', 'Who uses it', 'Who decides'],
      ['What', 'Must have', 'Nice to have'],
      ['When', 'First version', 'Everything'],
    ]
    const branches = topics.flatMap(([topic = '', ...ideas], index) => [
      { id: `n_t${index}`, parent: null, label: topic },
      ...ideas.map((label, place) => ({ id: `n_t${index}x${place}`, parent: `n_t${index}`, label })),
    ])
    draft.box('Main topic', [0, 0, 200, 72], { fill: sticky.blue, size: 16, bold: true, branches })
  }),
  template('brainstorm', 'Brainstorm', 'One question and room for many ideas', (draft) => {
    const sheet = draft.sheet('Brainstorm', 1000, 584)
    draft.box('How might we ...?', [320, 192, 360, 176], {
      in: sheet,
      preset: 'ellipse',
      fill: sticky.violet,
      size: 20,
      bold: true,
    })
    const colours = Object.values(sticky)
    const places = [
      [40, 32],
      [232, 32],
      [424, 32],
      [616, 32],
      [808, 32],
      [40, 184],
      [808, 184],
      [40, 336],
      [808, 336],
      [136, 456],
      [328, 456],
      [520, 456],
      [712, 456],
    ] as const // prettier-ignore
    for (const [index, [x, y]] of places.entries())
      draft.note(index === 0 ? 'Write one idea on each note' : index === 1 ? 'Wild ideas are welcome' : '', x, y, {
        in: sheet,
        fill: colours[index % colours.length] ?? sticky.gold,
      })
  }),
  template('affinity-map', 'Affinity map', 'Sort many notes into groups and name them', (draft) => {
    const sheet = draft.sheet('Affinity map', 1224, 672)
    const inbox = draft.part('1. Collect: one thought on each note', [24, 24, 1176, 168], pale.grey, sheet)
    const interview = { name: 'Interview', colour: '#bfe8d4' },
      survey = { name: 'Survey', colour: '#c4dcfb' }
    const heard = [
      ['What we heard', interview],
      ['What we saw', interview],
      ['What surprised us', survey],
    ] as const
    for (let index = 0; index < 6; index++) {
      const [text = '', tag] = heard[index] ?? []
      draft.note(text, 24 + index * 192, 56, { in: inbox, ...(tag && { tags: [tag] }) })
    }
    const groups = [
      [pale.blue, sticky.blue],
      [pale.green, sticky.green],
      [pale.violet, sticky.violet],
    ] as const
    for (const [index, [fill, colour]] of groups.entries()) {
      const place = [24 + index * 400, 216, 376, 432] as const
      const group = draft.part(`${index + 2}. Name of the group`, place, fill, sheet)
      for (let note = 0; note < 4; note++)
        draft.note('', 20 + (note % 2) * 176, 64 + Math.floor(note / 2) * 112, { in: group, fill: colour })
    }
  }),
  template('impact-effort', 'Impact and effort matrix', 'Choose what to do first', (draft) => {
    const sheet = draft.sheet('Impact and effort', 904, 736)
    draft.box('High impact', [24, 24, 80, 312], { in: sheet, fill: pale.grey, bold: true })
    draft.box('Low impact', [24, 352, 80, 312], { in: sheet, fill: pale.grey, bold: true })
    draft.box('Little effort', [120, 680, 372, 40], { in: sheet, fill: pale.grey, bold: true })
    draft.box('Much effort', [508, 680, 372, 40], { in: sheet, fill: pale.grey, bold: true })
    const parts = [
      ['Do now', pale.green, sticky.green, 'Fix the slow page'],
      ['Plan', pale.blue, sticky.blue, 'Build the phone app'],
      ['Do in between', pale.gold, sticky.gold, 'Tidy up the names'],
      ['Leave', pale.red, sticky.pink, 'Rewrite what works'],
    ] as const
    for (const [index, [name, fill, colour, example]] of parts.entries()) {
      const place = [120 + (index % 2) * 388, 24 + Math.floor(index / 2) * 328, 372, 312] as const
      draft.note(example, 20, 64, { in: draft.part(name, place, fill, sheet), fill: colour })
    }
  }),
  template('weekly-plan', 'Weekly plan', 'A card for each thing to do, day by day', (draft) => {
    const days = [
      ['Monday', 'Plan the week', 'Answer letters'],
      ['Tuesday', 'Work without meetings'],
      ['Wednesday', 'Team lunch', 'Look at progress'],
      ['Thursday', 'Visit a customer'],
      ['Friday', 'Finish what is open', 'Look back'],
      ['Weekend', 'Rest'],
    ]
    const lanes = days.map(([title = '', ...cards]) => ({
      title,
      fill: title === 'Weekend' ? pale.green : pale.blue,
      cards: cards.map((card) => ({ title: card })),
    }))
    draft.kanban('Weekly plan', lanes, 200)
  }),
  template('project-plan', 'Project plan', 'What happens when, and what waits for what', (draft, day) =>
    draft.schedule('Project plan', 960, [
      { label: 'Agree on the goal', start: day(0), end: day(7) },
      { label: 'Talk to customers', start: day(4), end: day(11) },
      { label: 'Design', start: day(14), end: day(25), after: [0, 1] },
      { label: 'Build', start: day(21), end: day(46) },
      { label: 'Try it with ten people', start: day(49), end: day(56), after: [2, 3] },
      { label: 'Launch', start: day(58), end: day(63), after: [4] },
    ]),
  ),
  template(
    'project-status',
    'Project status',
    'How far the work is, with a chart that follows the numbers',
    (draft) => {
      const sheet = draft.sheet('Project status', 1008, 600)
      const table = draft.box('Tasks', [24, 368, 456, 208], {
        in: sheet,
        matrix: {
          columns: [
            { id: 'c_1', label: 'Part', width: 216 },
            { id: 'c_2', label: 'Done', width: 120 },
            { id: 'c_3', label: 'Open', width: 120 },
          ],
          rows: (
            [
              ['Design', 9, 1],
              ['App', 14, 8],
              ['Website', 5, 6],
              ['Texts', 3, 4],
            ] as const
          ).map((cells, index) => ({ id: `r_${index + 1}`, height: 45, cells: [...cells] })),
        },
      })
      const plot = { kind: 'column', labels: 'c_1', values: ['c_2', 'c_3'], title: 'Tasks done and open' } as const
      draft.chart('Tasks done and open', [24, 24, 456, 320], { table, plot }, sheet)
      const parts = [
        ['Went well', pale.green, sticky.green, 'The design is agreed'],
        ['Needs help', pale.red, sticky.pink, 'Somebody who writes texts'],
        ['Next', pale.blue, sticky.blue, 'Show the app to customers'],
      ] as const
      for (const [index, [name, fill, colour, text]] of parts.entries()) {
        const part = draft.part(name, [504, 24 + index * 188, 480, 176], fill, sheet)
        draft.note(text, 24, 56, { in: part, fill: colour })
      }
    },
  ),
  template('timeline', 'Timeline', 'Milestones in the order they happen', (draft) => {
    const sheet = draft.sheet('Timeline', 1200, 344)
    const milestones = [
      ['Month 1', 'Agree on the goal', 'People, budget and time are clear', sticky.gold],
      ['Month 2', 'First version', 'Five people try it', sticky.blue],
      ['Month 3', 'Test', 'Everybody in the team uses it', sticky.violet],
      ['Month 4', 'Launch', 'Open to all customers', sticky.green],
    ] as const
    for (const [index, [when, name, says, fill]] of milestones.entries()) {
      const x = 24 + index * 288
      draft.box(`${when}\n${name}`, [x, 24, 280, 88], { in: sheet, preset: 'step', fill, bold: true })
      draft.box(says, [x, 136, 248, 184], { in: sheet, fill: pale.grey })
    }
  }),
  template('meeting-notes', 'Meeting notes', 'Agenda, notes, decisions and who does what', (draft) => {
    const sheet = draft.sheet('Meeting notes', 960, 648)
    draft.box('Date and place', [24, 24, 288, 56], { in: sheet, fill: pale.grey })
    draft.box('Who is here', [336, 24, 600, 56], { in: sheet, fill: pale.grey })
    const agenda = draft.part('Agenda', [24, 104, 288, 296], pale.blue, sheet)
    draft.box('Since last time\nThe main question\nNext steps', [16, 56, 256, 224], {
      in: agenda,
      list: 'numbers',
      align: 'left',
      verticalAlign: 'top',
    })
    const notes = draft.part('Notes', [336, 104, 288, 296], pale.gold, sheet)
    draft.note('What was said', 64, 64, { in: notes })
    const decisions = draft.part('Decisions', [648, 104, 288, 296], pale.green, sheet)
    draft.note('What we agreed on', 64, 64, { in: decisions, fill: sticky.green })
    draft.box('Who does what', [24, 424, 912, 200], {
      in: sheet,
      matrix: {
        columns: [
          { id: 'c_1', label: 'Task', width: 512 },
          { id: 'c_2', label: 'Who', width: 200 },
          { id: 'c_3', label: 'By when', width: 200 },
        ],
        rows: [1, 2, 3, 4].map((n) => ({
          id: `r_${n}`,
          height: 43,
          cells: n === 1 ? ['Send these notes to everybody', '', 'Today'] : [null, null, null],
        })),
      },
    })
  }),
]
