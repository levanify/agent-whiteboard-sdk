import { type ComponentProps, type ReactNode, Suspense, use } from 'react'
import { BoardEditor as Editor } from '../editor/board-editor.tsx'
import { type Language, speak, useLanguage } from './speaking.ts'

function Until({ language }: { readonly language: Language }): ReactNode {
  use(speak(language))
  return null
}
/**
 * The editor in the language of the page, or in the one it is given. There is one language for all that is on a page, so
 * this one is then for all of it.
 */
export function BoardEditor({
  language,
  ...board
}: ComponentProps<typeof Editor> & { readonly language?: Language }): ReactNode {
  const now = useLanguage()
  return (
    <Suspense>
      {language === undefined || language === now ? null : <Until language={language} />}
      <Editor key={now} {...board} />
    </Suspense>
  )
}
