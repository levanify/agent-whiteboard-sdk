import { fileURLToPath } from 'node:url'

/** Where the file of a font is on this computer. */
export const fontAt = (file: string): string =>
  fileURLToPath(import.meta.resolve(`@agent-whiteboard/engine/fonts/${file}`))
