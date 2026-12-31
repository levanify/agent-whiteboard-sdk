import { ifReads, webLink } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'
import { type EndCommand, type Ending, type EndMessages, kept, left } from './ending-updates.ts'
import { wholeLink } from './style-controls.tsx'

/** The looks of the letters at the cursor. */
export type On = Readonly<Partial<Record<'bold' | 'italic' | 'underline' | 'strike' | 'link', boolean>>>
/** What the field on a frame knows. The words themselves are only in the page until they are kept. */
export interface Model extends Ending {
  readonly on: On
  readonly isEmpty: boolean
  /** The words that become a link, while its address is written. */
  readonly asking: Range | undefined
  readonly address: string
}
export type Command =
  EndCommand | { readonly _tag: 'MakeLink'; readonly on: Range; readonly link: string; readonly words: string }
interface Messages extends EndMessages {
  readonly LookRead: { readonly on: On }
  readonly Written: { readonly isEmpty: boolean }
  readonly LinkAsked: { readonly on: Range }
  readonly AddressWritten: { readonly address: string }
  readonly LinkMade: Plain
  readonly LinkLeft: Plain
}
export type Message = MessageOf<Messages>
const names = ['bold', 'italic', 'underline', 'strike', 'link'] as const
/** The address as a link, or nothing while it is none. */
export function linkOf(address: string): string | undefined {
  const link = wholeLink(address.trim())
  return link !== null && ifReads(webLink, link) !== undefined ? link : undefined
}

export const begin = (label: string, opened: string | undefined): Model => ({
  ...{ on: {}, isEmpty: label === '', asking: undefined, address: '' },
  ...{ opened, told: undefined },
})
export const update = updating<Model, Command, Messages>({
  LookRead: (model, { on }) => [names.every((name) => model.on[name] === on[name]) ? model : { ...model, on }, []],
  Written: (model, { isEmpty }) => [model.isEmpty === isEmpty ? model : { ...model, isEmpty }, []],
  LinkAsked: (model, { on }) => [{ ...model, asking: on }, []],
  AddressWritten: (model, { address }) => [{ ...model, address }, []],
  LinkMade(model) {
    const link = linkOf(model.address)
    if (model.asking === undefined || link === undefined) return [model, []]
    return [
      { ...model, asking: undefined, address: '' },
      [{ _tag: 'MakeLink', on: model.asking, link, words: model.address.trim() }],
    ]
  },
  LinkLeft: (model) => [{ ...model, asking: undefined }, [{ _tag: 'FocusField' }]],
  Kept: kept,
  Left: left,
})
