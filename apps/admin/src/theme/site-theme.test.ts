import { readFileSync } from 'node:fs'
import { defaultTheme, themeToCss } from '@averra/tokens'
import { describe, expect, it } from 'vitest'

// Список имён в _site-theme.scss записан строками: читаем его как текст, без компиляции Sass
const source = readFileSync(new URL('./_site-theme.scss', import.meta.url), 'utf8')
const listed = [...source.matchAll(/"(--[\w-]+)"/gu)].map(([, name]) => name)
const themeNames = new Set(
  [...themeToCss(defaultTheme).matchAll(/(--[\w-]+):/gu)].map(([, n]) => n),
)

describe('имена темы сайта в стилях админки', () => {
  it('каждое имя из _site-theme.scss пишет themeToCss', () => {
    expect(listed.length).toBeGreaterThan(0)
    expect(listed.filter((name) => !themeNames.has(name))).toEqual([])
  })
})
