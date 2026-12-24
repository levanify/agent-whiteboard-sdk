/** Tells people who use a screen reader what happened, after what is being read now. */
export interface Herald {
  /** Of several with one topic in a short time, such as a frame that is moved step by step, only the last is said. */
  readonly say: (words: string, topic?: string) => void
  /** Goes on the element that a screen reader follows. The last one that opened says it, as a dialog hides the rest. */
  readonly region: (place: HTMLElement | null) => (() => void) | undefined
}
const settles = 600,
  stays = 8_000

export function herald(): Herald {
  let regions: readonly HTMLElement[] = []
  const waiting = new Map<string, ReturnType<typeof setTimeout>>()
  const speak = (words: string): void => {
    const region = regions.at(-1),
      line = region?.ownerDocument.createElement('p')
    if (region === undefined || line === undefined) return
    // A line of its own, so that the same words are read again when they are true again.
    line.textContent = words
    region.append(line)
    setTimeout(() => line.remove(), stays)
  }
  return {
    say: (words, topic) => {
      if (topic === undefined) {
        speak(words)
        return
      }
      clearTimeout(waiting.get(topic))
      waiting.set(
        topic,
        setTimeout(() => {
          waiting.delete(topic)
          speak(words)
        }, settles),
      )
    },
    region: (place) => {
      if (place === null) return undefined
      regions = [...regions, place]
      return () => {
        regions = regions.filter((one) => one !== place)
      }
    },
  }
}
