import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { compile, compileString } from 'sass'
import { describe, expect, it } from 'vitest'
import { defaultTheme, defaultThemePalette } from '../../schema/src/theme'
import { themePresets } from '../../schema/src/theme-presets'
import { learnThemeCss } from '../../tokens/src/learn-theme'
import { findStyleFiles } from '../tools/check-tokens'
import { averraUiImporter } from '../tools/sass-importer'

const repoRoot = resolve(import.meta.dirname, '../../..')
const uiSrc = resolve(repoRoot, 'packages/ui/src')
const adminSrc = resolve(repoRoot, 'apps/admin/src')

const compileFile = (file: string) => compile(file, { importers: [averraUiImporter] }).css

async function scssFiles() {
  const files = [...(await findStyleFiles(uiSrc)), ...(await findStyleFiles(adminSrc))]
  return files.filter((file) => file.endsWith('.scss'))
}

describe('стили на Sass', () => {
  // Компилирует все стили пакета и админки подряд: на раннере CI это дольше 5 с по умолчанию
  it('каждый .scss пакета и админки компилируется', { timeout: 30_000 }, async () => {
    const failures: string[] = []
    for (const file of await scssFiles()) {
      try {
        compileFile(file)
      } catch (error) {
        failures.push(`${relative(repoRoot, file)}: ${(error as Error).message}`)
      }
    }
    expect(failures).toEqual([])
  })

  // dev/styles.md: модуль админки берёт размеры и миксины из кита через ui.*. Без @use он
  // тянется к сырым px и своим медиазапросам, а линтер видит только следствие
  it('каждый .module.scss админки начинается с @use "@averra/ui" as ui;', async () => {
    const modules = (await findStyleFiles(adminSrc)).filter((file) => file.endsWith('.module.scss'))
    const missing: string[] = []
    for (const file of modules) {
      const source = await readFile(file, 'utf8')
      if (!source.startsWith('@use "@averra/ui" as ui;')) missing.push(relative(repoRoot, file))
    }
    expect(modules.length).toBeGreaterThan(0)
    expect(missing).toEqual([])
  })

  it('Sass API не выводит CSS, а preset и тема выводят', () => {
    expect(compileFile(resolve(uiSrc, 'foundation/_index.scss')).trim()).toBe('')
    expect(compileFile(resolve(uiSrc, 'foundation/preset.scss'))).toContain('--color-text:')
    expect(compileFile(resolve(uiSrc, 'themes/_averra.scss'))).toContain('--color-text:')
  })

  it('полосы прокрутки — в цветах темы, и в Safari тоже', () => {
    const css = compileFile(resolve(uiSrc, 'foundation/preset.scss'))
    expect(css).toContain('scrollbar-color: var(--color-scrollbar-thumb) transparent')
    expect(css).toMatch(/::-webkit-scrollbar-thumb\s*\{[^}]*var\(--color-scrollbar-thumb\)/u)
  })

  it('breakpoint-down — та же граница, что у breakpoint, но «уже неё»', () => {
    const css = compileString(
      '@use "@averra/ui" as ui; @include ui.breakpoint(medium) { a { b: c } } @include ui.breakpoint-down(medium) { a { b: d } }',
      { importers: [averraUiImporter] },
    ).css
    expect(css).toContain('@media (min-width: 64rem)')
    expect(css).toContain('@media (width < 64rem)')
  })

  it('глубокий импорт мимо exports не находится', () => {
    expect(() =>
      averraUiImporter.findFileUrl('@averra/ui/foundation/tools/mixins', {
        fromImport: false,
        containingUrl: null,
      }),
    ).toThrow(/нет входа/)
  })

  it('каждая var(--…) в стилях объявлена в токенах, теме или самом стиле', async () => {
    // Тема объявляет часть переменных только при нужде (светлые чернила тёмных стикеров): берём
    // объявления всех готовых тем и тёмной темы с тёмной палитрой
    const darkPalette = {
      ...defaultTheme,
      colors: {
        ...defaultTheme.colors,
        background: '#16181d',
        surface: '#252a34',
        text: '#ffffff',
      },
      palette: {
        levels: defaultThemePalette.levels,
        stickers: ['#2b2f1c', '#3a2430', '#1f2a33', '#302820'],
      },
    }
    const themes = [defaultTheme, darkPalette, ...themePresets.map((preset) => preset.theme)]
    const declared = new Set(
      themes.flatMap((theme) =>
        [...learnThemeCss(theme).matchAll(/(--[\w-]+)\s*:/gu)].map(([, name]) => name),
      ),
    )
    const used = new Map<string, string>()
    for (const file of await scssFiles()) {
      const css = compileFile(file)
      for (const [, name] of css.matchAll(/(--[\w-]+)\s*:/gu)) declared.add(name as string)
      for (const [, name] of css.matchAll(/var\(\s*(--[\w-]+)/gu)) {
        if (!used.has(name as string)) used.set(name as string, relative(repoRoot, file))
      }
    }
    const missing = [...used].filter(([name]) => !declared.has(name)).map(([n, f]) => `${n} (${f})`)
    expect(missing).toEqual([])
  })
})
