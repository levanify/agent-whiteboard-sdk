import type { ReactNode } from 'react'
import { nameWithin, phrase } from '../language/phrase.ts'
import { Icon } from './icon.tsx'

/** Only some browsers have one, and the types of the DOM do not know it. */
interface Dropper {
  readonly open: () => Promise<{ readonly sRGBHex: string }>
}
type DropperClass = new () => Dropper
const isDropper = (found: unknown): found is DropperClass => typeof found === 'function'

/** Takes a colour from anywhere on the board. Not there in a browser that cannot do it. */
export function PickColour({
  says,
  pick,
}: {
  readonly says: string
  readonly pick: (colour: string) => void
}): ReactNode {
  const found: unknown = Reflect.get(globalThis, 'EyeDropper')
  if (!isDropper(found)) return null
  const name = phrase('Pick the colour for {what} from the board', { what: nameWithin(says) })
  return (
    <button
      type="button"
      className="ao-colour ao-dropper"
      title={name}
      aria-label={name}
      onClick={() => {
        // Escape puts it away, and that is no fault.
        void new found().open().then(
          ({ sRGBHex }) => pick(sRGBHex.toLowerCase()),
          () => undefined,
        )
      }}
    >
      <Icon name="dropper" />
    </button>
  )
}
