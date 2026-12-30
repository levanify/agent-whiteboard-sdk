import { IconPress, speak, useLanguage } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

test('a button with only a picture on it has a name, and its picture is there', () => {
  const press = createElement(IconPress, { icon: 'close', says: 'Dismiss', onPress: () => undefined }),
    button = renderToStaticMarkup(press)
  expect(button).toMatch(/^<button[^>]* aria-label="Dismiss"/)
  expect(button).toMatch(/<svg.*<path/)
})
test('what is drawn knows the language that was chosen', async () => {
  const Named = () => createElement('p', null, useLanguage())
  await speak('de')
  expect(renderToStaticMarkup(createElement(Named))).toBe('<p>de</p>')
})
