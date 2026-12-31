// @vitest-environment happy-dom
import { DRAFT_CHANGED_CODE, draftVersion } from '@averra/schema'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '../errors'
import { formatDateTime } from '../pages-format'
import { changeMailTemplate, type EditableMailTemplate } from '../queries'
import { ConfirmProvider } from '../ui/Confirm'
import { MailTemplateEditor } from './MailTemplateEditor'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const text = { subject: 'Спасибо', preheader: 'Ваша заявка', body: 'Здравствуйте!' }
const template: EditableMailTemplate = {
  id: 'lead-received',
  title: 'Заявка получена',
  description: '',
  defaultText: text,
  vars: [{ name: 'siteName', label: 'Название сайта' }],
  blocks: [],
  draft: text,
  version: 'v1',
  draftUpdatedBy: 'токен «Помощник»',
  draftUpdatedAt: null,
  published: null,
  publishedAt: null,
  publishedBy: null,
}

describe('редактор письма', () => {
  it('каждое действие, которое пишет в базу, называет версию текста на экране', async () => {
    const fetch = vi.fn(async (_url: string | URL | Request) => Response.json({ version: 'v2' }))
    vi.stubGlobal('fetch', fetch)
    for (const action of ['draft', 'publish', 'discard', 'reset'] as const) {
      await changeMailTemplate('site', 'lead-received', action, text, 'v1')
      expect(String(fetch.mock.lastCall?.[0]), action).toContain('?version=v1')
    }
  })

  it('после отмены уже опубликованного черновика видны автор и время новой публикации', async () => {
    const publishedAt = '2026-12-15T12:34:00.000Z'
    vi.stubGlobal('fetch', async () =>
      Response.json({
        ok: true,
        version: 'v2',
        published: text,
        publishedAt,
        publishedBy: 'Борис',
      }),
    )
    render(
      <ConfirmProvider>
        <MailTemplateEditor
          template={{
            ...template,
            published: { ...text, subject: 'Раньше' },
            publishedBy: 'Анна',
            publishedAt: '2026-12-01T12:34:00.000Z',
          }}
          onAction={(action, text, version) =>
            changeMailTemplate('site', template.id, action, text, version)
          }
        />
      </ConfirmProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Отменить черновик' }))
    await screen.findByText('Черновик отменён')
    expect(screen.getByText(/Опубликовано:/).textContent).toBe(
      `Опубликовано: Борис · ${formatDateTime(publishedAt)}`,
    )
    expect(screen.getByDisplayValue(text.subject)).toBeTruthy()
  })

  it('помечает черновик ИИ, вставляет в позицию курсора, показывает безопасный предпросмотр', async () => {
    const action = vi.fn(async () => ({ subject: 'Пример', html: '<p>Пример</p>', text: 'Пример' }))
    const { container } = render(
      <ConfirmProvider>
        <MailTemplateEditor template={template} onAction={action} />
      </ConfirmProvider>,
    )
    expect(screen.getByText('Черновик от ИИ: токен «Помощник»')).toBeTruthy()
    const area = screen.getByLabelText('Текст письма') as HTMLTextAreaElement
    area.setSelectionRange(0, 0)
    await userEvent.click(screen.getByRole('button', { name: /Вставить \{siteName\}/ }))
    expect(area.value).toBe('{siteName}Здравствуйте!')
    await userEvent.click(screen.getByRole('button', { name: 'Обновить предпросмотр' }))
    await waitFor(() => expect(container.querySelector('iframe')?.getAttribute('sandbox')).toBe(''))
    expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toBe('<p>Пример</p>')
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    expect(action).toHaveBeenLastCalledWith(
      'draft',
      { ...text, body: '{siteName}Здравствуйте!' },
      'v1',
    )
  })

  it('после обрыва связи повтор учитывает черновик вместе с действующим письмом', async () => {
    const published = { ...text, subject: 'На сайте' }
    const saved = draftVersion({ draft: text, published })
    let first = true
    const action = vi.fn(async (_action: string, _text: unknown, version: string) => {
      if (first) {
        first = false
        throw new ApiRequestError(502, 'Нет ответа')
      }
      if (version !== saved)
        throw new ApiRequestError(409, 'Текст изменили', [], DRAFT_CHANGED_CODE)
      return { version: 'v3' }
    })
    render(
      <ConfirmProvider>
        <MailTemplateEditor template={{ ...template, published }} onAction={action} />
      </ConfirmProvider>,
    )
    const save = screen.getByRole('button', { name: 'Сохранить черновик' })
    await userEvent.click(save)
    await userEvent.type(screen.getByLabelText('Тема'), '!')
    await userEvent.click(save)
    expect(action).toHaveBeenLastCalledWith('draft', { ...text, subject: 'Спасибо!' }, saved)
    expect(await screen.findByText('Черновик сохранён')).toBeTruthy()
  })

  it('черновик изменили в другом месте: свежая версия заменяет текст и версию', async () => {
    let changed = true
    const action = vi.fn(async (_action: string, _text: unknown, _version: string) => {
      if (changed) {
        throw new ApiRequestError(409, 'Черновик письма изменили', [], DRAFT_CHANGED_CODE)
      }
      return { version: 'v3' }
    })
    const fresh = { ...template, draft: { ...text, subject: 'Свежая тема' }, version: 'v2' }
    render(
      <ConfirmProvider>
        <MailTemplateEditor template={template} onAction={action} onReload={async () => fresh} />
      </ConfirmProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    expect(await screen.findByText(/Загрузите свежую версию/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
    await waitFor(() =>
      expect((screen.getByLabelText('Тема') as HTMLInputElement).value).toBe('Свежая тема'),
    )
    // Кнопка ушла вместе с конфликтом: фокус — на тему, а не на body
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Тема')))
    changed = false
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    expect(action).toHaveBeenLastCalledWith('draft', fresh.draft, 'v2')
  })

  it('ошибка сервера связана с полем; сброс требует подтверждения', async () => {
    const action = vi.fn(async () => {
      throw new ApiRequestError(400, 'Поправьте текст', [
        { path: 'subject', message: 'Неизвестная подстановка' },
      ])
    })
    render(
      <ConfirmProvider>
        <MailTemplateEditor template={template} onAction={action} />
      </ConfirmProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Опубликовать' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Тема').getAttribute('aria-invalid')).toBe('true'),
    )
    expect(screen.getByText('Неизвестная подстановка')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Вернуть стандартный текст' }))
    expect(action).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(action).toHaveBeenCalledTimes(1)
  })
})
