import '@agent-whiteboard/react/editor.css'
import './page.css'
import { keepsFocusOnPage, useLanguage } from '@agent-whiteboard/react'
import { createRoot } from 'react-dom/client'
import { App } from './app.tsx'
import { keepPage } from './keep-page.ts'
import { speakAsChosen } from './language.tsx'
import { Mishap } from './mishap.tsx'
import { wearTheme } from './theme.tsx'

const place = document.getElementById('page')
if (place === null) throw new Error('The page has no place for the app')
wearTheme()
keepPage()
keepsFocusOnPage(place)
/** Drawn anew in another language, because what is drawn keeps the words that it has. */
const SpokenApp = () => <App key={useLanguage()} />
await speakAsChosen()
createRoot(place).render(
  <Mishap>
    <SpokenApp />
  </Mishap>,
)
