import { type MessageOf, type Plain, updating } from '@agent-whiteboard/react'

export const formatNames = ['png', 'jpeg', 'svg', 'pdf', 'pptx', 'csv', 'texts', 'board'] as const
export type Format = (typeof formatNames)[number]
export interface Exported {
  readonly says: string
  readonly leftOut: readonly string[]
}
export interface Model {
  readonly format: Format
  readonly what: 'all' | 'selected' | 'some'
  /** The frames that are ticked one by one. */
  readonly some: readonly string[]
  readonly scale: number
  readonly isClear: boolean
  readonly pages: 'one' | 'frames'
  readonly done: Exported | undefined
}
interface Messages {
  /** With what stands in the list. */
  readonly FormatPicked: { readonly said: string }
  readonly WhatPicked: { readonly said: string }
  readonly FrameTurned: { readonly id: string; readonly isOn: boolean }
  readonly ScalePicked: { readonly scale: number }
  readonly ClearTurned: { readonly isClear: boolean }
  readonly PagesPicked: { readonly said: string }
  readonly Began: Plain
  readonly Ended: { readonly done: Exported }
}
export type Message = MessageOf<Messages>
/** What goes into the file. Nothing means the whole board. */
export const idsOf = ({ what, some }: Model, chosen: readonly string[]): readonly string[] | undefined =>
  what === 'all' ? undefined : what === 'selected' ? chosen : some

export const begin = (chosen: readonly string[]): Model => ({
  ...{ format: 'png', what: chosen.length > 0 ? 'selected' : 'all', some: [] },
  ...{ scale: 2, isClear: false, pages: 'one', done: undefined },
})
export const update = updating<Model, never, Messages>({
  FormatPicked: (model, { said }) => [{ ...model, format: formatNames.find((one) => one === said) ?? 'png' }, []],
  WhatPicked: (model, { said }) => [{ ...model, what: said === 'some' || said === 'selected' ? said : 'all' }, []],
  FrameTurned: (model, { id, isOn }) => {
    const others = model.some.filter((one) => one !== id)
    return [{ ...model, some: isOn ? [...others, id] : others }, []]
  },
  ScalePicked: (model, { scale }) => [{ ...model, scale }, []],
  ClearTurned: (model, { isClear }) => [{ ...model, isClear }, []],
  PagesPicked: (model, { said }) => [{ ...model, pages: said === 'frames' ? 'frames' : 'one' }, []],
  Began: (model) => [{ ...model, done: undefined }, []],
  Ended: (model, { done }) => [{ ...model, done }, []],
})
