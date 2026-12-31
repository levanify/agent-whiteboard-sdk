import type { Context } from '../../kernel/define/edit.ts'
import { PersonId, UserText } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/read-as.ts'
import type { Mentions } from '../model/margin.ts'

interface Named {
  readonly id: string
  readonly name: string
}
export interface Mention<Person extends Named = Named> {
  readonly from: number
  readonly to: number
  /** More than one if they have the same name. */
  readonly people: readonly Person[]
}
const partOfWord = /[\p{L}\p{N}_]/u

/** Every @name in the text that is one of these people. The longest name wins, so @Ann Lee is not @Ann. */
export function mentionsIn<Person extends Named>(text: string, people: readonly Person[]): readonly Mention<Person>[] {
  const found: Mention<Person>[] = []
  for (let from = text.indexOf('@'); from >= 0; from = text.indexOf('@', from + 1)) {
    if (from > 0 && partOfWord.test(text.charAt(from - 1))) continue
    const called = people.filter(({ name }) => {
      const to = from + 1 + name.length
      return (
        name !== '' &&
        text.slice(from + 1, to).toLowerCase() === name.toLowerCase() &&
        !partOfWord.test(text.charAt(to))
      )
    })
    const longest = Math.max(0, ...called.map(({ name }) => name.length))
    if (longest > 0)
      found.push({ from, to: from + 1 + longest, people: called.filter(({ name }) => name.length === longest) })
  }
  return found
}
export function mentioned(text: string, { members = [] }: Context): { readonly mentions?: NonNullable<Mentions> } {
  const people = new Map(mentionsIn(text, members).flatMap((one) => one.people.map((person) => [person.id, person])))
  return people.size === 0
    ? {}
    : {
        mentions: Array.from(people.values(), ({ id, name }) => ({
          id: mustBe(PersonId, id),
          name: mustBe(UserText, name),
        })),
      }
}
