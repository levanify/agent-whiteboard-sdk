import type { Schema } from 'effect'
import { board } from '../index.ts'
import type { RawEdit } from '../kernel/define/edit.ts'
import { jsonSchema } from '../kernel/define/json-schema.ts'

interface Shape {
  readonly type?: string
  readonly enum?: readonly unknown[]
  readonly const?: unknown
  readonly anyOf?: readonly Shape[]
  readonly properties?: Readonly<Record<string, Shape>>
}
const shapeOf = (input: Schema.Codec<unknown, unknown>): Shape => jsonSchema(input, 'input') as Shape
/** What somebody could give for this. */
function choices(shape: Shape): readonly unknown[] {
  if (shape.anyOf !== undefined) return shape.anyOf.flatMap(choices)
  if (shape.enum !== undefined) return shape.enum
  if (shape.const !== undefined) return [shape.const]
  if (shape.type === 'boolean') return [true, false]
  if (shape.type === 'null') return [null]
  if (shape.type === 'number' || shape.type === 'integer') return [0, 30, -12.5]
  return shape.type === 'string' ? ['Other words', '', '#1f5eff', 'b_2'] : []
}
type Input = Readonly<Record<string, unknown>>
/** The same input with one thing in it said in another way. */
function others(input: Input, { properties = {} }: Shape): readonly Input[] {
  return Object.entries(properties).flatMap(([name, shape]) => {
    const now = input[name]
    if (shape.properties !== undefined && typeof now === 'object' && now !== null)
      return others(now as Input, shape).map((inside) => ({ ...input, [name]: inside }))
    const said = choices(shape).filter((value) => value !== now)
    return said.map((value) => ({ ...input, [name]: value }))
  })
}
/** The same edit with each frame that it names in the place of b_1, which is the frame that is asked about. */
function aboutIt(edit: RawEdit): readonly RawEdit[] {
  const text = JSON.stringify(edit),
    named = new Set(text.match(/(?<=")b_\d+(?=["/])/g))
  if (named.size === 0) return [edit]
  return [...named].map((id) =>
    JSON.parse(text.replaceAll(/(?<=")b_\d+(?=["/])/g, (one) => (one === id ? 'b_1' : one === 'b_1' ? id : one))),
  )
}
/** Every edit that a board has, as its example says it, and then with every other choice that its input offers. */
export const asks = board.edits.map(({ name, input, example }) => {
  const usual = aboutIt({ edit: name, ...(example as Input) })
  return {
    name,
    usual,
    others: usual.flatMap(({ edit, ...said }) => others(said, shapeOf(input)).map((one) => ({ edit, ...one }))),
  }
})
