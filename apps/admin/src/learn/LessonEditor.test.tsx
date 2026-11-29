// @vitest-environment happy-dom
import { LearnLessonContent } from '@averra/schema'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { LessonEditor } from './LessonEditor'
import {
  availableLessonBlocks,
  lessonBlocksForSave,
  lessonCatalog,
  newLessonBlock,
} from './lesson-catalog'

const empty = { title: 'Урок для проверки', blocks: [] }
const noRequest = async () => {}
afterEach(cleanup)

function pickBlock(label: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: 'Добавить блок' }))
  const catalog = screen.getByRole('dialog', { name: 'Добавить блок' })
  fireEvent.click(within(catalog).getByRole('button', { name: label }))
}

describe('редактор урока', () => {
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

  it('редактирует пары и задания через SchemaForm, проверяет ответ и публикует сохранённый черновик', async () => {
    const save = vi.fn<(content: LearnLessonContent) => Promise<void>>(noRequest)
    const publish = vi.fn(noRequest)
    function Example() {
      const [initial, setInitial] = useState<LearnLessonContent>(empty)
      return (
        <LessonEditor
          lessonId="demo"
          initial={initial}
          unpublished
          sets={['basic']}
          canPublish
          save={async (content) => {
            await save(content)
            setInitial(content)
          }}
          publish={publish}
          refresh={noRequest}
        />
      )
    }
    await renderWithRouter(<Example />)
    pickBlock(/^Примеры/)
    fireEvent.change(screen.getByLabelText('Перевод или соответствие'), {
      target: { value: 'Я наготове.' },
    })
    pickBlock(/^Выбор ответа/)
    fireEvent.change(screen.getByLabelText('Задание'), { target: { value: 'I ___ here.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Предпросмотр' }))
    const preview = screen.getByRole('dialog', { name: 'Предпросмотр урока' })
    expect(within(preview).getByText('Я наготове.')).toBeTruthy()
    expect(within(preview).getByText('I ___ here.')).toBeTruthy()
    fireEvent.click(within(preview).getByRole('radio', { name: 'am' }))
    fireEvent.click(within(preview).getByRole('button', { name: 'Проверить' }))
    expect(within(preview).getByText('Верно.')).toBeTruthy()
    fireEvent.click(within(preview).getByRole('button', { name: 'Закрыть' }))
    fireEvent.click(screen.getByRole('button', { name: 'Опубликовать урок' }))
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledWith({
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
            prompt: 'I ___ here.',
            options: ['am', 'is'],
            answer: 0,
          },
        },
      ],
    })
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0] ?? 0)
  })

  it('показывает ошибку поля и не сохраняет неверный индекс ответа', async () => {
    const save = vi.fn(noRequest)
    await renderWithRouter(
      <LessonEditor
        lessonId="demo"
        initial={empty}
        unpublished
        sets={['basic']}
        canPublish
        save={save}
        publish={noRequest}
        refresh={noRequest}
      />,
    )
    pickBlock(/^Выбор ответа/)
    const answer = screen.getByLabelText('Индекс правильного ответа')
    fireEvent.change(answer, { target: { value: '5' } })
    expect(answer.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Номер ответа выходит за пределы вариантов')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Предпросмотр' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
    expect(screen.getByText('Исправьте поля урока и блоков.')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })
})
