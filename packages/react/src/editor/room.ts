import { useSyncExternalStore } from 'react'

/** How much of the editor fits on the screen at once. The styles read it from `data-room`. */
export type Room = 'phone' | 'tablet' | 'wide'
const phone = '(max-width: 719px)',
  tablet = '(max-width: 1099px), (pointer: coarse) and (max-width: 1399px)'
export const roomNow = (): Room =>
  matchMedia(phone).matches ? 'phone' : matchMedia(tablet).matches ? 'tablet' : 'wide'
const watch = (changed: () => void) => {
  const lists = [matchMedia(phone), matchMedia(tablet)]
  for (const list of lists) list.addEventListener('change', changed)
  return () => {
    for (const list of lists) list.removeEventListener('change', changed)
  }
}
export const useRoom = (): Room => useSyncExternalStore(watch, roomNow)
/** Whether this is a phone or a tablet, before anybody has touched the board. */
/** The map would cover the better part of a phone, upright or on its side. */
export const hasRoomForMap = (): boolean => roomNow() !== 'phone' && window.innerHeight >= 500
