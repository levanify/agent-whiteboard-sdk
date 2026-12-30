import { nameIn, phrase } from './phrase.ts'
import { language, wordFor } from './speaking.ts'

/** The whole of a refusal is worded for agents, in English. What kind it is can be said in every language. */
const byCode: Readonly<Record<string, () => string>> = {
  changed_since: () => phrase('Somebody changed the same thing in the meantime'),
  locked: () => phrase('It is locked. Unlock it first'),
  deleted: () => phrase('It was deleted'),
  not_allowed: () => phrase('You may not do this'),
  not_yours: () => phrase('It belongs to somebody else'),
  not_there: () => phrase('It is not there any more'),
  resolved: () => phrase('This comment is resolved'),
  too_large: () => phrase('It is too large'),
  too_many: () => phrase('That is too many at a time'),
  signed_out: () => phrase('Sign in first'),
  upstream: () => phrase('Something went wrong here. Try again'),
  broken: () => phrase('Something went wrong here. Try again'),
}
/**
 * Why something was not done, for a person. In another language by its own words if we have them, and otherwise by its
 * kind. What is `invalid` or `unsupported` stays in English, because only its words say what is wrong.
 */
export const reasonOf = ({ refused, message }: { readonly refused: string; readonly message: string }): string =>
  language() === 'en' || wordFor(message) !== undefined ? nameIn(message) : (byCode[refused]?.() ?? message)
