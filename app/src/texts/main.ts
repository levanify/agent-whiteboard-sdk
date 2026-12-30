import { spawnSync } from 'node:child_process'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { names } from '../../../packages/react/src/language/names.ts'
import { type Edit, textsIn } from './read.ts'
import { Dictionaries, filledIn, foreign, type Used } from './words.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url)),
  read = (file: string) => readFileSync(root + file, 'utf8')
const parts = [
  { folder: 'packages/react/src/', from: '../language/phrase.ts', words: 'packages/react/src/language/' },
  { folder: 'app/src/page/', from: '@agent-whiteboard/react', words: 'app/src/page/language/' },
] as const
type Part = (typeof parts)[number]
const filesOf = ({ folder }: Part): readonly string[] =>
  globSync(`${folder}**/*.{ts,tsx}`, { cwd: root })
    .filter((file) => !/\.test(ing)?\.ts$/.test(file) && !file.includes('/language/'))
    .sort()

const applied = (code: string, edits: readonly Edit[]): string =>
  edits
    .toSorted((a, b) => b.start - a.start || b.end - a.end)
    .reduce((now, { start, end, text }) => now.slice(0, start) + text + now.slice(end), code)

/** The files of `language/` that say something themselves. */
const withTexts = ['refusals.ts', 'table-words.ts'].map((file) => `packages/react/src/language/${file}`)
/** The words of `language/` that a file uses, and where each of them is. */
const helpers = {
  'phrase.ts': ['phrase', 'nameIn', 'nameWithin', 'keyName', 'allOf', 'dated', 'perLanguage'],
  'phrase-with.tsx': ['phraseWith'],
  'refusals.ts': ['reasonOf'],
  'speaking.ts': ['language', 'type Language'],
} as const
function withImports(part: Part, file: string, code: string): string {
  const lines = Object.entries(helpers).flatMap(([place, all]) => {
    const used = all.filter((name) => {
      const word = name.replace('type ', '')
      const isUsed = name.startsWith('type ') ? new RegExp(`: ${word}\\b`) : new RegExp(`(?<![.\\w])${word}\\(`)
      return (
        isUsed.test(code) && !new RegExp(`import (type )?\\{[^}]*\\b${word}\\b|(const|function) ${word}\\b`).test(code)
      )
    })
    if (used.length === 0) return []
    const up = '../'.repeat(file.slice(part.folder.length).split('/').length - 1) || './'
    const from = part.folder === 'app/src/page/' ? part.from : `${up}language/${place}`
    return [`import { ${used.join(', ')} } from '${from}'\n`]
  })
  return lines.join('') + code
}

/** Puts in what a person had to write, in `by-hand.txt`. */
function byHand(changed: Set<string>): readonly string[] {
  const missed: string[] = []
  let file = ''
  for (const block of read('app/src/texts/by-hand.txt').split(/^(?=@@ |<<<$)/m)) {
    const named = /^@@ (.*)/.exec(block)?.[1]
    if (named !== undefined) file = named
    for (const [, line] of block.matchAll(/^\+ (import .*)$/gm))
      if (line !== undefined && !read(file).includes(line)) writeFileSync(root + file, `${line}\n${read(file)}`)
    const [, from, to] = /^<<<\n([\s\S]*?)\n===\n([\s\S]*?)\n?>>>/.exec(block) ?? []
    if (from === undefined || to === undefined) continue
    if (to.includes(from)) throw new Error(`${file}: with this entry in, it would go in again: ${from}`)
    const code = read(file)
    if (code.split(from).length === 2) {
      writeFileSync(
        root + file,
        code.replace(from, () => to),
      )
      changed.add(file)
    } else missed.push(`${file}: ${from.trim().split('\n')[0]}`)
  }
  return missed
}
/** Puts the lines and the imports in order. */
const tidied = (files: readonly string[]) =>
  spawnSync('pnpm', ['exec', 'biome', 'check', '--write', '--log-level=error', '--diagnostic-level=error', ...files], {
    cwd: root,
    stdio: 'inherit',
  })
function moveOver(): void {
  const changed = new Set<string>(),
    missed = byHand(changed)
  for (const part of parts)
    for (const file of filesOf(part)) {
      const code = read(file),
        next = withImports(
          part,
          file,
          applied(
            code,
            textsIn(file, code).flatMap(({ edits = [] }) => edits),
          ),
        )
      if (next === code) continue
      writeFileSync(root + file, next)
      changed.add(file)
    }
  if (changed.size > 0) tidied([...changed])
  console.log(`Moved the texts of ${changed.size} files.`)
  // When nothing went in, all of it is in already.
  if (missed.length > 0 && changed.size > 0)
    console.log(
      `\nNot put in from by-hand.txt, because the code is another now. Write the entry anew, or take it away if the text is said already:\n  ${missed.join('\n  ')}`,
    )
}

/** Every text that needs a word, by where its words are kept, and what is wrong with the code. */
function look(): { readonly wrong: readonly string[]; readonly used: Readonly<Record<string, readonly Used[]>> } {
  const wrong: string[] = [],
    used: Record<string, Used[]> = {},
    seen = new Set<string>()
  for (const part of parts) {
    const mine: Used[] =
      part === parts[0] ? names.map((english) => ({ english, at: 'packages/react/src/language/names.ts' })) : []
    for (const file of [...filesOf(part), ...(part === parts[0] ? withTexts : [])])
      for (const { is, english, line } of textsIn(file, read(file))) {
        const at = `${file}:${line}`
        if (is === 'bare' && english !== '') wrong.push(tell.bare(at, english))
        else if (is === 'pieces') wrong.push(tell.pieces(at, english))
        if (english !== '' && is !== 'pieces') mine.push({ english, at })
      }
    used[part.words] = mine.filter(({ english }) => !seen.has(english) && seen.add(english))
  }
  return { wrong, used }
}
const tell = {
  bare: (at: string, english: string) =>
    `${at}: “${english}” is not said through \`phrase\`, so it stays English. Run \`pnpm texts\`. If nobody reads it, name it in app/src/texts/rules.ts`,
  pieces: (at: string, english: string) =>
    `${at}: “${english}” is put together from pieces, which other languages put in another order. Write whole sentences: phrase('{count} frame|{count} frames', { count })`,
}

const [mode = '', list = ''] = process.argv.slice(2)
if (!['', '--check', '--missing', '--fill'].includes(mode)) {
  console.error('Run `pnpm texts`, or `pnpm texts --check`, `--missing` or `--fill <file>`')
  process.exit(1)
}
if (mode === '') moveOver()
const { wrong, used } = look(),
  dictionaries = await Dictionaries.read(
    root,
    parts.map(({ words }) => words),
  )
if (mode === '--missing') {
  console.log(['# English', ...foreign].join(' ¦ '))
  for (const line of dictionaries.missing(used)) console.log(line)
  process.exit(0)
}
if (mode !== '--check') {
  const changed = dictionaries.settle(used, filledIn(mode === '--fill' ? readFileSync(list, 'utf8') : ''))
  if (changed.length > 0) tidied(changed)
}
const all = [...wrong, ...dictionaries.faults(used)]
for (const one of all) console.error(one)
if (all.length > 0) {
  console.error(
    `\n${all.length} to do before every language is whole. What has no words shows in English until then. \`pnpm texts --missing > list.txt\` lists it, and after you filled in the list \`pnpm texts --fill list.txt\` puts it in. See “Other languages” in docs/developers.md`,
  )
  process.exit(1)
}
console.log('Every text has its words in every language.')
