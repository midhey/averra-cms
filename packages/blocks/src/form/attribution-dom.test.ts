// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://site.test/"}
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newSubmissionKey, startLeadAttribution } from './attribution-dom'

beforeEach(() => {
  document.body.innerHTML = '<form method="post" action="/api/forms/site/index/form"></form>'
  window.sessionStorage.clear()
  window.history.replaceState(null, '', 'https://site.test/')
  Object.defineProperty(document, 'referrer', { configurable: true, value: '' })
})

const value = (key: string) =>
  document.querySelector<HTMLInputElement>(`input[name="_av_${key}"]`)?.value

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('ключ отправки формы', () => {
  it('один на показ формы: повторная отправка несёт тот же ключ', () => {
    startLeadAttribution()
    const form = document.querySelector('form') as HTMLFormElement
    const keys = () => form.querySelectorAll<HTMLInputElement>('input[name="_submission"]')
    expect(keys()).toHaveLength(1)
    const first = keys()[0]?.value
    expect(first).toMatch(UUID_V4)
    // Двойной клик и повтор после обрыва связи: submit приходит снова
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(keys()).toHaveLength(1)
    expect(keys()[0]?.value).toBe(first)
  })

  it('у разных форм — разные ключи', () => {
    document.body.innerHTML =
      '<form method="post" action="/api/forms/site/index/a"></form>' +
      '<form method="post" action="/api/forms/site/index/b"></form>'
    startLeadAttribution()
    const [a, b] = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[name="_submission"]'),
      (input) => input.value,
    )
    expect(a).toMatch(UUID_V4)
    expect(b).toMatch(UUID_V4)
    expect(a).not.toBe(b)
  })

  it('без randomUUID (сайт по HTTP) — UUID v4 из getRandomValues, без crypto — без ключа', () => {
    const crypto = {
      getRandomValues: <T extends ArrayBufferView>(array: T) => {
        new Uint8Array(array.buffer).fill(0xff)
        return array
      },
    } as unknown as Crypto
    expect(newSubmissionKey(crypto)).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
    expect(newSubmissionKey(undefined)).toBeUndefined()
  })
})

describe('метки заявки в обычной POST-форме', () => {
  it('сохраняет кампанию при переходе на другую страницу и передаёт адрес без запроса', () => {
    window.history.replaceState(
      null,
      '',
      'https://site.test/?utm_source=ya&utm_campaign=x&email=secret#top',
    )
    Object.defineProperty(document, 'referrer', { value: 'https://search.test/path?q=private' })
    startLeadAttribution()
    expect(value('utm_source')).toBe('ya')
    expect(value('referrer')).toBe('https://search.test/')
    window.history.replaceState(null, '', '/contacts?private=1')
    Object.defineProperty(document, 'referrer', { value: 'https://site.test/' })
    startLeadAttribution()
    expect(value('utm_source')).toBe('ya')
    expect(value('utm_campaign')).toBe('x')
    expect(value('page_url')).toBe('https://site.test/contacts')
    expect(window.sessionStorage.getItem('averra_lead_attribution')).not.toContain('private')
    expect(document.querySelectorAll('[name="_av_utm_source"]')).toHaveLength(1)
  })

  it('новая кампания заменяет старые метки, лишние параметры не сохраняются', () => {
    window.history.replaceState(null, '', '/?utm_source=old&utm_campaign=old')
    startLeadAttribution()
    window.history.replaceState(null, '', '/?utm_source=new&unknown=secret')
    startLeadAttribution()
    expect(value('utm_source')).toBe('new')
    expect(value('utm_campaign')).toBe('')
    expect(window.sessionStorage.getItem('averra_lead_attribution')).not.toContain('secret')
  })

  it('работает с запрещённым sessionStorage и проверяет метки', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Запрещено')
    })
    window.history.replaceState(null, '', `/?utm_source=${'a'.repeat(300)}&utm_campaign=a%0Ab`)
    startLeadAttribution()
    expect(value('utm_source')).toHaveLength(200)
    expect(value('utm_campaign')).toBe('')
    spy.mockRestore()
  })

  it('поля с ключами action, method и append не мешают меткам', () => {
    const form = document.querySelector('form') as HTMLFormElement
    // Браузер отдаёт поле вместо свойства формы с тем же именем; happy-dom — нет, перекрываем сами
    for (const name of ['action', 'method', 'append']) {
      const input = document.createElement('input')
      input.name = name
      form.appendChild(input)
      Object.defineProperty(form, name, { configurable: true, value: input })
    }
    window.history.replaceState(null, '', '/?utm_source=ya')
    startLeadAttribution()
    expect(value('utm_source')).toBe('ya')
  })

  it('прямой заход и форма, добавленная позднее: скрытые поля готовы до обработчика отправки', () => {
    startLeadAttribution()
    expect(value('referrer')).toBe('')
    const form = document.createElement('form')
    form.method = 'post'
    form.action = '/api/forms/site/window/form'
    document.body.append(form)
    let pageUrl = ''
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      pageUrl = form.querySelector<HTMLInputElement>('[name="_av_page_url"]')?.value ?? ''
    })
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(pageUrl).toBe('https://site.test/')
  })
})
