import { expect, test } from 'vitest'
import { wishFrom } from './import-wish.ts'

const fields = (...entries: readonly (readonly [string, string])[]): FormData => {
  const form = new FormData()
  for (const [name, value] of entries) form.append(name, value)
  return form
}
test('each kind of file is asked for in its own way', () => {
  const pdf = { kind: 'pdf', name: 'a', count: 9 } as const,
    slides = { kind: 'pptx', name: 'a', slides: [] } as const,
    sheets = { kind: 'xlsx', name: 'a', sheets: [] } as const
  expect(wishFrom(pdf, fields(['pages', '1-3, 5']))).toEqual({ pages: [1, 2, 3, 5] })
  expect(wishFrom(pdf, fields(['pages', '12']))).toContain('from 1 to 9')
  expect(wishFrom(slides, fields(['slide', '2'], ['slide', '4']))).toEqual({ slides: [2, 4] })
  expect(wishFrom(slides, fields())).toContain('at least one')
  expect(wishFrom(sheets, fields(['sheet', 'Costs'], ['range', 'A1:B2']))).toEqual({ sheet: 'Costs', range: 'A1:B2' })
})
