import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { formulaProblem, formulaSize } from '../../layout/formula.ts'
import { bareFormula, formula, formulaLook, longestFormula } from '../../model/formula.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { freshId } from '../../model/kanban.ts'
import { ownId } from '../../model/own-id.ts'
import { usualLook } from '../../model/theme-look.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const formulaInput = Schema.String.annotate({
  description: `LaTeX, up to ${longestFormula} letters. It knows the usual maths, amsmath, \\boldsymbol, \\bra and \\cancel, but no links, new macros, \\tag or \\label`,
})
/** What somebody wrote as a formula, or what is wrong with it. */
export function readFormula(written: string) {
  const source = readAs(formula, bareFormula(written))
  if (Result.isFailure(source))
    return refuse('invalid', `Write a formula in LaTeX, with at most ${longestFormula} letters`)
  const problem = formulaProblem(source.success)
  return problem === undefined ? source.success : refuse('invalid', `This formula does not work: ${problem}`)
}

export const addFormula = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addFormula',
  role: 'editor',
  says: 'Add a formula written in LaTeX. It is drawn as outlines, also in every export. Its colour and size are those of the style of its frame. It gets smaller if it does not fit in its frame',
  stored: create.check(Schema.makeFilter(({ item }) => item.formula !== undefined, { message: 'Write a formula' })),
  input: record({
    id: ownId,
    source: formulaInput,
    x: Schema.Finite,
    y: Schema.Finite,
    size: Schema.optional(
      Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(1000)).annotate({
        description: 'The size of its letters. Usually 24',
      }),
    ),
    width: Schema.optional(
      Schema.Finite.check(Schema.isGreaterThan(0)).annotate({
        description: 'Without width and height the frame is as large as the formula',
      }),
    ),
    height: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
  }),
  example: { source: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', x: 0, y: 0 },
  resolve: (state, { id, source: written, x, y, size = formulaLook.size, width, height }, context) => {
    const source = readFormula(written)
    if (typeof source !== 'string') return source
    const own = formulaSize(source, size)
    const item = readAs(frame, {
      id: id ?? freshId(context.ids.next),
      parent: null,
      x,
      y,
      width: width ?? own.width,
      height: height ?? own.height,
      label: '',
      clip: true,
      locked: false,
      style: { ...usualLook('formula', state.theme), size },
      formula: source,
    })
    if (Result.isSuccess(item) && state.frames.has(item.success.id))
      return refuse('invalid', 'Use an ID that is not on the board yet')
    return Result.isSuccess(item)
      ? mustBe(create, { kind: 'create', item: item.success })
      : refuse('invalid', 'Choose a place on the board that numbers can reach')
  },
})
