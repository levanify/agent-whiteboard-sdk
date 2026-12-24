import { perLanguage, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useSyncExternalStore } from 'react'

const themes = ['system', 'light', 'dark'] as const
type Theme = (typeof themes)[number]
const names: Readonly<Record<Theme, string>> = perLanguage(() => ({
  system: phrase('Like the system'),
  light: phrase('Light'),
  dark: phrase('Dark'),
}))
const place = 'agent-whiteboard-theme'
const listeners = new Set<() => void>()
const theme = (): Theme => {
  const chosen = document.documentElement.dataset['theme']
  return themes.find((one) => one === chosen) ?? 'system'
}
function wear(next: string | null): void {
  if (next === 'light' || next === 'dark') document.documentElement.dataset['theme'] = next
  else delete document.documentElement.dataset['theme']
  for (const listener of listeners) listener()
}
/** Before the first drawing, so that nothing flashes. Other tabs follow. */
export function wearTheme(): void {
  try {
    wear(localStorage.getItem(place))
  } catch {}
  addEventListener('storage', (event) => {
    if (event.key === place) wear(event.newValue)
  })
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function ThemeChoice(): ReactNode {
  const now = useSyncExternalStore(subscribe, theme)
  return (
    <select
      className="ao-input"
      aria-label={phrase('Colours of the page')}
      value={now}
      onChange={(event) => {
        const next = event.currentTarget.value
        try {
          localStorage.setItem(place, next)
        } catch {}
        wear(next)
      }}
    >
      {themes.map((one) => (
        <option key={one} value={one}>
          {names[one]}
        </option>
      ))}
    </select>
  )
}
