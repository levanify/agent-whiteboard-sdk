import type { WrittenRun } from '../model/run.ts'
import { isDark } from './ink.ts'

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '))
const cLike = words(
  'abstract as async await bool boolean break byte case catch chan char class const continue crate def default defer delete do double else enum export extends extern false final finally float fn for foreach from func function go goto if impl implements import in instanceof int interface internal is let long loop map match mod module move mut namespace new nil none null of operator override package private protected pub public readonly ref return sealed select self short signed sizeof static string struct super switch template this throw throws trait true try type typeof undefined union unsafe unsigned use using val var virtual void volatile when where while with yield',
)
interface Family {
  readonly names: ReadonlySet<string>
  readonly comment: string
  readonly text: string
  readonly keywords: ReadonlySet<string>
  readonly anyCase?: true
}
const quotes = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`,
  toEnd = String.raw`/\*[^]*?(?:\*/|$)`
const families: readonly Family[] = [
  {
    names: words('python py'),
    comment: '#.*',
    text: String.raw`"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|${quotes}`,
    keywords: words(
      'and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield',
    ),
  },
  {
    names: words('bash sh shell zsh ruby rb yaml yml toml r perl make makefile dockerfile'),
    comment: String.raw`(?<!\S)#.*`,
    text: quotes,
    keywords: words(
      'and begin break case class continue def do done echo elif else elsif end ensure esac exit export false fi for function if in local module next nil not null or require rescue return self set shift super then true unless until when while yield ARG CMD COPY ENTRYPOINT ENV EXPOSE FROM RUN USER VOLUME WORKDIR',
    ),
  },
  {
    names: words('sql'),
    comment: `--.*|${toEnd}`,
    text: `'(?:''|[^'])*'`,
    anyCase: true,
    keywords: words(
      'add all alter and as asc begin between by case check commit constraint create cross default delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then true false union unique update using values view when where with',
    ),
  },
  { names: words('html xml svg'), comment: '<!--[^]*?(?:-->|$)', text: quotes, keywords: words('') },
  { names: words('css json'), comment: toEnd, text: quotes, keywords: words('true false null important') },
  // A lone ' starts a lifetime in Rust.
  { names: words('rust rs'), comment: `//.*|${toEnd}`, text: String.raw`"(?:\\.|[^"\\])*"`, keywords: cLike },
]
const other: Family = {
  names: words(''),
  comment: `//.*|${toEnd}`,
  text: `${quotes}|${String.raw`\`(?:\\.|[^\`\\])*\``}`,
  keywords: cLike,
}
const none = words('text plain txt markdown md')

const light = { comment: '#6a737d', text: '#11734a', number: '#b25e09', keyword: '#7a3ff2' },
  dark = { comment: '#9aa7b5', text: '#8fd6ae', number: '#ffc27a', keyword: '#c9b2ff' }

/** Code in parts of one colour. It knows comments, strings, numbers and the words of the usual languages. */
export function colouredCode(code: string, language: string | undefined, fill: string): readonly WrittenRun[] {
  const name = language?.trim().toLowerCase()
  if (name === undefined || none.has(name)) return [{ text: code }]
  const { comment, text, keywords, anyCase } = families.find(({ names }) => names.has(name)) ?? other,
    colours = isDark(fill) ? dark : light
  const pattern = new RegExp(
    String.raw`(?<comment>${comment})|(?<text>${text})|(?<number>(?<![\w.])\d[\w.]*)|(?<word>[A-Za-z_$][\w$]*)`,
    'g',
  )
  const runs: WrittenRun[] = []
  let at = 0
  for (const { 0: found, index, groups = {} } of code.matchAll(pattern)) {
    const word = groups['word']
    const colour =
      groups['comment'] !== undefined
        ? colours.comment
        : groups['text'] !== undefined
          ? colours.text
          : groups['number'] !== undefined
            ? colours.number
            : word !== undefined && keywords.has(anyCase === true ? word.toLowerCase() : word)
              ? colours.keyword
              : undefined
    if (colour === undefined) continue
    if (index > at) runs.push({ text: code.slice(at, index) })
    runs.push({ text: found, colour })
    at = index + found.length
  }
  runs.push({ text: code.slice(at) })
  return runs
}
/** Tabs as spaces up to the next column that is a multiple of four. The label itself keeps the tabs. */
export function withoutTabs(runs: readonly WrittenRun[]): readonly WrittenRun[] {
  let column = 0
  return runs.map((run) => {
    let text = ''
    for (const letter of run.text) {
      const shown = letter === '\t' ? ' '.repeat(4 - (column % 4)) : letter
      column = letter === '\n' || letter === '\r' ? 0 : column + shown.length
      text += shown
    }
    return { ...run, text }
  })
}
