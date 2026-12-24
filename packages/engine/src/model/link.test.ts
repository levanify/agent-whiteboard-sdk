import { expect, test } from 'vitest'
import { embedOrigins, liveEmbed, webAddress } from '../index.ts'

test.each([
  ['https://example.com/plan?a=1#b', 'https://example.com/plan?a=1#b'],
  ['  example.com/plan ', 'https://example.com/plan'],
  ['HTTP://Example.COM', 'http://example.com/'],
  ['http://wiki/page', 'http://wiki/page'],
  ['example.com:8080/x', 'https://example.com:8080/x'],
  ['https://пример.example/', 'https://xn--e1afmkfd.example/'],
])('reads %s as a web address', (typed, address) => {
  expect(webAddress(typed)?.href).toBe(address)
})

test.each([
  '',
  'plan',
  'two words.com',
  'javascript:alert(1)',
  'JavaScript:alert(1)//https://example.com',
  'java\nscript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:x',
  'file:///etc/passwd',
  'ftp://example.com',
  'blob:https://example.com/1',
  'mailto:me@example.com',
  'https://www.youtube.com@evil.example/watch?v=dQw4w9WgXcQ',
  'https://user:secret@example.com',
  `https://example.com/${'a'.repeat(2_000)}`,
])('refuses %s as a web address', (typed) => {
  expect(webAddress(typed)).toBeUndefined()
})

const file = '1aBcDeFgHiJkLmNoPqRsTuVwXyZ_0123456789-abcd'
test.each([
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42'],
  ['http://youtu.be/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
  ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
  ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871'],
  ['https://vimeo.com/76979871/ab12cd34ef', 'https://player.vimeo.com/video/76979871?h=ab12cd34ef'],
  [
    'https://www.figma.com/design/AbCdEfGhIjKlMnOp/My-file?node-id=1-2&t=secret',
    'https://www.figma.com/embed?embed_host=share&url=https%3A%2F%2Fwww.figma.com%2Fdesign%2FAbCdEfGhIjKlMnOp%3Fnode-id%3D1-2',
  ],
  [
    'https://www.loom.com/share/0123456789abcdef0123456789abcdef?sid=1',
    'https://www.loom.com/embed/0123456789abcdef0123456789abcdef',
  ],
  [`https://docs.google.com/document/d/${file}/edit#heading=x`, `https://docs.google.com/document/d/${file}/preview`],
  [`https://docs.google.com/spreadsheets/u/0/d/${file}/edit`, `https://docs.google.com/spreadsheets/d/${file}/preview`],
  [`https://docs.google.com/presentation/d/${file}/edit`, `https://docs.google.com/presentation/d/${file}/embed`],
])('shows %s live', (address, source) => {
  expect(liveEmbed(address)?.source).toBe(source)
  expect(embedOrigins).toContain(new URL(source).origin)
})

test.each([
  'https://example.com/watch?v=dQw4w9WgXcQ',
  'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
  'https://evilyoutube.com/watch?v=dQw4w9WgXcQ',
  'https://evil.example/https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://evil.example/?https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://evil.example\\@www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com@evil.example/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com./watch?v=dQw4w9WgXcQ',
  'https://www.youtubе.com/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ"onload="alert(1)',
  'https://www.youtube.com/watch?v=../../redirect?q=evil',
  'https://www.youtube.com/redirect?q=https://evil.example',
  'https://www.youtube.com/embed/dQw4w9WgXcQ/../../redirect?q=evil',
  'https://youtu.be/dQw4w9WgXcQ%2F..%2Fx',
  'https://vimeo.com/76979871abc',
  'https://player.vimeo.com/video/7697x',
  'https://www.figma.com/proto/../embed?url=https://evil.example',
  'https://www.loom.com/share/not-a-video',
  'https://docs.google.com/forms/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ/viewform',
  `https://docs.google.com/document/d/e/${file}x/../../../../evil`,
  'https://drive.google.com/file/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ/view',
  'javascript:https://www.youtube.com/watch?v=dQw4w9WgXcQ',
])('does not show %s live', (address) => {
  expect(liveEmbed(address)).toBeUndefined()
})

test('leaves out what it does not know, and never takes it into the frame', () => {
  const source = liveEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1"onload=x&origin=evil&autoplay=1#x')?.source
  expect(source).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
})
