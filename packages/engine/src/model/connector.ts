import { z } from 'zod'
import { lastingId, lastingText, record } from '../kernel/define/ids.ts'
import { semantic } from './semantic.ts'
import { objectId } from './spatial-index.ts'

export const edgeId = lastingId('Edge', 'e_')
const side = z.enum(['left', 'right', 'top', 'bottom'])
export const portInput = record({ id: z.string(), side })
const port = record({ id: objectId, side })
export const edgeLabel = lastingText('EdgeLabel', 32767)
export const connector = record({ id: edgeId, from: port, to: port, label: edgeLabel, semantic: semantic.optional() })
export type Connector = z.output<typeof connector>
