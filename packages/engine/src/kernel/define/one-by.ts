import { Schema } from 'effect'

/** Several shapes, told apart by the word in one of their fields. */
export const oneBy = <const Members extends readonly Schema.Top[]>(by: string, members: Members) =>
  Schema.Union(members).annotate({ by })
