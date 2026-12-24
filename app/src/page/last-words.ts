import type { LiveBoard } from '@agent-whiteboard/react'

/** What stood in the field that a person was writing in when their board closed under them. */
export class LastWords {
  text = ''
  constructor(board: LiveBoard) {
    const stop = board.subscribe(() => {
      if (board.view().closed === undefined) return
      stop()
      const field = document.activeElement
      if (field instanceof HTMLTextAreaElement) this.text = field.value.trim()
      else if (field instanceof HTMLElement && field.isContentEditable) this.text = field.innerText.trim()
    })
  }
}
