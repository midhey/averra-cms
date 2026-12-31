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
    'matchMedia("(width < 64rem)")',
    "const e='(pointer: fine) and (width >= 40rem)'",
    'matchMedia(`(40rem <= width)`)',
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
    '.a{font-family:"Golos Text"}@container (width>=34rem){.a{}}',
    'matchMedia("not all and (min-width: 64rem)")',
    "const e='(pointer: fine) and (min-width: 40rem)'",
    'if(a.width<b.width)c("x")',
  ])('не мешает: %s', (source) => {
    expect(unsupportedIn(source)).toEqual([])
  })
})
