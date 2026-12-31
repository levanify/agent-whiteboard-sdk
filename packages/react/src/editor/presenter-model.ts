import { extentOf, type Step as Place, partsOf, slidesOf, stepBack, stepOn } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'
import type { Box } from './chosen.ts'
import type { WorldFrame } from './frame-properties.tsx'
import { type Move, moveFrom, type Size, slideSight } from './sight.ts'

export interface Model {
  readonly place: Place
  /** How the slide that is shown now came in. */
  readonly move: Move | undefined
  readonly size: Size
  readonly notes: boolean
}
/** The slides as they are now, and what appears on each of them one after another. */
export interface Deck {
  readonly slides: readonly { readonly id: string; readonly box: Box; readonly parts: readonly string[] }[]
}
export type Way = 'on' | 'back' | 'first' | 'last'
/** The slide itself is a drawing. A screen reader hears which one it is, and each part as it appears. */
export type Command =
  | { readonly _tag: 'SaySlide'; readonly id: string; readonly at: number; readonly slides: number }
  | { readonly _tag: 'SayPart'; readonly id: string }
interface Messages {
  readonly Measured: { readonly size: Size }
  readonly NotesTurned: Plain
  readonly Went: { readonly way: Way; readonly deck: Deck }
}
export type Message = MessageOf<Messages>

export const deckOf = (frames: readonly WorldFrame[]): Deck => ({
  slides: slidesOf(frames).map((slide) => ({ id: slide.id, box: extentOf(slide), parts: partsOf(slide, frames) })),
})
const countsOf = ({ slides }: Deck): readonly number[] => slides.map(({ parts }) => parts.length)
/** Where the presentation is. Somebody may delete slides meanwhile. */
export function placeIn({ slides }: Deck, { at: asked, shown }: Place): Place {
  const at = Math.max(0, Math.min(asked, slides.length - 1))
  return { at, shown: Math.min(shown, slides[at]?.parts.length ?? 0) }
}
/** The place one step on or back, or nothing at the end. */
export function nextPlace(deck: Deck, place: Place, way: Way): Place | undefined {
  const counts = countsOf(deck),
    now = placeIn(deck, place)
  switch (way) {
    case 'on':
      return stepOn(counts, now)
    case 'back':
      return stepBack(counts, now)
    case 'first':
      return { at: 0, shown: 0 }
    case 'last':
      return { at: counts.length - 1, shown: counts.at(-1) ?? 0 }
  }
}

export const begin = (size: Size): Model => ({ place: { at: 0, shown: 0 }, move: undefined, size, notes: false })
export const update = updating<Model, Command, Messages>({
  Measured: (model, { size }) => [
    size.width === model.size.width && size.height === model.size.height ? model : { ...model, size },
    [],
  ],
  NotesTurned: (model) => [{ ...model, notes: !model.notes }, []],
  Went(model, { way, deck }) {
    const place = nextPlace(deck, model.place, way),
      { at, shown } = placeIn(deck, model.place)
    if (place === undefined) return [model, []]
    const from = deck.slides[at],
      to = deck.slides[place.at]
    if (from === undefined || to === undefined) return [{ ...model, place }, []]
    if (place.at === at)
      return [{ ...model, place }, from.parts.slice(shown, place.shown).map((id) => ({ _tag: 'SayPart', id }))]
    return [
      { ...model, place, move: moveFrom(slideSight(from.box, model.size), slideSight(to.box, model.size)) },
      [{ _tag: 'SaySlide', id: to.id, at: place.at, slides: deck.slides.length }],
    ]
  },
})
