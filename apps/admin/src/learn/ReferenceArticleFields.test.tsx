// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import {
  blankReferenceContent,
  ReferenceArticleFields,
  type ReferenceDraft,
} from './ReferenceArticleFields'
import { RelatedTopics } from './ReferenceEditor'

afterEach(cleanup)

it('редактирует статью по полям и отмечает верный вариант', () => {
  function Form() {
    const [content, setContent] = useState(blankReferenceContent)
    return <ReferenceArticleFields value={content} errors={{}} onChange={setContent} />
  }
  render(<Form />)
  const rule = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Правило' })
  expect(rule.tagName).toBe('TEXTAREA')
  fireEvent.change(rule, { target: { value: 'Правило с примерами' } })
  expect(rule.value).toBe('Правило с примерами')
  const quiz = within(screen.getByRole('region', { name: 'Задание 1' }))
  fireEvent.change(quiz.getByRole('textbox', { name: 'Вариант 2' }), {
    target: { value: 'Верный ответ' },
  })
  const correct = quiz.getByRole<HTMLInputElement>('radio', { name: 'Правильный вариант 2' })
  fireEvent.click(correct)
  expect(correct.checked).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить задание' }))
  expect(screen.getByRole('region', { name: 'Задание 2' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Развернуть/ })).toBeNull()
  expect(screen.queryByText(/пока не редактируется/)).toBeNull()
})

it('раскрывает раздел с ошибкой и переносит его поля вместе с карточкой', () => {
  function Form() {
    const [content, setContent] = useState<ReferenceDraft>(() => ({
      ...blankReferenceContent(),
      sections: [
        { heading: 'Утверждения', text: 'С am.' },
        { heading: 'Вопросы', text: '', examples: [['Am I late?', 'Я опоздал?']] },
      ],
    }))
    const [showError, setShowError] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setShowError(true)}>
          Проверить
        </button>
        <ReferenceArticleFields
          value={content}
          errors={showError ? { 'sections.1.text': 'Заполните правило' } : {}}
          onChange={setContent}
        />
      </>
    )
  }
  render(<Form />)
  const questions = screen.getByText('Вопросы', { selector: 'summary' }).closest('details')
  expect(questions?.open).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Проверить' }))
  expect(questions?.open).toBe(true)
  expect(screen.getByText('Заполните правило')).toBeTruthy()
  const example = screen.getByRole<HTMLInputElement>('textbox', { name: /^Пример$/ })
  expect(example.tagName).toBe('INPUT')
  expect(example.value).toBe('Am I late?')
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Перевод' }).value).toBe(
    'Я опоздал?',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Поднять «Вопросы»' }))
  const sections = screen.getByRole('group', { name: 'Разделы статьи' })
  expect(sections.querySelector('summary')?.textContent).toBe('Вопросы')
  expect(questions?.contains(example)).toBe(true)
})

it('выбирает связанные темы текущего курса и сохраняет старую ссылку при добавлении', () => {
  function Form() {
    const [keys, setKeys] = useState(['old-topic'])
    return (
      <RelatedTopics
        current="to-be"
        articles={[
          { key: 'to-be', title: 'To be', level: 'A1' },
          { key: 'present-simple', title: 'Present Simple', level: 'A1' },
        ]}
        selected={keys}
        onChange={setKeys}
      />
    )
  }
  render(<Form />)
  const picker = screen.getByRole('combobox', { name: 'Добавить связанную тему' })
  expect(within(picker).queryByRole('option', { name: 'A1 · To be' })).toBeNull()
  fireEvent.change(picker, { target: { value: 'present-simple' } })
  expect(screen.getByText('old-topic')).toBeTruthy()
  expect(screen.getByText('Present Simple')).toBeTruthy()
  expect(within(picker).queryByRole('option', { name: 'A1 · Present Simple' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Удалить «Present Simple»' }))
  expect(within(picker).getByRole('option', { name: 'A1 · Present Simple' })).toBeTruthy()
})
