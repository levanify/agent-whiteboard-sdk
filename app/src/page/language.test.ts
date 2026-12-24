import { speak } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import type { Action } from '../../../packages/react/src/editor/actions.ts'
import { ShapeList } from '../../../packages/react/src/editor/shape-picker.tsx'
import { Shortcuts } from '../../../packages/react/src/editor/shortcuts.tsx'

/** A word that the code also compares with must not change with the language, or things go missing. */
test('the same things are there in every language', async () => {
  const drawn = () =>
      [
        createElement(ShapeList, { current: undefined, onPick: () => undefined }),
        createElement(Shortcuts, {
          actions: [
            { id: 'select', part: 'Tools', says: 'Select', keys: ['V'], off: false, run: () => undefined },
          ] as unknown as readonly Action[],
          touches: false,
          close: () => undefined,
        }),
      ].map((one) => [...renderToStaticMarkup(one).matchAll(/<([a-z]+)/g)].map(([, tag]) => tag).join(' ')),
    english = drawn()
  for (const one of ['de', 'fr', 'es', 'ja', 'zh-Hans'] as const) {
    await speak(one)
    expect(drawn(), one).toEqual(english)
  }
  await speak('en')
})
