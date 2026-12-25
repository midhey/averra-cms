// @vitest-environment happy-dom
import {
  CustomBlockDraft,
  defaultTheme,
  demoPage,
  PageContent,
  starterCustomBlock,
} from '@averra/schema'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SandboxPreview } from './SandboxPreview'
import { SANDBOX_READY } from './sandbox-loader'

afterEach(cleanup)

const content = PageContent.parse(demoPage)
const script = { label: 'x', file: 'x.js' }

type FakeWindow = { postMessage: ReturnType<typeof vi.fn> }

/**
 * Рамка грузит /sandbox.html и шлёт «готова» — в тесте это сообщение подаём сами (happy-dom
 * страниц рамок не грузит), а документ ловим на postMessage её окна
 */
function setup(ui: React.ReactElement) {
  const view = render(ui)
  // Окно рамки — заглушка: у рамки, чью страницу happy-dom не грузит, contentWindow нет
  const windows = new WeakMap<HTMLIFrameElement, FakeWindow>()
  const frame = () => {
    const element = view.container.querySelector('iframe')
    if (!element) throw new Error('Нет рамки')
    if (!windows.has(element)) {
      const fake = { postMessage: vi.fn() }
      windows.set(element, fake)
      Object.defineProperty(element, 'contentWindow', { value: fake, configurable: true })
    }
    return element
  }
  const windowOf = () => windows.get(frame()) as FakeWindow
  const ready = (source: unknown = windowOf()) => {
    const target = windowOf()
    target.postMessage.mockClear()
    act(() => {
      const event = new MessageEvent('message', { data: SANDBOX_READY })
      Object.defineProperty(event, 'source', { value: source })
      window.dispatchEvent(event)
    })
    const call = target.postMessage.mock.calls[0]?.[0] as { html?: string } | undefined
    return call?.html
  }
  return { view, frame, ready }
}

const base = {
  content,
  theme: defaultTheme,
  media: {},
  device: 'desktop' as const,
}

describe('SandboxPreview', () => {
  it('рамка — по адресу /sandbox.html, а не srcdoc: srcdoc унаследовал бы CSP админки', () => {
    const { frame } = setup(<SandboxPreview {...base} scripts={[]} />)
    expect(frame().getAttribute('src')).toBe('/sandbox.html')
    expect(frame().hasAttribute('srcdoc')).toBe(false)
    expect(frame().getAttribute('sandbox')).toBe('allow-scripts')
  })

  it('документ уходит своей рамке по её «готова», чужим окнам — нет', () => {
    const { ready } = setup(
      <SandboxPreview {...base} scripts={[script]} before={<header>шапка</header>} />,
    )
    expect(ready(window)).toBeUndefined()
    const html = ready()
    expect(html).toContain('шапка')
    expect(html).toContain('data:text/javascript')
  })

  it('перерисовка с теми же данными (новые объекты) не пересоздаёт рамку', () => {
    const props = () => ({ ...base, scripts: [{ ...script }], before: <header>шапка</header> })
    const { view, frame } = setup(<SandboxPreview {...props()} />)
    const first = frame()
    view.rerender(<SandboxPreview {...props()} />)
    expect(frame()).toBe(first)
  })

  it('правка содержимого — новая рамка и новый документ', () => {
    const { view, frame, ready } = setup(
      <SandboxPreview {...base} scripts={[]} before={<i>раз</i>} />,
    )
    const first = frame()
    expect(ready()).toContain('раз')
    view.rerender(<SandboxPreview {...base} scripts={[]} before={<i>два</i>} />)
    expect(frame()).not.toBe(first)
    expect(ready()).toContain('два')
  })

  it('второе «готова» от той же рамки — её перезагрузили: предупреждение и документ без скриптов', () => {
    const { ready } = setup(<SandboxPreview {...base} scripts={[script]} />)
    expect(ready()).toContain('x.js')
    ready()
    expect(screen.getByText('Скрипт пытался увести предпросмотр')).toBeTruthy()
    const again = ready()
    expect(again).toBeDefined()
    expect(again).not.toContain('x.js')
  })

  it('CSS каждого своего блока — в своём <style>, после темы и по порядку', () => {
    const block = (key: string) =>
      CustomBlockDraft.parse({ ...starterCustomBlock(key, key), css: `.${key} { gap: 0 }` })
    const place = (key: string) => ({
      id: key,
      type: `custom:${key}`,
      props: starterCustomBlock(key, key).example,
    })
    const { ready } = setup(
      <SandboxPreview
        {...base}
        content={PageContent.parse({ blocks: [place('one'), place('two')] })}
        customBlocks={{ one: block('one'), two: block('two'), head: block('head') }}
        placeKeys={['head']}
        scripts={[]}
      />,
    )
    const styles = [...(ready() ?? '').matchAll(/<style>(.*?)<\/style>/gs)].map(([, css]) => css)
    const at = (text: string) => styles.findIndex((css) => css?.includes(text))
    const order = [at('--color-accent:'), at('"head"] .head'), at('"one"] .one'), at('"two"] .two')]
    expect(order[0]).toBeGreaterThanOrEqual(0)
    expect(order.slice(1)).toEqual([1, 2, 3].map((step) => (order[0] ?? 0) + step))
  })
})
