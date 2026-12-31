import { Cause, Logger } from 'effect'

/** What goes wrong here is written where a program writes its errors, and not among what it has to say. */
export const toErrors = Logger.layer([
  Logger.make(({ message, cause }) => {
    const said = Array.isArray(message) ? message : [message]
    console.error(...said, ...(cause.reasons.length === 0 ? [] : [Cause.pretty(cause)]))
  }),
])
