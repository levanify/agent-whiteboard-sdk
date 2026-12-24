import { alsoSpeak, language, languageOf, languages, phrase, speak } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'

const place = 'agent-whiteboard-language'
const chosen = (): string | null => {
  try {
    return localStorage.getItem(place)
  } catch {
    return null
  }
}
/** The language that was chosen here, and otherwise the first one of the browser that there is. */
async function follow(): Promise<void> {
  const wanted = chosen()
  await speak(languageOf(wanted === null || wanted === '' ? navigator.languages : [wanted]))
  document.documentElement.lang = language()
}
/** Before the first drawing, so that nobody sees the English first. Other tabs follow. */
export function speakAsChosen(): Promise<void> {
  alsoSpeak({
    de: () => import('./language/de.ts'),
    fr: () => import('./language/fr.ts'),
    es: () => import('./language/es.ts'),
    ja: () => import('./language/ja.ts'),
    'zh-Hans': () => import('./language/zh-hans.ts'),
  })
  addEventListener('storage', (event) => {
    if (event.key === place) void follow()
  })
  addEventListener('languagechange', () => void follow())
  return follow()
}
export function LanguageChoice(): ReactNode {
  const [now, setNow] = useState(chosen)
  return (
    <select
      className="ao-input"
      aria-label={phrase('Language@interface')}
      value={now ?? ''}
      onChange={(event) => {
        const next = event.currentTarget.value
        setNow(next)
        try {
          localStorage.setItem(place, next)
        } catch {}
        void follow()
      }}
    >
      <option value="">{phrase('Browser language')}</option>
      {Object.entries(languages).map(([one, name]) => (
        <option key={one} value={one} lang={one}>
          {name}
        </option>
      ))}
    </select>
  )
}
