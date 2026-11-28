import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

// Скрипт темы — файл public/theme-init.js: CSP админки запрещает inline-скрипты
const script = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8')

function bootDocument() {
  const scheme = { content: 'light' }
  return {
    documentElement: { dataset: { theme: '' } },
    querySelector: (selector: string) => {
      expect(selector).toBe('meta[name="color-scheme"]')
      return scheme
    },
  }
}

function boot(storage: { getItem: (key: string) => string | null }) {
  const document = bootDocument()
  runInNewContext(script, { document, localStorage: storage })
  const theme = document.documentElement.dataset.theme
  expect(document.querySelector('meta[name="color-scheme"]').content).toBe(
    theme === 'system' ? 'light dark' : theme,
  )
  return theme
}

describe('тема до первой отрисовки', () => {
  it.each(['light', 'dark', 'system'])('читает сохранённый режим %s', (theme) => {
    expect(
      boot({
        getItem: (key) => {
          expect(key).toBe('averra-admin-theme')
          return theme
        },
      }),
    ).toBe(theme)
  })

  it.each([null, '', 'unknown', 'DARK'])('оставляет светлую тему при значении %s', (saved) => {
    expect(boot({ getItem: () => saved })).toBe('light')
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
