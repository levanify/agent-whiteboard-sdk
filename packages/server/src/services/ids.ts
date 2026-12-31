import { Context } from 'effect'
import { newId } from '../rules/tokens.ts'

/** Gives a new ID that begins like this, which nobody can guess. A test brings its own, so that it knows them before. */
export const NewId = Context.Reference<(prefix: string) => string>('whiteboard/NewId', { defaultValue: () => newId })
