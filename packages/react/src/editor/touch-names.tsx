import { type MouseEvent, type PointerEvent, type ReactNode, useState } from 'react'
import { patience } from './fingers.ts'

interface Shown {
  readonly says: string
  readonly x: number
  readonly y: number
}
/** A held finger shows the name of a button, as a mouse does by standing on it. The button is not pressed then. */
function names(show: (name: Shown | undefined) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined,
    isHeld = false
  const lift = () => {
    clearTimeout(timer)
    if (isHeld) timer = setTimeout(() => show(undefined), 1200)
  }
  return {
    onPointerDownCapture: ({ pointerType, target }: PointerEvent) => {
      clearTimeout(timer)
      show(undefined)
      isHeld = false
      // Holding the board itself opens its menu.
      const named =
        pointerType === 'touch' && target instanceof Element
          ? target.closest<HTMLElement>('button[title]:not([data-frame]), .ao-board-tools [title]')
          : null
      if (named === null) return
      timer = setTimeout(() => {
        isHeld = true
        const { left, width, top, bottom } = named.getBoundingClientRect(),
          middle = left + width / 2
        show({
          says: named.title,
          x: Math.max(100, Math.min(window.innerWidth - 100, middle)),
          y: top > 60 ? top - 8 : bottom + 40,
        })
      }, patience)
    },
    onPointerUpCapture: lift,
    onPointerCancelCapture: lift,
    onClickCapture: (event: MouseEvent) => {
      if (!isHeld) return
      isHeld = false
      event.preventDefault()
      event.stopPropagation()
    },
  }
}
export function useTouchNames() {
  const [name, show] = useState<Shown>(),
    [listeners] = useState(() => names(show))
  return { name, listeners }
}
export function TouchName({ name }: { readonly name: Shown | undefined }): ReactNode {
  return name === undefined ? null : (
    <span className="ao-touch-name" role="tooltip" style={{ left: name.x, top: name.y }}>
      {name.says}
    </span>
  )
}
