import { dayAt } from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import { clock } from '../services/time.ts'

/** The day it is where the server runs. A date on a board that is past looks different. */
export const today = Effect.map(clock, (time) => dayAt(time()))
