import type { Box } from '@agent-whiteboard/engine'
import { watchSize } from '../controls/hooks/frames.ts'
import { Lifetime } from '../controls/hooks/lifetime.ts'
import { pointIn, scrolledTo } from '../controls/hooks/place.ts'
import type { Message } from './editor-update.ts'
import { type Size, sightOf } from './sight.ts'
import { watchKeyboard } from './writing-room.ts'

/** A ref for the canvas. It tells the model how large the canvas is, and what the wheel and the keyboard of a phone do. */
export const watchingCanvas =
  (tell: (message: Message) => void, whole: () => Box | undefined, opensWhole: boolean) =>
  (canvas: HTMLDivElement | null) => {
    if (canvas === null) return undefined
    // A board opens with all of it in sight, unless a link names a place on it.
    let isOpening = opensWhole
    const measure = () => {
      const { width, height } = scrolledTo(canvas),
        size: Size = { width, height }
      if (width <= 0 || height <= 0) return
      const box = isOpening ? whole() : undefined
      tell({ _tag: 'Measured', size, sight: box && sightOf(box, size, 1) })
      isOpening = false
    }
    // React listens passively, and then the browser would zoom the page as well.
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { width, height } = scrolledTo(canvas),
        lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      tell({
        _tag: 'Wheeled',
        at: pointIn(canvas, event),
        by: { x: event.deltaX * lines, y: event.deltaY * lines },
        zooms: event.ctrlKey || event.metaKey,
        size: { width, height },
      })
    }
    measure()
    // So that the first key already reaches the board.
    if (document.activeElement === document.body) canvas.focus({ preventScroll: true })
    canvas.addEventListener('wheel', wheel, { passive: false })
    const life = new Lifetime()
    life.until(watchSize(canvas, measure))
    watchKeyboard(canvas, life, (down) => tell({ _tag: 'KeyboardCame', down }))
    return () => {
      canvas.removeEventListener('wheel', wheel)
      life.close()
    }
  }
