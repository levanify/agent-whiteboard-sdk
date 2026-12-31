import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { background, patterns } from '../../model/background.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { type GroupParts, groupChange, groupParts } from '../undo/restore-group.ts'

export const setBackground = defineEdit<BoardReader, Board>()({
  ...groupChange,
  name: 'setBackground',
  role: 'editor',
  says: 'Give the board itself a colour, or dots, lines or squares, for everybody and in every export. What is left out stays as it is, and null makes it as usual: white, or dark for people who work in the dark, with dots that no export shows. Lines and words on the board keep their colours, so take a light colour or give them light ones too. check_board says which words are hard to read',
  stored: groupParts.check(
    Schema.makeFilter(({ background }) => background !== undefined, { message: 'Choose a colour or a pattern' }),
  ),
  input: record({
    colour: Schema.optional(Schema.NullOr(Schema.String).annotate({ description: 'A hex colour such as #fbf7ec' })),
    pattern: Schema.optional(Schema.NullOr(Schema.Literals(patterns))),
  }),
  example: { colour: '#fbf7ec', pattern: 'squares' },
  resolve: (state, { colour, pattern }): GroupParts | ReturnType<typeof refuse<'invalid'>> => {
    const from = state.background,
      wanted = {
        colour: colour === undefined ? from?.colour : (colour ?? undefined),
        pattern: pattern === undefined ? from?.pattern : (pattern ?? undefined),
      },
      isUsual = wanted.colour === undefined && wanted.pattern === undefined,
      read = isUsual ? undefined : readAs(background, wanted)
    if (read !== undefined && Result.isFailure(read)) return refuse('invalid', 'Use a hex colour such as #fbf7ec')
    const to = read?.success
    if (from?.colour === to?.colour && from?.pattern === to?.pattern)
      return refuse('invalid', 'The background of the board is like this already')
    return mustBe(groupParts, {
      ...{ moves: [], looks: [], edges: [] },
      background: { before: from ?? null, after: to ?? null },
    })
  },
})
