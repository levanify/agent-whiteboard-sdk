import type { FontKey } from '../model/drawing.ts'

export interface TextRun {
  readonly text: string
  readonly language?: string | undefined
  readonly font: FontKey
  readonly size: number
  readonly colour: string
  readonly opacity?: number | undefined
  readonly underline?: 'single' | 'double' | 'heavy' | 'dotted' | 'dashed' | 'wavy' | undefined
  readonly strike?: 'single' | 'double' | undefined
  readonly raise?: number | undefined
  readonly spacing?: number | undefined
  readonly caps?: 'all' | 'small' | undefined
  readonly highlight?: string | undefined
  readonly link?: string | undefined
  readonly kerning?: boolean | undefined
  readonly of?: string | undefined
  readonly box?: { readonly width: number; readonly height: number } | undefined
}
export type LineSpacing = { readonly kind: 'percent' | 'exactly' | 'at_least'; readonly value: number }
export interface TabStop {
  readonly at: number
  readonly align: 'left' | 'center' | 'right' | 'decimal'
  readonly leader?: string | undefined
}
export interface Bullet {
  readonly text: string
  readonly font: FontKey
  readonly size: number
  readonly colour: string
}
export interface Paragraph {
  readonly runs: readonly TextRun[]
  readonly hyphenation?:
    | { readonly language: 'en-US'; readonly zone: number; readonly exceptions: readonly string[] }
    | undefined
  readonly empty: { readonly font: FontKey; readonly size: number }
  readonly align: 'left' | 'center' | 'right' | 'justify' | 'distributed'
  readonly left: number
  readonly right: number
  readonly first: number
  readonly bullet?: Bullet | undefined
  readonly line: LineSpacing
  readonly before: number
  readonly after: number
  readonly tabs: readonly TabStop[]
  readonly tabEvery: number
  readonly marginTabs?: ReadonlyMap<number, Pick<TabStop, 'align' | 'leader'>> | undefined
  readonly rightToLeft: boolean
  readonly justify?: { readonly alsoBeforeBreaks: boolean; readonly narrowestSpace: number } | undefined
}
export const raisedSize = 2 / 3
export const smallCapital = 0.8
export const plainParagraph = (runs: readonly TextRun[], more: Partial<Paragraph> = {}): Paragraph => ({
  runs,
  empty: { font: runs[0]?.font ?? { family: 'Arial', bold: false, italic: false }, size: runs[0]?.size ?? 11 },
  align: 'left',
  left: 0,
  right: 0,
  first: 0,
  line: { kind: 'percent', value: 100 },
  before: 0,
  after: 0,
  tabs: [],
  tabEvery: 36,
  rightToLeft: false,
  ...more,
})
