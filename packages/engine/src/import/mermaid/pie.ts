import { refuse } from '../../kernel/define/refusal.ts'
import type { Notes } from '../notes.ts'
import { isSpoken, linesOf, type No, type Opened, strange } from './source.ts'
import { wordsOf } from './words.ts'

export interface ReadPie {
  readonly kind: 'pie'
  readonly title: string | undefined
  readonly parts: readonly (readonly [label: string, value: number])[]
}
const most = 256
export function readPie({ header, body, title }: Opened, notes: Notes): ReadPie | No {
  const parts: ReadPie['parts'][number][] = [],
    first = header.replace(/^pie\s*/, '')
  let name = title
  for (const whole of [first, ...linesOf(body)]) {
    // The numbers are in the table beside the chart in any case.
    const line = whole.trim().replace(/^showData\s*/, '')
    if (line === '' || isSpoken(line, notes)) continue
    if (/^title\s/.test(line)) {
      name = wordsOf(line.slice(6), notes)?.label ?? name
      continue
    }
    const [, label = '', value] = /^"([^"]+)"\s*:\s*(\d{1,15}(?:\.\d{1,15})?)$/.exec(line) ?? []
    if (value === undefined) return strange(line, 'A pie takes parts such as "Dogs" : 386')
    parts.push([wordsOf(`"${label}"`, notes)?.label ?? label, Number(value)])
    if (parts.length > most) return refuse('invalid', `A pie has at most ${most} parts here`)
  }
  return parts.length === 0
    ? refuse('invalid', 'Write at least one part, such as "Dogs" : 386')
    : { kind: 'pie', title: name, parts }
}
