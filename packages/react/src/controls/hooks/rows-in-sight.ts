import { useState } from 'react'
import { watchSize } from './frames.ts'

/** Which rows of a long list can be seen, with a few more on both sides. `ref` goes on what scrolls. */
export function useRowsInSight(tall: number) {
  const [part, setPart] = useState({ top: 0, height: 600 })
  const [ref] = useState(() => (box: HTMLElement | null) => {
    if (box === null) return undefined
    const read = () => setPart({ top: box.scrollTop, height: box.clientHeight })
    read()
    box.addEventListener('scroll', read, { passive: true })
    const stop = watchSize(box, read)
    return () => {
      box.removeEventListener('scroll', read)
      stop()
    }
  })
  const first = Math.max(0, Math.floor(part.top / tall) - 10)
  return { ref, first, end: first + Math.ceil(part.height / tall) + 20 }
}
/** For something at the place of a row. Scrolls only the list, and only if the row is out of sight. */
export const bringIn = (row: HTMLElement | null): void => row?.scrollIntoView({ block: 'nearest' })
