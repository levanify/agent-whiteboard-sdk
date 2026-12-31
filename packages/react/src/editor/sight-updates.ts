import { isRefusal, type Viewport, viewport } from '@agent-whiteboard/engine'
import type { Updates } from '../controls/model.ts'
import { reasonOf } from '../language/refusals.ts'
import type { Box, Point } from './chosen.ts'
import { type Command, type Model, refusing, viewOf } from './editor-model.ts'
import { type Camera, lookAt, middleOf, type Size, sightOf } from './sight.ts'

/** What moves the view of the board. */
export interface SightMessages {
  /** The canvas has a size, or another one. When the board opens it is also where to look from. */
  readonly Measured: { readonly size: Size; readonly sight: Camera | undefined }
  /** The wheel turned over this point of the canvas, by so many pixels. */
  readonly Wheeled: { readonly at: Point; readonly by: Point; readonly zooms: boolean; readonly size: Size }
  readonly Went: { readonly to: Camera }
  readonly Centred: { readonly on: Point }
  /** What is written has to go down this far, to show above the keyboard of a phone. */
  readonly KeyboardCame: { readonly down: number }
  readonly Scaled: { readonly by: number }
  readonly ZoomSet: { readonly zoom: number }
  /** Goes to a box, and stays as close as it is if the box can be read from there. */
  readonly Looked: { readonly box: Box }
  /** Shows what was just added, whole. */
  readonly ShownWhole: { readonly box: Box }
  /** Shows all of a box, no closer than `most`. */
  readonly Fitted: { readonly box: Box; readonly most: number }
  /** Moves only if the middle of the box is out of sight. */
  readonly Revealed: { readonly box: Box }
}
export const zoomWithin = (zoom: number): number => Math.max(1 / 64, Math.min(64, zoom))
const cameraOf = ({ camera }: Viewport): Camera => ({ center: camera.center, zoom: camera.zoom })
const from = (model: Model, sight: Camera) => [{ ...model, sight }, []] as const

export const sightUpdates: Updates<Model, Command, SightMessages> = {
  Measured: (model, { size, sight }) => {
    const isSame = model.size.width === size.width && model.size.height === size.height
    if (isSame && sight === undefined) return [model, []]
    return [{ ...model, size: isSame ? model.size : size, sight: sight ?? model.sight }, []]
  },
  Wheeled: (model, { at, by, zooms, size }) => {
    const now = viewport({ ...model.sight, ...size })
    if (isRefusal(now)) return [model, []]
    const next = zooms
      ? now.zoomAt({ ...at, space: 'pixel' }, zoomWithin(model.sight.zoom * Math.exp(-by.y / 300)))
      : now.pan({ space: 'pixel', x: -by.x, y: -by.y })
    return isRefusal(next) ? [model, []] : from(model, cameraOf(next))
  },
  Went: (model, { to }) => from(model, to),
  Centred: (model, { on }) => from(model, { center: on, zoom: model.sight.zoom }),
  KeyboardCame: (model, { down }) => {
    const { center, zoom } = model.sight
    return from(model, { center: { x: center.x, y: center.y - down / zoom }, zoom })
  },
  Scaled: (model, { by }) => {
    const { width, height } = model.size,
      next = viewOf(model).zoomAt({ x: width / 2, y: height / 2, space: 'pixel' }, zoomWithin(model.sight.zoom * by))
    return isRefusal(next) ? [refusing(model, reasonOf(next)), []] : from(model, cameraOf(next))
  },
  ZoomSet: (model, { zoom }) => from(model, { center: model.sight.center, zoom: zoomWithin(zoom) }),
  Looked: (model, { box }) => from(model, lookAt(box, model.size, model.sight.zoom)),
  // On a phone, where a whole board is tiny, also large enough to go on with.
  ShownWhole: (model, { box }) => from(model, (model.touches ? lookAt : sightOf)(box, model.size, model.sight.zoom)),
  Fitted: (model, { box, most }) => from(model, sightOf(box, model.size, most)),
  Revealed: (model, { box }) => {
    const { x, y } = middleOf(box),
      { left, right, top, bottom } = viewOf(model).region
    const isInSight = x >= left && x <= right && y >= top && y <= bottom
    return isInSight ? [model, []] : from(model, { center: { x, y }, zoom: model.sight.zoom })
  },
}
