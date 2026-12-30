import { expect, it } from 'vitest'
import { removeAt, replaceAt } from './list'

it('заменяет, добавляет в конец и удаляет, не меняя исходный список', () => {
  const list = Object.freeze(['a', 'b', 'c'])
  expect(replaceAt(list, 1, 'x')).toEqual(['a', 'x', 'c'])
  expect(replaceAt(list, 3, 'x')).toEqual(['a', 'b', 'c', 'x'])
  expect(removeAt(list, 0)).toEqual(['b', 'c'])
  expect(removeAt(list, 2)).toEqual(['a', 'b'])
})
