import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { background, patterns } from '../../model/background.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { type GroupParts, groupChange, groupParts } from '../undo/restore-group.ts'

export const setBackground = defineEdit<BoardReader, Board>()({
  ...groupChange,
  name: 'setBackground',
  role: 'editor',
  says: 'Give the board itself a colour, or dots, lines or squares, for everybody and in every export. What is left out stays as it is, and null makes it as usual: white, or dark for people who work in the dark, with dots that no export shows. Lines and words on the board keep their colours, so take a light colour or give them light ones too. check_board says which words are hard to read',
  stored: groupParts.refine(({ background }) => background !== undefined, 'Choose a colour or a pattern'),
  input: record({
    colour: z.string().nullable().optional().describe('A hex colour such as #fbf7ec'),
    pattern: z.enum(patterns).nullable().optional(),
  }),
  example: { colour: '#fbf7ec', pattern: 'squares' },
  resolve: (state, { colour, pattern }): GroupParts | ReturnType<typeof refuse<'invalid'>> => {
    const from = state.background,
      wanted = {
        colour: colour === undefined ? from?.colour : (colour ?? undefined),
        pattern: pattern === undefined ? from?.pattern : (pattern ?? undefined),
      },
      isUsual = wanted.colour === undefined && wanted.pattern === undefined,
      to = isUsual ? undefined : background.safeParse(wanted)
    if (to?.success === false) return refuse('invalid', 'Use a hex colour such as #fbf7ec')
    if (from?.colour === to?.data.colour && from?.pattern === to?.data.pattern)
      return refuse('invalid', 'The background of the board is like this already')
    return groupParts.parse({
      ...{ moves: [], looks: [], edges: [] },
      background: { before: from ?? null, after: to?.data ?? null },
    })
  },
})
