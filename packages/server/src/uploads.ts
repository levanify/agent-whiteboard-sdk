import { pictureSize, type Refusal, refuse } from '@agent-whiteboard/engine'
import { newId } from './rules/tokens.ts'

const most = 2 * 1024 * 1024,
  perPerson = 20,
  lasts = 15 * 60_000

/** Pictures that wait for the insertPicture edit that puts them on a board. */
export class UploadShelf {
  readonly #kept = new Map<string, { readonly person: string; readonly bytes: Uint8Array; readonly until: number }>()
  add(person: string, bytes: Uint8Array): { readonly upload: string } | Refusal {
    if (bytes.length > most) return refuse('too_large', 'Choose a picture of at most 2 MB')
    if (pictureSize(bytes) === undefined) return refuse('invalid', 'Send a PNG, JPEG, GIF or BMP picture')
    const now = Date.now()
    for (const [id, { until }] of this.#kept) if (until < now) this.#kept.delete(id)
    const own = [...this.#kept].filter(([, kept]) => kept.person === person)
    for (const [id] of own.slice(0, Math.max(0, own.length + 1 - perPerson))) this.#kept.delete(id)
    const upload = newId('p_')
    this.#kept.set(upload, { person, bytes, until: now + lasts })
    return { upload }
  }
  readonly get = (person: string, id: string): Uint8Array | undefined => {
    const kept = this.#kept.get(id)
    return kept?.person === person ? kept.bytes : undefined
  }
}
