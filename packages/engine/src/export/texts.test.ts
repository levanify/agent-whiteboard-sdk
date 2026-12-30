import { expect, test } from 'vitest'
import { sheet } from '../edits/tables/sheet.testing.ts'
import { textsCsv } from '../index.ts'

test('every text of a board stands in one line of a spreadsheet, with what it is and where', () => {
  const at = { x: 0, y: 600, width: 200, height: 100, clip: false }
  const { reader } = sheet(
    [['Rome']],
    { edit: 'addFrame', id: 'b_s', label: 'Ideas', ...at, width: 900, height: 400 },
    { edit: 'addFrame', id: 'b_n', parent: 'b_s', label: 'Say "hi", twice', ...at, y: 0 },
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_n' }, to: { id: 'b_t' }, label: 'leads to' },
  )
  expect(textsCsv(reader(), []).trim().split(/\r?\n/)).toEqual([
    'Kind,Text,Section,Tags,Author',
    'table,Sums,,,',
    'column,Name A,,,',
    'cell,Rome,,,',
    'shape,Ideas,,,',
    'shape,"Say ""hi"", twice",Ideas,,',
    'line,leads to,,,',
  ])
})
