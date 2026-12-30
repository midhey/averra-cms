import { describe, expect, it } from 'vitest'
import { unsupportedIn } from '../../browser-support'

describe('чего нет на старых iPhone', () => {
  it.each([
    'a.matchAll(/(?<!x)y/g)',
    'a.match(/(?<=x)y/)',
    'let{promise:e}=Promise.withResolvers()',
    'Map.groupBy(a,b)',
    'a.toSorted(b)',
    'a?.toSpliced(b,1)',
    'a.toReversed()',
    'a.with(b,c)',
    '.a{}@media (width<40rem){.a{}}',
    '@media (hover:hover) and (width>=64rem){.a{}}',
  ])('находит: %s', (source) => {
    expect(unsupportedIn(source)).toHaveLength(1)
  })

  it.each([
    'a.match(/(?<name>x)(?!y)/)',
    '[...a].sort(b)',
    'a.findLast(b)',
    'a.startsWith(b)',
    '@media not all and (min-width:40rem){.a>.b{}}',
    '@media (min-width:40rem){.a{}}',
    '@container (width>=34rem){.a{}}',
  ])('не мешает: %s', (source) => {
    expect(unsupportedIn(source)).toEqual([])
  })
})
