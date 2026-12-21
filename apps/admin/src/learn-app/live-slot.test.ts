import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(resolve(import.meta.dirname, file), 'utf8')

// Пустые живые области в main стоят всегда; в сетке каждая занимала ячейку, и над страницей
// кабинета копилась пустая полоса по отступу main на каждую область
describe('живые области каркаса кабинета', () => {
  it('каждая видимая область статуса в каркасе — liveSlot', () => {
    const regions = read('LearnLayout.tsx').match(/<(div|p) role="status"[^>]*>/g) ?? []
    expect(regions.length).toBeGreaterThan(0)
    for (const tag of regions) {
      expect(tag).toMatch(/styles\.liveSlot|visually-hidden/)
    }
  })

  it('пустая liveSlot выходит из потока, но остаётся в документе', () => {
    const css = read('learn.module.scss')
    expect(css).toMatch(/\.liveSlot:empty\s*\{\s*position:\s*absolute;/)
    expect(css).not.toMatch(/\.liveSlot[^{]*\{[^}]*display:\s*none/)
  })
})
