// @vitest-environment happy-dom
import type { ContextType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ExerciseChoices } from './answer-fields'
import { LearnPlayerUi, PlayerField, PlayerProgress, PlayerSelect } from './player-ui'

/** Набор мастеров-заглушек: видно, что плеер отдал элемент слоту, и с какими пропсами */
const ui = {
  Button: (props) => <button {...props} data-slot="button" />,
  linkClassName: 'link',
  Hint: ({ children }) => <aside>{children}</aside>,
  Material: ({ children }) => <div>{children}</div>,
  Row: ({ children }) => <li>{children}</li>,
  Toc: ({ children }) => <details>{children}</details>,
  Choice: ({ appearance, result, children }) => (
    // biome-ignore lint/a11y/noLabelWithoutControl: радио плеер кладёт внутрь
    <label data-slot="choice" data-appearance={appearance} data-result={result}>
      {children}
    </label>
  ),
  Field: ({ label, multiline }) => (
    <span data-slot="field" data-multiline={multiline ? '' : undefined}>
      {label}
    </span>
  ),
  Select: ({ label }) => <span data-slot="select">{label}</span>,
  Progress: ({ value, max }) => <span data-slot="progress">{`${value}/${max}`}</span>,
} satisfies NonNullable<ContextType<typeof LearnPlayerUi>>

const choices = (appearance?: 'pill' | 'card') => (
  <ExerciseChoices
    prompt="Выберите"
    options={['one', 'two']}
    value={1}
    onPick={() => {}}
    language="en"
    result="incorrect"
    letters
    {...(appearance && { appearance })}
  />
)

describe('слоты LearnPlayerUi', () => {
  it('без кабинета плеер рисует свои элементы на стилях сайта', () => {
    const markup = renderToStaticMarkup(
      <>
        {choices()}
        <PlayerField label="Пропущенное слово" value="" onChange={() => {}} />
        <PlayerField label="Запишите" multiline value="" onChange={() => {}} />
        <PlayerSelect label="Пара" value={-1} onChange={() => {}}>
          <option value={-1}>Выберите пару</option>
        </PlayerSelect>
        <PlayerProgress aria-label="Выполнено" value={1} max={3} />
      </>,
    )
    expect(markup).not.toContain('data-slot')
    // Vitest отдаёт CSS-модули пустыми: класса может не быть
    expect(markup).toMatch(/<label(?: class="[^"]*")? data-result="incorrect" data-part="option">/u)
    expect(markup).toContain('data-part="option-text"')
    expect(markup).toContain('data-part="option-result"')
    expect(markup).toMatch(/<label for="([^"]+)">Пропущенное слово<\/label><input[^>]* id="\1"/u)
    expect(markup).toMatch(/<label for="([^"]+)">Запишите<\/label><textarea[^>]* id="\1"/u)
    expect(markup).toMatch(/<label>Пара<select/u)
    expect(markup).toContain('<progress aria-label="Выполнено" value="1" max="3"></progress>')
  })

  it('в кабинете вариант, поля, выбор и полоса уходят мастерам', () => {
    const markup = renderToStaticMarkup(
      <LearnPlayerUi value={ui}>
        {choices('card')}
        <PlayerField label="Пропущенное слово" value="" onChange={() => {}} />
        <PlayerField label="Запишите" multiline value="" onChange={() => {}} />
        <PlayerSelect label="Пара" value={-1} onChange={() => {}} />
        <PlayerProgress aria-label="Выполнено" value={1} max={3} />
      </LearnPlayerUi>,
    )
    // Неверным отмечен только выбранный вариант; вид варианта — пропс appearance
    expect(markup).toContain('data-slot="choice" data-appearance="card" data-result="incorrect"')
    expect(markup).toContain('data-slot="choice" data-appearance="card">')
    expect(markup).toContain('data-part="option-key" aria-hidden="true">A</span>')
    expect(markup).toContain('<span data-slot="field">Пропущенное слово</span>')
    expect(markup).toContain('<span data-slot="field" data-multiline="">Запишите</span>')
    expect(markup).toContain('<span data-slot="select">Пара</span>')
    expect(markup).toContain('<span data-slot="progress">1/3</span>')
  })

  it('вариант по умолчанию — таблетка урока', () => {
    const markup = renderToStaticMarkup(<LearnPlayerUi value={ui}>{choices()}</LearnPlayerUi>)
    expect(markup).toContain('data-appearance="pill"')
  })
})
