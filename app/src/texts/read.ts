import { type NodePath, parseSync, type types as t, traverse } from '@babel/core'
import {
  namedCalls,
  namedLater,
  quietAttributes,
  quietCalls,
  quietProperties,
  quietTemplates,
  sameEverywhere,
  storing,
} from './rules.ts'

export interface Found {
  /** A phrase is said already. A bare text can be moved over, and one in pieces has to be written anew by hand. */
  readonly is: 'phrase' | 'name' | 'bare' | 'pieces'
  readonly english: string
  readonly line: number
  readonly edits?: readonly Edit[]
}
export interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}
interface Value {
  readonly name: string
  readonly code: string
}

export const saying = /^(phrase|phraseWith|nameIn)$/
const isKey =
  /^((Mod|Shift|Alt|Ctrl|Meta|Control)\+?)*(Mod|Shift|Alt|Ctrl|Meta|Control|Enter|Escape|Esc|Tab|Backspace|Space|Home|End|Page(Up|Down)|Arrow(Left|Right|Up|Down)|F\d+|.)$/
/** Whether a person would read it as words. What is one small word is only so where a person is sure to see it. */
const isWords = (text: string): boolean =>
  !isKey.test(text) &&
  (/^[“(]?\p{Lu}\p{Ll}/u.test(text) || /\p{L}+,? [“(]?\p{L}+/u.test(text) || /^\p{L}+ $| \p{L}+$/u.test(text))
const hasLetters = (text: string): boolean => /\p{L}{2,}/u.test(text)
const quoted = (text: string): string =>
  text.includes("'") && !text.includes('"')
    ? `"${text}"`
    : `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n')}'`

/** The name of a value in a sentence: the last word of the code that gives it. */
function valueName(node: t.Node, code: string): string {
  if (node.type === 'Identifier') return node.name
  if (
    (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') &&
    node.property.type === 'Identifier'
  )
    return node.property.name === 'length' ? valueName(node.object, code) : node.property.name
  if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
    const [first] = node.arguments,
      { callee } = node
    // Of a text that is cut or joined, the name of the text.
    if (
      (callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') &&
      callee.property.type === 'Identifier' &&
      /^(slice|replaceAll|replace|trim|join|toLowerCase|toFixed)$/.test(callee.property.name)
    )
      return valueName(callee.object, code)
    if (first !== undefined && node.callee.type === 'Identifier') return valueName(first, code)
    return valueName(node.callee, code)
  }
  if (node.type === 'TSNonNullExpression' || node.type === 'TSAsExpression') return valueName(node.expression, code)
  if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') return valueName(node.left, code)
  return 'value'
}
function valuesOf(nodes: readonly t.Node[], code: string): readonly Value[] {
  const names = new Map<string, string>()
  return nodes.map((node) => {
    const own = code.slice(node.start ?? 0, node.end ?? 0)
    let name = valueName(node, code)
    for (let at = 2; names.has(name) && names.get(name) !== own; at++) name = `${name.replace(/\d+$/, '')}${at}`
    names.set(name, own)
    return { name, code: own }
  })
}
function asPhrase(english: string, values: readonly Value[]): string {
  const once = [...new Map(values.map((value) => [value.name, value.code]))]
  const given = once.map(([name, code]) => (name === code ? name : `${name}: ${code}`)).join(', ')
  return `phrase(${quoted(english)}${once.length === 0 ? '' : `, { ${given} }`})`
}
const calleeOf = (node: t.CallExpression | t.NewExpression | t.OptionalCallExpression, code: string): string =>
  code.slice(node.callee.start ?? 0, node.callee.end ?? 0).replaceAll('?.', '.')

const forFile = <Rule>(rules: Readonly<Record<string, Rule>>, file: string): readonly Rule[] =>
  Object.entries(rules).flatMap(([name, rule]) => (file.endsWith(name) ? [rule] : []))

type Sink = 'shown' | 'quiet' | 'stored' | 'pieces'
/** Where a text goes: up through what only chooses between texts. */
function sinkOf(path: NodePath, code: string): Sink {
  let child: NodePath = path
  for (let at = path.parentPath; at !== null; child = at, at = at.parentPath) {
    const { node } = at
    switch (node.type) {
      case 'ConditionalExpression':
        if (child.key === 'test') return 'quiet'
        continue
      case 'LogicalExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'ParenthesizedExpression':
      case 'ArrayExpression':
      case 'ObjectExpression':
      case 'SpreadElement':
        continue
      case 'ObjectProperty': {
        if (child.key === 'key' || child.key === 'computed') return 'quiet'
        const { key } = node,
          name = key.type === 'Identifier' ? key.name : key.type === 'StringLiteral' ? key.value : ''
        if (quietProperties.test(name)) return 'quiet'
        continue
      }
      case 'BinaryExpression':
        return node.operator === '+' ? 'pieces' : 'quiet'
      case 'TemplateLiteral':
        return 'pieces'
      case 'MemberExpression':
        // One is picked from a table here: { bold: 'Bold' }[name].
        if (child.key !== 'object') return 'quiet'
        continue
      case 'SwitchCase':
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
      case 'Directive':
      case 'ImportExpression':
      case 'TaggedTemplateExpression':
        return child.key === 'declaration' ? 'shown' : 'quiet'
      case 'JSXAttribute':
        return quietAttributes.test(String(typeof node.name.name === 'string' ? node.name.name : node.name.name.name))
          ? 'quiet'
          : 'shown'
      case 'CallExpression':
      case 'OptionalCallExpression':
      case 'NewExpression': {
        // A list that is drawn right here: [['left', 'Left']].map(...)
        if (child.listKey !== 'arguments') return /\.(map|flatMap)$/.test(calleeOf(node, code)) ? 'shown' : 'quiet'
        const callee = calleeOf(node, code)
        if (saying.test(callee)) return 'quiet'
        if (storing[callee]?.includes(Number(child.key)) === true) return 'stored'
        return quietCalls.test(callee) ? 'quiet' : 'shown'
      }
      default:
        if (at.isTSType() || at.isTypeScript()) return 'quiet'
        return 'shown'
    }
  }
  return 'shown'
}
/** The table outside of all functions that a text stands in. */
function tableOf(path: NodePath): t.Expression | undefined {
  if (path.getFunctionParent() !== null) return undefined
  const holder = path.findParent((one) => one.isVariableDeclarator())
  const init = holder?.isVariableDeclarator() === true ? holder.node.init : undefined
  return init ?? undefined
}

/** As React draws the text between two tags. */
function drawn(text: string): string {
  const lines = text.split(/\r?\n/)
  return lines
    .map((line, at) => line.replaceAll('\t', ' ').slice(at === 0 ? 0 : line.search(/\S|$/)))
    .map((line, at) => (at === lines.length - 1 ? line : line.trimEnd()))
    .filter((line) => line !== '')
    .join(' ')
}

type Part = t.JSXText | t.JSXExpressionContainer
/** Without the spaces that are written as code at the ends, which belong to the layout. */
function withoutEnds(run: readonly Part[]): readonly Part[] {
  const isSpace = (part: Part) =>
      part.type === 'JSXExpressionContainer' &&
      part.expression.type === 'StringLiteral' &&
      part.expression.value === ' ',
    isLoose = (part: Part) => isSpace(part) || (part.type === 'JSXText' && part.value.trim() === ''),
    first = run.findIndex((part) => !isLoose(part))
  return run.slice(Math.max(first, 0), run.findLastIndex((part) => !isLoose(part)) + 1)
}
/** All texts in a file that a person sees, and how to move those over that are not said through `phrase` yet. */
export function textsIn(file: string, code: string): readonly Found[] {
  const found: Found[] = [],
    tables = new Set<t.Expression>(),
    done = new Set<t.Node>()
  const same = forFile(sameEverywhere, file)
  if (same.includes('all')) return []
  const isSame = new Set(same.flat()),
    [later] = forFile(namedLater, file),
    [calls] = forFile(namedCalls, file)
  const lineOf = (node: t.Node) => node.loc?.start.line ?? 0
  const add = (node: t.Node, is: Found['is'], english: string, text?: string): void => {
    if (isSame.has(english)) return
    const edits = text === undefined ? {} : { edits: [{ start: node.start ?? 0, end: node.end ?? 0, text }] }
    found.push({ is, english, line: lineOf(node), ...edits })
  }
  const tree = parseSync(code, {
    filename: file,
    configFile: false,
    babelrc: false,
    parserOpts: { plugins: file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'] },
  })
  if (tree === null) return []

  const place = (
    path: NodePath<t.StringLiteral> | NodePath<t.TemplateLiteral>,
    english: string,
    values: readonly t.Node[],
  ) => {
    const { node } = path
    if (done.has(node)) return
    const sink = sinkOf(path, code)
    if (sink === 'quiet' || isSame.has(english) || (values.length > 0 && quietTemplates.test(english))) return
    const { parent } = path,
      isNamed =
        (later?.test(english) === true && parent.type !== 'JSXAttribute') ||
        (parent.type === 'CallExpression' && calls?.test(calleeOf(parent, code)) === true)
    // The name of a change with something of this board in it is stored as it is, and nobody can have a word for it.
    if (sink === 'stored' && values.length > 0) return
    if (sink === 'stored' || (isNamed && values.length === 0)) return add(node, 'name', english)
    if (sink === 'pieces') return add(node, 'pieces', english)
    const table = tableOf(path)
    if (table !== undefined) {
      const callee = table.type === 'CallExpression' ? calleeOf(table, code) : ''
      if (callee !== 'perLanguage') tables.add(table)
      if (table === node) return add(node, 'pieces', english)
    }
    const said = asPhrase(english, valuesOf(values, code))
    add(node, 'bare', english, path.parent.type === 'JSXAttribute' ? `{${said}}` : said)
  }
  const children = (path: NodePath<t.JSXElement> | NodePath<t.JSXFragment>): void => {
    const runs: Part[][] = [[]]
    for (const child of path.node.children) {
      const isPart =
        child.type === 'JSXText' ||
        (child.type === 'JSXExpressionContainer' &&
          child.expression.type !== 'JSXEmptyExpression' &&
          !/<[a-zA-Z>]|\bnull\b|undefined/.test(code.slice(child.start ?? 0, child.end ?? 0)))
      if (isPart) runs.at(-1)?.push(child as Part)
      else runs.push([])
    }
    for (const run of runs.map(withoutEnds)) {
      const first = run.findIndex((part) => part.type === 'JSXText' && hasLetters(part.value))
      if (first < 0) continue
      const values = run.flatMap((part) => (part.type === 'JSXExpressionContainer' ? [part.expression] : []))
      const names = valuesOf(values, code)
      let at = 0
      const whole = run.map((part) => (part.type === 'JSXText' ? drawn(part.value) : `{${names[at++]?.name}}`)).join('')
      const english = whole.trim()
      if (isSame.has(english)) continue
      const start = run[0]?.start ?? 0,
        end = run.at(-1)?.end ?? 0
      const hasWords = values.some((value) =>
        /(['`])[^'`]*\p{L}[^'`]*\1/u.test(code.slice(value.start ?? 0, value.end ?? 0)),
      )
      const node = run[first] as t.Node
      if (hasWords) {
        found.push({ is: 'pieces', english, line: lineOf(node) })
        continue
      }
      const before = /^\s*/.exec(code.slice(start, end))?.[0] ?? '',
        after = /\s*$/.exec(code.slice(start, end))?.[0] ?? ''
      const text = [
        before.includes('\n') ? before : '',
        whole.startsWith(' ') ? "{' '}" : '',
        `{${asPhrase(english, names)}}`,
        whole.endsWith(' ') ? "{' '}" : '',
        after.includes('\n') ? after : '',
      ].join('')
      found.push({ is: 'bare', english, line: lineOf(node), edits: [{ start, end, text }] })
    }
  }
  traverse(tree, {
    JSXElement: children,
    JSXFragment: children,
    CallExpression(path) {
      const callee = calleeOf(path.node, code),
        [first] = path.node.arguments
      if (saying.test(callee) && first?.type === 'StringLiteral') add(first, 'phrase', first.value)
      else if (saying.test(callee) && first?.type === 'ConditionalExpression')
        for (const one of [first.consequent, first.alternate])
          if (one.type === 'StringLiteral') add(one, 'phrase', one.value)
    },
    StringLiteral(path) {
      const isSure =
        path.parent.type === 'JSXAttribute' &&
        /^(aria-label|title|says|placeholder)$/.test(String(path.parent.name.name))
      if (isSure ? hasLetters(path.node.value) : isWords(path.node.value)) place(path, path.node.value, [])
    },
    TemplateLiteral(path) {
      const { quasis, expressions } = path.node,
        parts = quasis.map(({ value }) => value.cooked ?? '')
      const isGlued = /[a-zA-Z]{2,}:? ?$|^[ ,.:;“”()?]+[a-zA-Z]{2,}|^\p{Lu}\p{Ll}+ /u
      if (!parts.some((part) => isGlued.test(part)) || /[{<]|px|deg|\//.test(parts.join(' '))) return
      const inner = expressions.map((one) => code.slice(one.start ?? 0, one.end ?? 0))
      const names = valuesOf(expressions, code)
      const english = parts.map((part, at) => part + (names[at] === undefined ? '' : `{${names[at].name}}`)).join('')
      if (quietTemplates.test(english)) return
      if (inner.some((one) => /(['`])[^'`]*\p{L}[^'`]*\1|toLowerCase/u.test(one))) {
        if (sinkOf(path, code) !== 'quiet') add(path.node, 'pieces', english)
        return
      }
      place(path, english, expressions)
    },
  })
  for (const { start, end } of tables) {
    if (start == null || end == null) continue
    const init = code.slice(start, end),
      isObject = init.startsWith('{')
    found.push({
      is: 'bare',
      english: '',
      line: 0,
      edits: [
        { start, end: start, text: `perLanguage(() => ${isObject ? '(' : ''}` },
        { start: end, end, text: `${isObject ? ')' : ''})` },
      ],
    })
  }
  return found
}
