import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { loadFonts } from '@agent-whiteboard/engine'

export const fontAt = (file: string) => fileURLToPath(import.meta.resolve(`@agent-whiteboard/engine/fonts/${file}`))
let fonts: ReturnType<typeof loadFonts> | undefined
export const allFonts = () => (fonts ??= loadFonts((file) => readFile(fontAt(file))))
