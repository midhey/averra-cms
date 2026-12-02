import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { defaultTheme } from '@averra/schema'
import { adminSiteVariables } from '@averra/tokens/admin-theme'
import { describe, expect, it } from 'vitest'

// Скрипт темы — файл public/theme-init.js: CSP админки запрещает inline-скрипты
const script = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8')

function bootDocument() {
  const scheme = { content: 'light' }
  const variables = new Map<string, string>()
  return {
    variables,
    documentElement: {
      dataset: {} as Record<string, string>,
      style: {
        setProperty: (name: string, value: string) => variables.set(name, value),
        backgroundColor: '',
      },
    },
    querySelector: (selector: string) => {
      expect(selector).toBe('meta[name="color-scheme"]')
      return scheme
    },
  }
}

function boot(values: Record<string, string | null>, systemDark = false) {
  const document = bootDocument()
  runInNewContext(script, {
    document,
    localStorage: { getItem: (key: string) => values[key] ?? null },
    matchMedia: () => ({ matches: systemDark }),
  })
  const theme = document.documentElement.dataset.theme
  expect(document.querySelector('meta[name="color-scheme"]').content).toBe(
    theme === 'system' ? 'light dark' : theme,
  )
  return document
}

const modeKey = 'averra-admin-theme'
const appearanceKey = 'averra-admin-appearance'
const paletteKey = 'averra-admin-site-palette-v1'
const palette = adminSiteVariables({ ...defaultTheme, radius: 'none' })

describe('тема до первой отрисовки', () => {
  it.each(['light', 'dark', 'system'])(
    'переносит сохранённый режим %s в оформление Averra',
    (theme) => {
      const { documentElement } = boot({ [modeKey]: theme })
      expect(documentElement.dataset).toEqual({ theme, themeAppearance: 'averra' })
    },
  )

  it.each([null, '', 'unknown', 'DARK'])('оставляет светлую тему при значении %s', (saved) => {
    expect(boot({ [modeKey]: saved }).documentElement.dataset.theme).toBe('light')
  })

  it.each([false, true])(
    'восстанавливает всю палитру сайта без API, системная тёмная: %s',
    (systemDark) => {
      const { documentElement, variables } = boot(
        {
          [modeKey]: 'system',
          [appearanceKey]: 'site',
          [paletteKey]: JSON.stringify(palette),
        },
        systemDark,
      )
      expect(documentElement.dataset).toEqual({
        theme: 'system',
        themeAppearance: 'site',
        sitePalette: '',
      })
      expect(Object.fromEntries(variables)).toEqual(palette)
      expect(documentElement.style.backgroundColor).toBe(
        `var(--color-background, var(--admin-site-${systemDark ? 'dark' : 'light'}-background))`,
      )
    },
  )

  it.each([
    null,
    '{',
    JSON.stringify({ '--admin-site-light-accent': '#abcdef' }),
    JSON.stringify({ ...palette, '--admin-site-dark-accent': ['#abcdef'] }),
    JSON.stringify({ ...palette, '--admin-site-light-accent': 'url(https://example.invalid)' }),
    JSON.stringify({ ...palette, '--font-sans': 'serif' }),
    JSON.stringify({ ...palette, '--admin-site-radius': '20px' }),
  ])('ждёт опубликованную тему при неполном или неверном кеше', (cached) => {
    const { documentElement, variables } = boot({ [appearanceKey]: 'site', [paletteKey]: cached })
    expect(documentElement.dataset.themeAppearance).toBe('site')
    expect(documentElement.dataset.sitePalette).toBeUndefined()
    expect(documentElement.style.backgroundColor).toBe('')
    expect(variables.size).toBe(0)
  })

  it('переживает запрет доступа к localStorage', () => {
    const document = bootDocument()
    const context = Object.defineProperty({ document }, 'localStorage', {
      get: () => {
        throw new Error('Хранилище закрыто')
      },
    })
    expect(() => runInNewContext(script, context)).not.toThrow()
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
