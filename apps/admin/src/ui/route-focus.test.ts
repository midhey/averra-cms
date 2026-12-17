// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { focusOnRouteChange, focusScreenHeading } from './route-focus'

afterEach(() => {
  document.body.innerHTML = ''
})

function page() {
  document.body.innerHTML = `
    <header><a href="/progress" id="header-link">Прогресс</a></header>
    <main id="content" tabindex="-1"><h1>Прогресс</h1><a href="/x" id="inner">Внутри</a></main>`
  return document.getElementById('content') as HTMLElement
}

function fakeRouter() {
  let listener: ((event: { pathChanged: boolean; fromLocation?: unknown }) => void) | undefined
  return {
    subscribe: (_type: 'onRendered', fn: NonNullable<typeof listener>) => {
      listener = fn
      return () => {
        listener = undefined
      }
    },
    emit: (event: { pathChanged: boolean; fromLocation?: unknown }) => listener?.(event),
  }
}

describe('focusScreenHeading', () => {
  it('фокус с body — на h1 экрана, h1 получает tabindex="-1"', () => {
    const content = page()
    focusScreenHeading(content)
    const heading = content.querySelector('h1') as HTMLElement
    expect(document.activeElement).toBe(heading)
    expect(heading.getAttribute('tabindex')).toBe('-1')
  })

  it('фокус на ссылке шапки (вне содержимого) уходит на h1', () => {
    const content = page()
    document.getElementById('header-link')?.focus()
    focusScreenHeading(content)
    expect(document.activeElement).toBe(content.querySelector('h1'))
  })

  it('экран сам поставил фокус внутрь содержимого — фокус не трогаем', () => {
    const content = page()
    const inner = document.getElementById('inner') as HTMLElement
    inner.focus()
    focusScreenHeading(content)
    expect(document.activeElement).toBe(inner)
  })

  it('без h1 — фокус на блок содержимого', () => {
    const content = page()
    content.querySelector('h1')?.remove()
    focusScreenHeading(content)
    expect(document.activeElement).toBe(content)
  })
})

describe('focusOnRouteChange', () => {
  it('переводит фокус только при смене адреса и не на первой отрисовке', () => {
    const content = page()
    const router = fakeRouter()
    const unsubscribe = focusOnRouteChange(router, {
      content: () => content,
      defer: (run) => run(),
    })
    router.emit({ pathChanged: true })
    expect(document.activeElement).toBe(document.body)
    router.emit({ pathChanged: false, fromLocation: {} })
    expect(document.activeElement).toBe(document.body)
    router.emit({ pathChanged: true, fromLocation: {} })
    expect(document.activeElement).toBe(content.querySelector('h1'))
    unsubscribe()
  })
})
