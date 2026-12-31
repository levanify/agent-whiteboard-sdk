import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { framesOf } from '../../model/connector.ts'
import { ancestry, type Board, type BoardReader, type FrameId, heldBy } from '../../model/frame.ts'
import { fontNames } from '../../model/style.ts'
import { type ThemeName, theme, themeNames, themeProblem, themes } from '../../model/theme.ts'
import { redressed, relined } from '../../model/theme-look.ts'
import { type GroupParts, groupChange, groupParts } from '../undo/restore-group.ts'

const own = record({
  name: Schema.optional(Schema.String.check(isUpTo(40))),
  text: Schema.String.annotate({
    description: 'The colour of all text. It has to be easy to read on all the others and on white',
  }),
  shape: Schema.String.annotate({ description: 'The fill of shapes' }),
  paper: Schema.String.annotate({ description: 'The fill of boxes, cards, sections and code' }),
  note: Schema.String.annotate({ description: 'The fill of sticky notes' }),
  line: Schema.String.annotate({ description: 'Lines between frames, and the borders of shapes' }),
  font: Schema.optional(Schema.Literals(fontNames)),
}).annotate({ description: 'Colours of your own, such as #1d6a8c' })
const keys: ReadonlySet<string> = new Set(themeNames)

export const setTheme = defineEdit<BoardReader, Board>()({
  ...groupChange,
  name: 'setTheme',
  role: 'editor',
  says: `Give the whole board a set of colours and a font in one step. New things then look like that too. Things whose colours somebody chose keep them, as do cells of a table and series of a chart, locked frames, pictures and drawings. Ready to use are ${themeNames.join(', ')}. Null goes back to how a board looks without a theme`,
  stored: groupParts.check(Schema.makeFilter(({ theme }) => theme !== undefined, { message: 'Choose a theme' })),
  input: record({ theme: Schema.NullOr(Schema.Union([Schema.Literals(themeNames), own])) }),
  example: { theme: 'ocean' },
  resolve: (state, { theme: wanted }): GroupParts | ReturnType<typeof refuse<'invalid' | 'deleted'>> => {
    const from = state.theme,
      read =
        wanted === null
          ? null
          : readAs(theme, isName(wanted) ? themes[wanted] : { ...wanted, name: wanted.name ?? 'Own colours' })
    if (read !== null && Result.isFailure(read))
      return refuse('invalid', 'Use hex colours such as #1d6a8c, and a short name')
    const to = read?.success,
      problem = to && themeProblem(to)
    if (problem !== undefined) return refuse('invalid', problem)
    if (JSON.stringify(from) === JSON.stringify(to))
      return refuse(
        'invalid',
        to === undefined ? 'The board has no theme' : `The board has the theme ${to.name} already`,
      )
    const held = new Set<FrameId>()
    for (const id of state.frames.keys()) {
      const chain = ancestry(state, id)
      if (isRefusal(chain) || heldBy(chain) !== undefined) held.add(id)
    }
    return mustBe(groupParts, {
      moves: [],
      looks: [...state.frames.values()].flatMap((item) => (held.has(item.id) ? [] : (redressed(item, from, to) ?? []))),
      edges: [...state.edges.values()].flatMap((edge) => {
        const after = framesOf(edge).some((id) => held.has(id)) ? undefined : relined(edge, from, to)
        if (after === undefined) return []
        return {
          id: edge.id,
          before: {
            ...(after.colour === undefined ? {} : { colour: edge.colour ?? null }),
            ...(after.labelColour === undefined ? {} : { labelColour: edge.labelColour ?? null }),
          },
          after,
        }
      }),
      theme: { before: from ?? null, after: to ?? null },
    })
  },
})
const isName = (wanted: unknown): wanted is ThemeName => typeof wanted === 'string' && keys.has(wanted)
