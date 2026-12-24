import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { loadFonts, scene, vector, type BoardReader } from '@agent-whiteboard/engine'

export const fontAt = (file: string) => fileURLToPath(import.meta.resolve(`@agent-whiteboard/engine/fonts/${file}`))
let fonts: ReturnType<typeof loadFonts> | undefined
const allFonts = () => (fonts ??= loadFonts((file) => readFile(fontAt(file))))
/** The whole board, or one part of it, as one SVG picture. */
export async function svgOf(reader: BoardReader, region?: { x: number; y: number; width: number; height: number }) {
  const seen = scene(reader).flatMap(({ paint }) => (paint === null ? [] : [paint]))
  const left = Math.min(...seen.map((box) => box.left)) - 24,
    top = Math.min(...seen.map((box) => box.top)) - 24
  const all =
    seen.length === 0
      ? { x: 0, y: 0, width: 400, height: 300 }
      : {
          x: left,
          y: top,
          width: Math.max(...seen.map((box) => box.right)) + 24 - left,
          height: Math.max(...seen.map((box) => box.bottom)) + 24 - top,
        }
  return vector(reader, region ?? all, await allFonts())
}

