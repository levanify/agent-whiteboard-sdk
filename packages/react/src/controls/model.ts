/** What a message leads to: the next model, and what has to be done outside it, as data. */
export type Step<Model, Command> = readonly [model: Model, commands: readonly Command[]]
/** One of the messages in a list of names with what each of them tells. */
export type MessageOf<Messages, Name extends keyof Messages = keyof Messages> = {
  readonly [One in Name]: { readonly _tag: One } & Messages[One]
}[Name]
/** A message that tells nothing but its name. */
export type Plain = Readonly<Record<never, never>>
export type Updates<Model, Command, Messages> = {
  readonly [Name in keyof Messages]: (model: Model, message: MessageOf<Messages, Name>) => Step<Model, Command>
}
/** One pure function for all messages, from one for each of them. */
export function updating<Model, Command, Messages>(
  updates: Updates<Model, Command, Messages>,
): (model: Model, message: MessageOf<Messages>) => Step<Model, Command> {
  return <Name extends keyof Messages>(model: Model, message: MessageOf<Messages, Name>) =>
    updates[message._tag](model, message)
}
