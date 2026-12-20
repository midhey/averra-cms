// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Avatar } from './Avatar'
import { CopyButton } from './CopyButton'
import { ExternalLink, newTabNote } from './ExternalLink'
import { Note } from './Note'
import { hasPages, Pagination, pageRange } from './Pagination'
import { Steps } from './Steps'
import { NavTabs } from './Tabs'
import { copyManualText, copySelectedText } from './use-copy'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Pagination', () => {
  it('диапазон строк и нужна ли навигация', () => {
    expect(pageRange({ offset: 0, pageSize: 20, total: 45 })).toBe('1–20 из 45')
    expect(pageRange({ offset: 40, pageSize: 20, total: 45 })).toBe('41–45 из 45')
    expect(pageRange({ offset: 0, pageSize: 20, total: 0 })).toBe('0–0 из 0')
    expect(hasPages({ offset: 0, pageSize: 20, total: 20 })).toBe(false)
    expect(hasPages({ offset: 0, pageSize: 20, total: 21 })).toBe(true)
    // Список сузили фильтром, а человек был на второй странице: вернуться назад он может
    expect(hasPages({ offset: 20, pageSize: 20, total: 3 })).toBe(true)
  })

  it('одна страница — навигации нет', () => {
    render(<Pagination label="Страницы" offset={0} pageSize={20} total={5} onChange={() => {}} />)
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('на краю кнопка в фокусе, но недоступна; «Дальше» даёт следующее смещение', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Pagination label="Страницы" offset={0} pageSize={20} total={45} onChange={onChange} />)
    const nav = within(screen.getByRole('navigation', { name: 'Страницы' }))
    const back = nav.getByRole('button', { name: 'Назад' })
    expect(back.getAttribute('aria-disabled')).toBe('true')
    await user.click(back)
    expect(onChange).not.toHaveBeenCalled()
    await user.click(nav.getByRole('button', { name: 'Дальше' }))
    expect(onChange).toHaveBeenCalledWith(20)
    expect(nav.getByText('1–20 из 45')).toBeTruthy()
  })

  it('пока грузится страница, листать нельзя', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(
      <Pagination label="Страницы" offset={20} pageSize={20} total={45} busy onChange={onChange} />,
    )
    for (const name of ['Назад', 'Дальше']) {
      const button = screen.getByRole('button', { name })
      expect(button.getAttribute('aria-disabled')).toBe('true')
      await user.click(button)
    }
    expect(onChange).not.toHaveBeenCalled()
  })
})

function CopyField({ text }: { text: string }) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={field} aria-label="Команда" readOnly value={text} />
      <CopyButton text={text} copied="Команда скопирована" source={field}>
        Скопировать
      </CopyButton>
    </>
  )
}

describe('CopyButton', () => {
  // Буфер обмена в тестах — заглушка userEvent: её ставит setup(), поэтому отказ подменяем после
  it('строка состояния есть до нажатия; после — «скопирована»', async () => {
    const user = userEvent.setup()
    render(<CopyField text="node voice.mjs" />)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('')
    await user.click(screen.getByRole('button', { name: 'Скопировать' }))
    expect(await navigator.clipboard.readText()).toBe('node voice.mjs')
    expect(status.textContent).toBe('Команда скопирована')
  })

  it('браузер отказал — текст выделен в поле, подсказка о сочетании клавиш', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('нет доступа'))
    render(<CopyField text="node voice.mjs" />)
    await user.click(screen.getByRole('button', { name: 'Скопировать' }))
    expect(screen.getByRole('status').textContent).toBe(copySelectedText)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Команда' }))
  })

  it('отказ без источника — просим выделить и скопировать вручную', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('нет доступа'))
    render(
      <CopyButton text="адрес" copied="Скопировано">
        Скопировать
      </CopyButton>,
    )
    await user.click(screen.getByRole('button', { name: 'Скопировать' }))
    expect(screen.getByRole('status').textContent).toBe(copyManualText)
  })
})

describe('ExternalLink', () => {
  it('новая вкладка без доступа к странице, диктор слышит о вкладке', () => {
    render(<ExternalLink href="https://example.ru/robots.txt">robots.txt</ExternalLink>)
    const link = screen.getByRole('link', { name: `robots.txt ${newTabNote}` })
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    // Значок «наружу» виден глазами и скрыт от диктора
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('кнопкой — значок перед подписью; без значка внутри фразы; своя подпись о вкладке', () => {
    render(
      <>
        <ExternalLink href="https://t.me/bot" button={{ variant: 'primary', size: 'small' }}>
          Открыть чат
        </ExternalLink>
        <ExternalLink href="/offer" variant="inherit" icon={false}>
          условия оферты
        </ExternalLink>
        <ExternalLink href="https://site.ru" note="(сайт, откроется в новой вкладке)">
          site.ru
        </ExternalLink>
      </>,
    )
    const chat = screen.getByRole('link', { name: /^Открыть чат/ })
    expect(chat.firstElementChild?.tagName.toLowerCase()).toBe('svg')
    const offer = screen.getByRole('link', { name: /^условия оферты/ })
    expect(offer.querySelector('svg')).toBeNull()
    expect(offer.className).toBe('')
    expect(
      screen.getByRole('link', { name: 'site.ru (сайт, откроется в новой вкладке)' }),
    ).toBeTruthy()
  })
})

describe('NavTabs', () => {
  it('ссылки в навигации с подписью, текущая — по aria-current, вид — классом мастера', () => {
    render(
      <NavTabs
        label="Разделы SEO"
        items={[
          { label: 'Поиск', link: (props) => <a href="/seo" aria-current="page" {...props} /> },
          { label: 'Аналитика', link: (props) => <a href="/seo/analytics" {...props} /> },
        ]}
      />,
    )
    const nav = within(screen.getByRole('navigation', { name: 'Разделы SEO' }))
    const links = nav.getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Поиск', 'Аналитика'])
    expect(links[0]?.className).toBe(links[1]?.className)
    expect(links[0]?.className).not.toBe('')
    expect(nav.queryByRole('tab')).toBeNull()
  })
})

describe('Steps в строку', () => {
  it('пройденный слышен словом, текущий — по aria-current, хоть он и пройден', () => {
    render(
      <Steps
        layout="inline"
        label="Путь правки"
        items={[
          { id: 'edit', label: 'Правки', state: 'done' },
          { id: 'draft', label: 'Черновик сохранён', state: 'done' },
          { id: 'live', label: 'На сайте', state: 'done', current: true },
        ]}
      />,
    )
    const steps = within(screen.getByRole('list', { name: 'Путь правки' })).getAllByRole('listitem')
    const spoken = (element: Element | undefined) => {
      const copy = element?.cloneNode(true) as Element | undefined
      for (const hidden of copy?.querySelectorAll('[aria-hidden="true"]') ?? []) hidden.remove()
      return copy?.textContent
    }
    expect(spoken(steps[0])).toBe('Правки, пройдено')
    expect(steps[2]?.getAttribute('aria-current')).toBe('step')
    expect(steps[0]?.getAttribute('aria-current')).toBeNull()
  })

  it('впереди и текущий — без слов на экране, как в панели публикации', () => {
    render(
      <Steps
        layout="inline"
        label="Путь правки"
        items={[
          { id: 'edit', label: 'Правки', state: 'current' },
          { id: 'live', label: 'На сайте', state: 'pending' },
        ]}
      />,
    )
    const [current, next] = screen.getAllByRole('listitem')
    expect(current?.textContent).toBe('1Правки')
    expect(next?.textContent).toBe('2На сайте')
  })
})

describe('Avatar и Note', () => {
  it('крупный аватар — те же инициалы, другой размер', () => {
    const { container } = render(
      <>
        <Avatar name="Мария Иванова" size="large" />
        <Avatar name="Мария Иванова" />
      </>,
    )
    const [large, small] = Array.from(container.querySelectorAll('[aria-hidden="true"]'))
    expect(large?.textContent).toBe('МИ')
    expect(large?.getAttribute('data-size')).toBe('large')
    expect(small?.getAttribute('data-size')).toBeNull()
  })

  it('пояснение — абзац, внутри строки — span; кегль меняет класс', () => {
    const { container } = render(
      <>
        <Note>Абзац</Note>
        <Note inline size="small">
          Строка
        </Note>
      </>,
    )
    const [paragraph, inline] = Array.from(container.children)
    expect(paragraph?.tagName.toLowerCase()).toBe('p')
    expect(inline?.tagName.toLowerCase()).toBe('span')
    expect(paragraph?.className).not.toBe(inline?.className)
  })
})
