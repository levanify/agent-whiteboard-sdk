import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { type BoardEdit, boards, type FontBook, isRefusal, loadFonts } from '../index.ts'
import { labelMarks } from './label.ts'
import { widthOf } from './measure.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
/** The lines of a plain text of size 10 in a frame of its own. */
function linesOf(
  label: string,
  width: number,
  more: Pick<Extract<BoardEdit, { edit: 'restyleFrames' }>['set'], 'font' | 'bold'> = {},
): readonly string[] {
  const session = boards.create('Board', {
    context: () => ({ ids: { next: () => '1' }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
  })
  const done = session.edit([
    { edit: 'addFrame', id: 'b_a', x: 0, y: 0, width, height: 200, label, clip: true },
    { edit: 'restyleFrames', ids: ['b_a'], set: { preset: 'text', size: 10, ...more } },
  ])
  const [frame] = session.reader?.frames.values() ?? []
  if (isRefusal(done) || frame === undefined) throw new Error('Not made')
  return labelMarks(frame, fonts).marks.map(({ text = '' }) => text.trimEnd())
}
const wide = (text: string, bold = false): number => fonts.width(text, { family: 'Arial', bold, italic: false })

test('text that our own fonts have breaks where it always did', () => {
  // Written down before other scripts got widths of their own.
  expect(linesOf('The quick brown fox jumps over 2026-12-24, https://example.com/a/b and O’Neil', 90)).toEqual([
    'The quick brown fox',
    'jumps over 2026-',
    '12-24,',
    'https://example.com',
    '/a/b and O’Neil',
  ])
  expect(linesOf('Быстрая коричневая лиса прыгает через ленивую собаку', 90)).toEqual([
    'Быстрая',
    'коричневая лиса',
    'прыгает через',
    'ленивую собаку',
  ])
  expect(linesOf('Done ✓ and happy 😀😀😀 with שלום עולם', 60, { font: 'Cambria', bold: true })).toEqual([
    'Done ✓ and',
    'happy 😀😀',
    '😀 with שלום',
    'עולם',
  ])
  expect(linesOf('Donaudampfschifffahrtsgesellschaft', 60, { font: 'Courier New' })).toEqual([
    'Donaudamp',
    'fschifffa',
    'hrtsgesel',
    'lschaft',
  ])
})

test('Chinese, Japanese and Korean count one em a letter and break by their own rules', () => {
  // Ten letters fit. No line starts with a comma or a closing mark, or ends with an opening one.
  expect(linesOf('我们需要在下个季度之前，完成（新产品）的设计。', 100)).toEqual([
    '我们需要在下个季度之',
    '前，完成（新产品）的',
    '设计。',
  ])
  expect(linesOf('新しいカードのデザインを「来月」までに。', 70)).toEqual([
    '新しいカードの',
    'デザインを「来',
    '月」までに。',
  ])
  expect(linesOf('다음 달까지 새로운 제품을 완료해 주세요', 60)).toEqual([
    '다음 달까지',
    '새로운 제품',
    '을 완료해 주',
    '세요',
  ])
  expect(wide('設計한국')).toBe(4)
})

test('letters of other scripts get at least the room that common fonts need, and stay whole', () => {
  // The widest that Noto Sans and the fonts of macOS draw these words, in em.
  const drawn = {
    ...{ கொள்கை: 5.36, சுதந்திரமாகவே: 8.22, ஔவை: 4.22 },
    ...{ มนุษย์: 2.55, स्वतन्त्रता: 3.25, មនុស្ស: 2.57 },
  }
  for (const [word, em] of Object.entries(drawn)) {
    expect(wide(word), word).toBeGreaterThanOrEqual(em)
    expect(wide(word), word).toBeLessThan(em * 1.5)
  }
  for (const text of ['கொள்கை', '👩‍💻👩‍💻🇸🇬🇸🇬👍🏽', 'เพื่อน้ำใจ']) {
    const whole = [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text)].map(
      ({ segment }) => segment,
    )
    let left = whole.join('')
    for (const line of linesOf(text, 20)) {
      expect(left.startsWith(line)).toBe(true)
      left = left.slice(line.length)
      expect(whole.some((_, i) => whole.slice(i).join('') === left) || left === '').toBe(true)
    }
    expect(left).toBe('')
  }
})

test('cards and tables, which measure without a font, give every script about the room it needs', () => {
  const words = {
    tamil: 'கணினி மணி ணண',
    thai: 'เขียนบันทึกประจำรุ่น',
    hindi: 'रिलीज़ नोट्स लिखें',
    chinese: '撰写发布说明',
    korean: '릴리스 노트 작성',
    emoji: '🎉🚀✅',
    hebrew: 'כתבו הערות',
    arabic: 'اكتب ملاحظات الإصدار',
    latin: 'Write notes – “now” €5',
  }
  const odd = Object.entries(words).filter(([, text]) => {
    const share = widthOf(text, 1) / wide(text)
    return share < 0.95 || share > 1.35
  })
  expect(odd).toEqual([])
})
