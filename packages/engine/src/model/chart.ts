import { record } from '../kernel/define/ids.ts'
import { plot } from './matrix.ts'
import { objectId } from './spatial-index.ts'

/** A frame that draws the table of another frame. It has no numbers of its own. */
export const chart = record({ table: objectId, plot })
