import { mustBe } from '@agent-whiteboard/engine'
import { Schema } from 'effect'

const json = Schema.fromJsonString(Schema.Unknown)
/** What a column holds. We wrote it ourselves, so one that does not fit is a bug. */
export const saved = <S extends Schema.ConstraintDecoder<unknown>>(shape: S, text: string): S['Type'] =>
  mustBe(shape, mustBe(json, text))
/** The same column of many rows, read as one text, because each reading has a cost of its own. */
export const savedInEach = <S extends Schema.ConstraintDecoder<unknown>>(
  shapes: Schema.$Array<S>,
  texts: readonly string[],
): readonly S['Type'][] => mustBe(shapes, mustBe(json, `[${texts.join(',')}]`))
