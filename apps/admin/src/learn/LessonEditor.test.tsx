// @vitest-environment happy-dom
import { DRAFT_CHANGED_CODE, LearnLessonContent } from '@averra/schema'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, NetworkError } from '../errors'
import { renderWithRouter } from '../test/render-with-router'
import { NARROW_SCREEN } from '../ui/use-media-query'
import { LessonEditor } from './LessonEditor'
import {
  availableLessonBlocks,
  lessonBlocksForSave,
  lessonCatalog,
  newLessonBlock,
} from './lesson-catalog'

const empty = { title: 'Урок для проверки', blocks: [] }
const noRequest = async () => {}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function pickBlock(label: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: 'Добавить блок или упражнение' }))
  const catalog = screen.getByRole('dialog', { name: 'Добавить блок' })
  fireEvent.click(within(catalog).getByRole('button', { name: label }))
}

function mount(
  initial: LearnLessonContent,
  save: (content: LearnLessonContent, revision: number) => Promise<void> = noRequest,
  publish: (revision: number) => Promise<void> = vi.fn(noRequest),
  refresh: () => Promise<void> = noRequest,
) {
  function Example() {
    const [content, setContent] = useState(initial)
    const [revision, setRevision] = useState(7)
    return (
      <LessonEditor
        lessonId="demo"
        initial={content}
        unpublished
        sets={['basic']}
        canPublish
        revision={revision}
        save={async (saved, base) => {
          await save(saved, base)
          setContent(saved)
          setRevision(base + 1)
          return base + 1
        }}
        publish={publish}
        refresh={refresh}
      />
    )
  }
  return renderWithRouter(<Example />)
}

describe('редактор урока', () => {
  it('сохраняет полный текст длинной строки состава в подсказке', async () => {
    const text = `${'Проверим гипотезу на примерах. '.repeat(12)}\n\nВторая строка.`.trim()
    await mount(
      LearnLessonContent.parse({
        ...empty,
        blocks: [{ id: 'theory', type: 'theory', props: { text } }],
      }),
    )
    const outline = within(screen.getByRole('navigation', { name: 'Состав урока' }))
    expect(outline.getByTitle(/^Теория · Проверим/).getAttribute('title')).toBe(`Теория · ${text}`)
  })

  it('все наброски создают валидные блоки и свежие стабильные ключи', () => {
    const blocks = lessonCatalog.map(newLessonBlock)
    expect(
      LearnLessonContent.safeParse({ ...empty, blocks: lessonBlocksForSave(blocks) }).success,
    ).toBe(true)
    expect(availableLessonBlocks(['basic']).map(({ type }) => type)).not.toContain('speak')
    const choice = lessonCatalog.find(({ type }) => type === 'choice')
    if (!choice) throw new Error('Каталог не содержит выбор ответа')
    expect(newLessonBlock(choice).props.id).not.toBe(newLessonBlock(choice).props.id)
  })

  it('выбирает блок из состава и предпросмотра, меняет ответ и публикует сохранённый черновик', async () => {
    const save = vi.fn<(content: LearnLessonContent, revision: number) => Promise<void>>(noRequest)
    const publish = vi.fn(noRequest)
    await mount(empty, save, publish)
    pickBlock(/^Примеры/)
    fireEvent.change(screen.getByLabelText('Перевод или соответствие'), {
      target: { value: 'Я наготове.' },
    })
    pickBlock(/^Выбор ответа/)
    const outline = within(screen.getByRole('navigation', { name: 'Состав урока' }))
    const preview = within(screen.getByRole('region', { name: 'Предпросмотр урока' }))
    fireEvent.click(outline.getByRole('button', { name: /^Примеры/ }))
    expect(screen.getByRole('tab', { name: 'Примеры' }).getAttribute('aria-selected')).toBe('true')
    expect(preview.getByText('Примеры · редактируется')).toBeTruthy()
    expect(preview.getByText('Я наготове.')).toBeTruthy()

    fireEvent.click(preview.getByText('I ___ ready.'))
    expect(screen.getByRole('tab', { name: 'Выбор ответа' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    fireEvent.change(screen.getByLabelText('Задание'), { target: { value: 'She ___ here.' } })
    fireEvent.click(preview.getByRole('radio', { name: 'am' }))
    fireEvent.click(preview.getByRole('button', { name: 'Проверить' }))
    expect(preview.getByText('Верно.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Правильный вариант 2' }))
    expect(preview.queryByText('Верно.')).toBeNull()
    fireEvent.click(preview.getByRole('radio', { name: 'is' }))
    fireEvent.click(preview.getByRole('button', { name: 'Проверить' }))
    expect(preview.getByText('Верно.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Опубликовать урок' }))
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledWith(
      {
        title: empty.title,
        blocks: [
          {
            id: expect.any(String),
            type: 'examples',
            props: { items: [['I am ready.', 'Я наготове.']] },
          },
          {
            id: expect.any(String),
            type: 'exercise',
            props: {
              id: expect.any(String),
              type: 'choice',
              prompt: 'She ___ here.',
              options: ['am', 'is'],
              answer: 1,
            },
          },
        ],
      },
      // Правки стоят на ревизии, которую отдал сервер, а публикация — на ревизии из ответа
      7,
    )
    expect(publish).toHaveBeenCalledWith(8)
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0] ?? 0)
  })

  it('черновик поменяли в другом месте: 409 и «Загрузить свежую версию» без правок экрана', async () => {
    const refresh = vi.fn(noRequest)
    const save = vi.fn(async () => {
      throw new ApiRequestError(409, 'Черновик урока изменили', [], DRAFT_CHANGED_CODE)
    })
    await mount(empty, save, vi.fn(noRequest), refresh)
    const title = screen.getByRole('textbox', { name: 'Название урока' }) as HTMLInputElement
    fireEvent.change(title, { target: { value: 'Моя правка' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    expect(
      await screen.findByText(/Черновик урока изменили\. Загрузите свежую версию/),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(title.value).toBe(empty.title)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull(),
    )
    expect(screen.getByText('Загружена свежая версия черновика.')).toBeTruthy()
    // Кнопка ушла вместе с конфликтом: фокус — на название урока, а не на body
    await waitFor(() => expect(document.activeElement).toBe(title))
  })

  it('помечает пустое задание и отсутствие правильного варианта, сохраняя предпросмотр других блоков', async () => {
    const save = vi.fn(noRequest)
    await mount(empty, save)
    pickBlock(/^Примеры/)
    pickBlock(/^Выбор ответа/)
    expect(
      (screen.getByRole('textbox', { name: 'Название урока' }) as HTMLInputElement).value,
    ).toBe(empty.title)
    fireEvent.change(screen.getByLabelText('Задание'), { target: { value: '' } })
    const outline = within(screen.getByRole('navigation', { name: 'Состав урока' }))
    expect(outline.getByRole('button', { name: /Пустое задание.*Заполните задание/ })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Задание'), { target: { value: 'Choose one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Вариант' }))
    fireEvent.change(screen.getByLabelText('Вариант 3'), { target: { value: 'are' } })
    fireEvent.click(screen.getByRole('button', { name: 'Удалить вариант 1' }))
    expect(
      outline.getByRole('button', { name: /Нужен ответ.*Отметьте правильный вариант/ }),
    ).toBeTruthy()
    expect(
      within(screen.getByRole('region', { name: 'Предпросмотр урока' })).getByText('I am ready.'),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    expect(await screen.findByText('Исправьте поля урока и блоков.')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('на узком экране открывает поля выбранного блока и проверку в отдельной вкладке', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === NARROW_SCREEN,
      addEventListener() {},
      removeEventListener() {},
    }))
    await mount(empty)
    const panels = within(screen.getByRole('tablist', { name: 'Панели редактора урока' }))
    expect(panels.getByRole('tab', { name: 'Состав' }).getAttribute('aria-selected')).toBe('true')
    pickBlock(/^Порядок слов/)
    expect(panels.getByRole('tab', { name: 'Поля' }).getAttribute('aria-selected')).toBe('true')
    const words = within(screen.getByRole('list', { name: 'Слова в порядке ответа' }))
    fireEvent.keyDown(words.getByRole('button', { name: 'ready.' }), { key: 'ArrowLeft' })
    expect((screen.getByLabelText('Правильное предложение') as HTMLInputElement).value).toBe(
      'I ready. am',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Проверить как ученик' }))
    expect(panels.getByRole('tab', { name: 'Предпросмотр' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(screen.getByRole('region', { name: 'Предпросмотр урока' })).toBeTruthy()
  })
  it('ответ на сохранение потерялся: 409 после него — не конфликт, сохранение повторяется', async () => {
    // Сервер: первое сохранение дошло (ревизия 8), но ответ потерялся
    let server = { content: empty as LearnLessonContent, revision: 7 }
    const revisions: number[] = []
    let lost = true
    const save = async (content: LearnLessonContent, revision: number) => {
      revisions.push(revision)
      if (revision !== server.revision) {
        throw new ApiRequestError(409, 'Черновик урока изменили', [], DRAFT_CHANGED_CODE)
      }
      server = { content, revision: revision + 1 }
      if (lost) {
        lost = false
        throw new NetworkError()
      }
      return server.revision
    }
    await renderWithRouter(
      <LessonEditor
        lessonId="demo"
        initial={empty}
        unpublished
        sets={['basic']}
        canPublish
        revision={7}
        save={save}
        publish={noRequest}
        refresh={noRequest}
        fresh={async () => server}
      />,
    )
    const title = screen.getByRole('textbox', { name: 'Название урока' })
    fireEvent.change(title, { target: { value: 'Первая правка' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    await screen.findByText(/API не отвечает/)
    fireEvent.change(title, { target: { value: 'Первая правка' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    // 409 со старой ревизией, свежий черновик равен потерянному — повтор с ревизией 8
    await waitFor(() => expect(revisions).toEqual([7, 7, 8]))
    expect(server.content.title).toBe('Первая правка')
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  })
})
