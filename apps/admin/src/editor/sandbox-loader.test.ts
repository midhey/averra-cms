import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SANDBOX_LOADER, SANDBOX_READY, sandboxLoaderTag } from './sandbox-loader'

const page = readFileSync(
  fileURLToPath(new URL('../../public/sandbox.html', import.meta.url)),
  'utf8',
)

describe('страница изолированного предпросмотра', () => {
  it('загрузчик в public/sandbox.html — ровно текст из sandbox-loader.ts', () => {
    // Поменяли загрузчик — перепишите тег в sandbox.html значением sandboxLoaderTag()
    expect(page).toContain(sandboxLoaderTag())
  })

  it('других скриптов, кроме data:-загрузчика, на странице нет: политика рамки — script-src data:', () => {
    const scripts = [...page.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag)
    expect(scripts).toHaveLength(1)
    expect(scripts[0]).toMatch(/^<script type="module" src="data:text\/javascript;/)
  })

  it('документ принимается один раз и только от родителя; готовность — своим сообщением', () => {
    expect(SANDBOX_LOADER).toContain('event.source !== parent')
    expect(SANDBOX_LOADER).toContain('{ once: true }')
    expect(SANDBOX_LOADER).toContain(JSON.stringify(SANDBOX_READY))
    // Без document.open(): он дал бы рамке лишнее событие load
    expect(SANDBOX_LOADER).not.toContain('document.open')
  })
})
