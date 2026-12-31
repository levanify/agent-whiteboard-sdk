import type { Schema, SchemaAST } from 'effect'

type Said = Readonly<Record<string, unknown>>
/** One rule of a schema, with the name and the numbers it was made with. */
export interface Rule {
  readonly id: string
  readonly by: Said
  readonly said: Said
  readonly holds: (value: unknown) => boolean
}
const plain = (value: unknown): Said =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}
const flat = (check: SchemaAST.Check<unknown>): readonly SchemaAST.Filter<unknown>[] =>
  check._tag === 'Filter' ? [check] : check.checks.flatMap(flat)
const ruleOf = (ast: SchemaAST.AST, filter: SchemaAST.Filter<unknown>): Rule => {
  const said = plain(filter.annotations),
    { id, payload } = plain(said['representation'])
  return {
    id: typeof id === 'string' ? id.replace('effect/schema/', '') : 'own',
    by: plain(payload),
    said,
    holds: (value) => filter.run(value, ast, {}) === undefined,
  }
}
export const saidOf = (ast: SchemaAST.AST): Said => ({
  ...ast.annotations,
  ...Object.assign({}, ...(ast.checks ?? []).map((check) => plain(check.annotations))),
})
export const rulesOf = (ast: SchemaAST.AST): readonly Rule[] =>
  (ast.checks ?? []).flatMap(flat).map((filter) => ruleOf(ast, filter))
export type Literal = string | number | boolean | bigint
export function choicesOf(ast: SchemaAST.AST): readonly Literal[] | undefined {
  if (ast._tag === 'Literal') return [ast.literal]
  if (ast._tag !== 'Union' || ast.types.length === 0) return undefined
  const all = ast.types.flatMap((one) => (one._tag === 'Literal' ? [one.literal] : []))
  return all.length === ast.types.length ? all : undefined
}
export const withoutUndefined = (ast: SchemaAST.AST): SchemaAST.AST => {
  if (ast._tag !== 'Union') return ast
  const [first, last, ...more] = ast.types
  return first !== undefined && last?._tag === 'Undefined' && more.length === 0 ? first : ast
}
export const isClosed = (ast: SchemaAST.Objects): boolean =>
  (ast.encodingChecks ?? []).flatMap(flat).some((filter) => plain(filter.annotations)['closed'] === true)
export const isRewritten = (ast: SchemaAST.AST): boolean => saidOf(ast)['rewrites'] === true
export const hasDefault = (ast: SchemaAST.AST): boolean => Object.hasOwn(saidOf(ast), 'default')
/** The field that tells the shapes of a union apart. */
export const nameField = (ast: SchemaAST.AST): string | undefined => {
  const { by } = saidOf(ast)
  return typeof by === 'string' ? by : undefined
}
export const fieldNames = ({ ast }: Schema.Constraint): readonly string[] =>
  ast._tag === 'Objects' ? ast.propertySignatures.map(({ name }) => String(name)) : []
