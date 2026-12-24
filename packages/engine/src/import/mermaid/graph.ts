import { refuse } from '../../kernel/define/refusal.ts'
import type { Preset } from '../../model/shape.ts'
import type { BoxLook, LineLook } from './css.ts'
import type { Words } from './words.ts'

export type Way = 'right' | 'left' | 'down' | 'up'
export interface Step {
  readonly id: string
  readonly words: Words
  readonly preset: Preset
  /** What is not said looks as a new shape does. */
  readonly look: BoxLook
  readonly link?: string
  /** Of a small sign, such as the dot where a state diagram begins. Others are as large as their words need. */
  readonly size?: { readonly width: number; readonly height: number }
  /** The group that it is in. */
  readonly group: string | undefined
}
/** A box around steps, with a title. */
export interface Group extends Omit<Step, 'preset' | 'size'> {
  /** Nothing where it goes as what is around it. */
  readonly way: Way | undefined
}
export interface Arrow {
  /** A step or a group. */
  readonly from: string
  readonly to: string
  readonly label: string
  readonly look: LineLook
  /** How many more columns than usual are between its ends. */
  readonly longer?: number
  /** It only holds a place. */
  readonly isHidden?: true
}
/** What a flowchart or a state diagram says. */
export interface Graph {
  readonly kind: 'graph'
  readonly steps: readonly Step[]
  readonly groups: readonly Group[]
  readonly arrows: readonly Arrow[]
  readonly way: Way
}
export const mostSteps = 1000
/** More than anybody can see, and few enough that nothing takes long. */
export const deepest = 20
export const tooLarge = () =>
  refuse('invalid', `A flowchart has at least one step, and at most ${mostSteps} steps and ${mostSteps} arrows`)
export const tooDeep = () =>
  refuse('invalid', `Put at most ${deepest} boxes inside each other. Draw the innermost ones beside the others`)
const ways: Readonly<Record<string, Way>> = {
  LR: 'right',
  RL: 'left',
  TB: 'down',
  TD: 'down',
  BT: 'up',
  '>': 'right',
  '<': 'left',
  v: 'down',
  '^': 'up',
}
export const wayOf = (written: string): Way | undefined => (Object.hasOwn(ways, written) ? ways[written] : undefined)
