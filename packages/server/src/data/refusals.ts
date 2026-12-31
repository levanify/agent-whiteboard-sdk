import type { AccessFailure } from '@agent-access/client/effect'
import type { DatabaseError, FileTooLarge, StorageUnavailable } from '@agent-kit/database/effect'
import { refusal } from '@agent-kit/product/effect'
import { isRefusal, type Refusal } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'

/**
 * Why something was not done. A rule of the engine gives a `Refusal` as a value. A service fails with one of these, which
 * have the same code and words. A failure takes back the whole transaction that it leaves.
 */
export class Invalid extends refusal<Invalid>()('Invalid', { status: 400, code: 'invalid' }) {}
export class Unsupported extends refusal<Unsupported>()('Unsupported', { status: 400, code: 'unsupported' }) {}
export class Resolved extends refusal<Resolved>()('Resolved', { status: 400, code: 'resolved' }) {}
export class NotYours extends refusal<NotYours>()('NotYours', { status: 400, code: 'not_yours' }) {}
export class NotAllowed extends refusal<NotAllowed>()('NotAllowed', { status: 403, code: 'not_allowed' }) {}
export class NotThere extends refusal<NotThere>()('NotThere', { status: 404, code: 'not_there' }) {}
export class Deleted extends refusal<Deleted>()('Deleted', { status: 404, code: 'deleted' }) {}
export class ChangedSince extends refusal<ChangedSince>()('ChangedSince', { status: 409, code: 'changed_since' }) {}
export class Locked extends refusal<Locked>()('Locked', { status: 409, code: 'locked' }) {}
export class TooLarge extends refusal<TooLarge>()('TooLarge', { status: 413, code: 'too_large' }) {}
export class TooMany extends refusal<TooMany>()('TooMany', { status: 429, code: 'too_many' }) {}
/** Agent Access does not answer something that this needs. The status is the same as when it says so itself. */
export class Upstream extends refusal<Upstream>()('Upstream', { status: 502, code: 'upstream' }) {}

/** What Agent Access says no to, in its own words. */
export class Elsewhere extends Schema.TaggedError<Elsewhere, { readonly brand: unique symbol }>()('Elsewhere', {
  status: Schema.Number,
  code: Schema.String,
  message: Schema.String,
}) {
  readonly anywhere = true
}
export const inTheirWords = ({ status, code, message }: AccessFailure): Effect.Effect<never, Elsewhere> =>
  Effect.fail(new Elsewhere({ status, code, message }))

const byReason = {
  invalid: Invalid,
  unsupported: Unsupported,
  resolved: Resolved,
  not_yours: NotYours,
  not_allowed: NotAllowed,
  not_there: NotThere,
  deleted: Deleted,
  changed_since: ChangedSince,
  locked: Locked,
  too_large: TooLarge,
  too_many: TooMany,
  upstream: Upstream,
}
export type Reason = keyof typeof byReason
/** Rules of the engine can end in nearly any of them, so an action that asks one lists them all. */
export const refusals = Object.values(byReason)
export type Refused = InstanceType<(typeof byReason)[Reason]>
/** What the database, the storage and Agent Access can answer at any time. */
export type Outage = DatabaseError | StorageUnavailable | FileTooLarge | AccessFailure
/** All that a service can fail with. */
export type Fails = Refused | Outage

const isReason = (code: string): code is Reason => Object.hasOwn(byReason, code)
/** `return yield* refused('not_there', 'There is no such board')` */
export const refused = <const R extends Reason>(
  reason: R,
  message: string,
): Effect.Effect<never, InstanceType<(typeof byReason)[R]>> =>
  Effect.fail(new byReason[reason]({ message }) as InstanceType<(typeof byReason)[R]>)
/** Whether it is one of ours, and not that something else could not be reached. */
export const isRefused = (error: unknown): error is Refused => refusals.some((one) => error instanceof one)
/** What a rule of the engine gave, or its refusal as an error. */
export const orRefuse = <T>(given: T | Refusal): Effect.Effect<Exclude<T, Refusal>, Refused> => {
  if (!isRefusal(given)) return Effect.succeed(given as Exclude<T, Refusal>)
  const { refused: code, message } = given
  return isReason(code) ? refused(code, message) : Effect.die(new Error(`Nobody knows the refusal ${code}`))
}
