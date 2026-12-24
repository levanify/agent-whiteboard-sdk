export interface Frame {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export type Paint =
  | { readonly kind: 'solid'; readonly colour: string; readonly opacity?: number }
  | {
      readonly kind: 'linear'
      readonly from: readonly [number, number]
      readonly to: readonly [number, number]
      readonly stops: readonly { readonly at: number; readonly colour: string; readonly opacity?: number }[]
    }
  | {
      readonly kind: 'radial'
      readonly centre: readonly [number, number]
      readonly radius: number
      readonly stops: readonly { readonly at: number; readonly colour: string; readonly opacity?: number }[]
    }
export interface Stroke {
  readonly colour: string
  readonly width: number
  readonly dash?: readonly number[]
  readonly cap?: 'butt' | 'round' | 'square'
  readonly join?: 'miter' | 'round' | 'bevel'
  readonly opacity?: number
}
export interface Glyph {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly advance: number
  readonly from: number
}
export interface FontKey {
  readonly family: string
  readonly bold: boolean
  readonly italic: boolean
}

export interface Tile {
  readonly frame: Frame
  readonly flip?: 'x' | 'y' | 'xy'
}
export type Recolouring =
  | { readonly kind: 'two_tones'; readonly dark: string; readonly light: string }
  | { readonly kind: 'grey' }
  | { readonly kind: 'black_and_white'; readonly from: number }
  | { readonly kind: 'light'; readonly bright: number; readonly contrast: number }
  | { readonly kind: 'replaced'; readonly colour: string; readonly to: string; readonly opacity: number }
  | { readonly kind: 'one_colour'; readonly colour: string }
  | { readonly kind: 'tinted'; readonly hue: number; readonly share: number }
  | { readonly kind: 'shifted'; readonly hue: number; readonly full: number; readonly light: number }

export type Instruction =
  | {
      readonly kind: 'path'
      readonly path: string
      readonly fill?: Paint
      readonly stroke?: Stroke
      readonly evenOdd?: boolean
      readonly of?: string
    }
  | {
      readonly kind: 'glyphs'
      readonly font: FontKey
      readonly size: number
      readonly colour: string
      readonly opacity?: number
      readonly text: string
      readonly glyphs: readonly Glyph[]
      readonly of?: string
    }
  | {
      readonly kind: 'picture'
      readonly media: string
      readonly frame: Frame
      readonly crop?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
      readonly opacity?: number
      readonly recolour?: readonly Recolouring[]
      readonly tile?: Tile
      readonly of?: string
    }
  | {
      readonly kind: 'clip'
      readonly path: string
      readonly evenOdd?: boolean
      readonly inside: readonly Instruction[]
    }
  | {
      readonly kind: 'group'
      readonly matrix: Matrix
      readonly opacity?: number
      readonly inside: readonly Instruction[]
      readonly of?: string
    }
  | { readonly kind: 'link'; readonly frame: Frame; readonly to: string }

export interface PageDrawing {
  readonly sourceNumber?: number
  readonly title: string
  readonly width: number
  readonly height: number
  readonly instructions: readonly Instruction[]
  readonly notExact: readonly string[]
}
export interface Media {
  readonly bytes: Uint8Array
  readonly type: string
}
export interface PagePoint {
  readonly page: number
  readonly x: number
  readonly y: number
}
export interface PageHeading extends PagePoint {
  readonly title: string
  readonly level: number
}
export interface PagePlaces {
  readonly headings: () => readonly PageHeading[]
  readonly named: (name: string) => PagePoint | undefined
}
export interface Pages {
  readonly places?: PagePlaces
  readonly count: number
  readonly page: (index: number) => PageDrawing | undefined
  readonly media: (path: string) => Media | undefined
}
