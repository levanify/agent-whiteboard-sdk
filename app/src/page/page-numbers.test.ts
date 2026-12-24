import { expect, test } from 'vitest'
import { pageNumbers } from './page-numbers.ts'

test('people name pages one by one and in ranges', () => {
  expect(pageNumbers('1-3, 5', 9)).toEqual([1, 2, 3, 5])
  expect(pageNumbers(' 9 ; 2 – 3, 3,', 9)).toEqual([2, 3, 9])
  for (const wrong of ['', ' , ', '0', '10', '3-1', '1-', 'all', '-2', '1.5'])
    expect(pageNumbers(wrong, 9)).toBeUndefined()
})
