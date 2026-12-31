import { Schema } from 'effect'
import { record } from '../kernel/define/ids.ts'
import { contrastOf, mixed } from './contrast.ts'
import { colour } from './style.ts'

export const patterns = ['plain', 'dots', 'lines', 'squares'] as const
export type Pattern = (typeof patterns)[number]
/** What the board itself looks like. What is not said is as usual: the colour of the page, and dots only on the screen. */
export const background = record({
  colour: Schema.optional(colour),
  pattern: Schema.optional(Schema.Literals(patterns)),
}).check(
  Schema.makeFilter(({ colour, pattern }) => colour !== undefined || pattern !== undefined, {
    message: 'Choose a colour or a pattern',
  }),
)
export type Background = typeof background.Type
/** Between two dots or lines, as far as the grid that things snap to. */
export const patternStep = 20
/** Whether light things show better on it than dark ones. */
export const isDeep = (colour: string): boolean => contrastOf('#ffffff', colour) > contrastOf('#192738', colour)
/** The dots or lines on this colour. They show, and stay behind what is on the board. */
export const patternColour = (colour = '#ffffff'): string =>
  isDeep(colour) ? mixed('#ffffff', 0.24, colour) : mixed('#1d2633', 0.17, colour)
