import { randomBytes } from 'node:crypto'

export const newId = (prefix: string): string => prefix + randomBytes(12).toString('hex')
