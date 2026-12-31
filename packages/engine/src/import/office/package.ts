import { attribute, childrenOf, type Element } from '../../xml/element.ts'
import { officeXml, partText } from './office-xml.ts'
import { Clock, Unreadable } from './unreadable.ts'
import { Zip } from './unzip.ts'

export interface Relation {
  /** The last word of its type, such as "slideLayout". */
  readonly type: string
  /** The name of a part in this file, or an address if it is outside. */
  readonly target: string
  readonly isOutside: boolean
}
export type Relations = ReadonlyMap<string, Relation>
export type OfficeKind = 'pptx' | 'xlsx' | 'docx'
const largestFile = 100 * 1024 * 1024,
  /** Of XML that is read as a whole. A sheet is read row by row and can be longer. */
  mostText = 24 * 1024 * 1024
const mains: readonly (readonly [RegExp, OfficeKind])[] = [
  [/presentationml/, 'pptx'],
  [/ms-powerpoint/, 'pptx'],
  [/spreadsheetml/, 'xlsx'],
  [/ms-excel\.sheet\.macro/, 'xlsx'],
  [/wordprocessingml/, 'docx'],
  [/ms-word/, 'docx'],
]

/** Where a part is that is named from another one. It stays inside the file, however many steps up it asks for. */
function resolved(base: string, target: string): string {
  const steps = target.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const step of target.split(/[?#]/)[0]?.split('/') ?? []) {
    if (step === '..') steps.pop()
    else if (step !== '.' && step !== '') steps.push(step)
  }
  return steps.join('/')
}

/** A Word, Excel or PowerPoint file: parts in a zip file that point to each other. */
export class OfficePackage {
  readonly kind: OfficeKind
  readonly main: string
  readonly clock: Clock
  readonly #zip: Zip
  readonly #parts = new Map<string, Promise<Element | undefined>>()
  readonly #relations = new Map<string, Promise<Relations>>()
  private constructor(kind: OfficeKind, main: string, zip: Zip, clock: Clock) {
    this.kind = kind
    this.main = main
    this.clock = clock
    this.#zip = zip
  }
  static async open(bytes: Uint8Array, now: () => number): Promise<OfficePackage> {
    if (bytes.length > largestFile) throw new Unreadable('too_large', 'Choose a file of at most 100 MB')
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
      throw new Unreadable(
        'unsupported',
        'This file has a password, or it is in the format from before 2007. Save it as .docx, .xlsx or .pptx without a password first',
      )
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
      throw new Unreadable(
        'invalid',
        'This is not a Word, Excel or PowerPoint file. The text of a table goes in as CSV',
      )
    const zip = new Zip(bytes),
      reading = new OfficePackage('docx', '', zip, new Clock(now)),
      types = await reading.xml('[Content_Types].xml')
    const [, main] = [...(await reading.relations(''))].find(([, { type }]) => type === 'officeDocument') ?? [],
      said = childrenOf(types, 'ct:Override').find(
        (one) => attribute(one, 'PartName')?.replace(/^\//, '').toLowerCase() === main?.target.toLowerCase(),
      ),
      kind = mains.find(([shape]) => shape.test(attribute(said, 'ContentType') ?? ''))?.[1]
    if (main === undefined || kind === undefined)
      throw new Unreadable(
        'unsupported',
        zip.has('mimetype') || zip.has('xl/workbook.bin')
          ? 'Save this file as .docx, .xlsx or .pptx first'
          : 'This is not a Word, Excel or PowerPoint file. The text of a table goes in as CSV',
      )
    return new OfficePackage(kind, main.target, zip, reading.clock)
  }
  has(name: string): boolean {
    return this.#zip.has(name)
  }
  sizeOf(name: string): number {
    return this.#zip.sizeOf(name)
  }
  get hasMacros(): boolean {
    return this.#zip.names.some((name) => name.endsWith('vbaproject.bin'))
  }
  bytes(name: string): Promise<Uint8Array | undefined> {
    this.clock.check()
    return this.#zip.read(name)
  }
  async text(name: string): Promise<string | undefined> {
    const bytes = await this.bytes(name)
    return bytes && partText(bytes)
  }
  xml(name: string): Promise<Element | undefined> {
    const known = this.#parts.get(name),
      read = async () => {
        const text = await this.text(name)
        if (text !== undefined && text.length > mostText)
          throw new Unreadable('too_large', 'One page of this file is too large to read. Split it first')
        return text === undefined ? undefined : officeXml(text)
      }
    const part = known ?? read()
    this.#parts.set(name, part)
    return part
  }
  /** What a part points to, by the ID it uses for it. */
  relations(name: string): Promise<Relations> {
    const known = this.#relations.get(name),
      cut = name.lastIndexOf('/') + 1,
      read = async () => {
        const list = await this.xml(`${name.slice(0, cut)}_rels/${name.slice(cut)}.rels`)
        return new Map(
          childrenOf(list, 'rel:Relationship').map((one): [string, Relation] => {
            const target = attribute(one, 'Target') ?? '',
              isOutside = attribute(one, 'TargetMode') === 'External'
            const type = attribute(one, 'Type')?.split('/').at(-1) ?? ''
            return [
              attribute(one, 'Id') ?? '',
              { type, target: isOutside ? target : resolved(name, target), isOutside },
            ]
          }),
        )
      }
    const relations = known ?? read()
    this.#relations.set(name, relations)
    return relations
  }
  async related(name: string, type: string): Promise<string | undefined> {
    for (const one of (await this.relations(name)).values()) if (one.type === type && !one.isOutside) return one.target
    return undefined
  }
}
