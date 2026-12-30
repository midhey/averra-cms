// @vitest-environment happy-dom

import {
  ExercisePlayer,
  type ExerciseResult,
  LearnPlayerUi,
  LessonPlayer,
} from '@averra/blocks/learn-player'
import {
  LearnExercise,
  LearnLessonContent,
  learnAudioPhraseId,
  learnAudioUrl,
} from '@averra/schema'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lessonNotebook } from '../learn-app/LessonNotebook'

type Keyboard = ReturnType<typeof userEvent.setup>

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function open(exercise: unknown) {
  const model = LearnExercise.parse(exercise)
  const onChecked = vi.fn<(result: ExerciseResult) => void>()
  render(<ExercisePlayer exercise={model} onChecked={onChecked} />)
  const user = userEvent.setup()
  return { user, onChecked }
}

async function press(user: Keyboard, element: HTMLElement, key = '{Enter}') {
  element.focus()
  expect(document.activeElement).toBe(element)
  await user.keyboard(key)
}

async function submit(user: Keyboard) {
  await press(user, screen.getByRole('button', { name: 'Проверить' }))
}

function expectResult(onChecked: ReturnType<typeof open>['onChecked'], correct: boolean) {
  expect(onChecked).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ status: correct ? 'correct' : 'incorrect' }),
  )
  const feedback = screen.getByText(correct ? 'Верно.' : 'Неверно.').closest('[role="status"]')
  expect(feedback).toBeTruthy()
  expect(document.activeElement).toBe(feedback)
}

describe.each([true, false])('плеер, правильный ответ: %s', (correct) => {
  it.each(['choice', 'listen'])('выбирает вариант (%s) с клавиатуры', async (type) => {
    const { user, onChecked } = open({
      type,
      id: 'answer',
      prompt: 'Who called?',
      audio: 'Tess called.',
      options: ['Tess', 'Greg'],
      answer: 0,
      explanation: 'Позвонила Тесс.',
    })
    const options = within(screen.getByRole('group', { name: 'Who called?' }))
    const selected = options.getByRole('radio', { name: correct ? 'Tess' : 'Greg' })
    await press(user, selected, '[Space]')
    expect((selected as HTMLInputElement).checked).toBe(true)
    expect(selected.getAttribute('aria-describedby')).toBeNull()
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Проверить' }))
    await user.keyboard('{Enter}')
    expectResult(onChecked, correct)
    const result = correct ? 'Верный ответ' : 'Неверный ответ'
    expect(
      options.getByRole('radio', { name: correct ? 'Tess' : 'Greg', description: result }),
    ).toBe(selected)
    expect(options.getByText(result, { exact: false })).toBeTruthy()
  })

  it('вписывает пропуск и проверяет Enter', async () => {
    const { user, onChecked } = open({
      type: 'gap',
      id: 'gap',
      prompt: 'I ___ early.',
      answers: ['am'],
    })
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Пропущенное слово' }))
    await user.keyboard(correct ? 'am{Enter}' : 'is{Enter}')
    expectResult(onChecked, correct)
  })

  it('собирает фразу через Enter и пробел', async () => {
    const { user, onChecked } = open({
      type: 'order',
      id: 'order',
      prompt: 'Соберите предложение',
      answer: 'I walk home.',
    })
    const words = correct ? ['I', 'walk', 'home.'] : ['walk', 'I', 'home.']
    for (const word of words)
      await press(user, screen.getByRole('button', { name: word }), '[Space]')
    expect(screen.getByLabelText('Собранное предложение').textContent).toBe(words.join(' '))
    await submit(user)
    expectResult(onChecked, correct)
  })

  it('сопоставляет пары в нативных списках с переходом по Tab', async () => {
    const { user, onChecked } = open({
      type: 'match',
      id: 'match',
      prompt: 'Сопоставьте слова',
      pairs: [
        ['sun', 'солнце'],
        ['moon', 'луна'],
        ['star', 'звезда'],
      ],
    })
    const indexes = correct ? ['0', '1', '2'] : ['1', '0', '2']
    for (const [index, name] of ['sun', 'moon', 'star'].entries()) {
      await user.tab()
      const select = screen.getByRole('combobox', { name })
      expect(document.activeElement).toBe(select)
      await user.selectOptions(select, indexes[index] ?? '')
    }
    await user.tab()
    await user.keyboard('[Space]')
    expectResult(onChecked, correct)
  })

  it('набирает диктант и проверяет клавишей', async () => {
    const { user, onChecked } = open({
      type: 'dictation',
      id: 'dictation',
      audio: 'The sun is up.',
    })
    await press(
      user,
      screen.getByRole('textbox', { name: 'Запишите услышанное' }),
      correct ? 'The sun is up' : 'It is late',
    )
    await user.tab()
    await user.keyboard('{Enter}')
    expectResult(onChecked, correct)
  })

  it('запускает микрофон и проверяет распознанную фразу с клавиатуры', async () => {
    vi.stubGlobal(
      'SpeechRecognition',
      class {
        onresult?: (event: { results: { transcript: string }[][] }) => void
        start() {
          this.onresult?.({
            results: [
              [
                { transcript: 'I can wait.' },
                { transcript: correct ? 'We are going home.' : 'Where are you?' },
              ],
            ],
          })
        }
        abort() {}
      },
    )
    const { user, onChecked } = open({ type: 'speak', id: 'speech', phrase: 'We are going home.' })
    await press(user, screen.getByRole('button', { name: 'Произнести' }))
    expect(screen.getByText(/Совпало/)).toBeTruthy()
    await submit(user)
    expectResult(onChecked, correct)
  })

  it('переключает варианты по вопросам к тексту', async () => {
    const { user, onChecked } = open({
      type: 'reading',
      id: 'reading',
      passage:
        'Tess visited her uncle after school. He was waiting for her in the garden with a bowl of soup.',
      questions: [
        { prompt: 'Who visited?', options: ['Tess', 'Greg'], answer: 0 },
        { prompt: 'What was he holding?', options: ['A ball', 'A bowl of soup'], answer: 1 },
      ],
    })
    await press(user, screen.getByRole('radio', { name: 'Tess' }), '[Space]')
    expect((screen.getByRole('button', { name: 'Проверить' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    await press(
      user,
      screen.getByRole('radio', { name: correct ? 'A bowl of soup' : 'A ball' }),
      '[Space]',
    )
    await submit(user)
    expectResult(onChecked, correct)
  })
})

it('озвучивает аудирование в двух темпах и показывает транскрипт при отказе синтезатора', async () => {
  class Utterance {
    onend?: () => void
    constructor(readonly text: string) {}
  }
  const speak = vi.fn((utterance: Utterance) => utterance.onend?.())
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak, cancel: vi.fn() })
  const { user } = open({
    type: 'listen',
    id: 'audio',
    prompt: 'Ready?',
    audio: 'Woman: I am here.',
    options: ['Yes', 'No'],
    answer: 0,
  })
  expect(screen.queryByText('Woman: I am here.')).toBeNull()
  await press(user, screen.getByRole('button', { name: 'Прослушать' }))
  await press(user, screen.getByRole('button', { name: 'Медленно' }))
  expect(speak).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ lang: 'en-US', rate: 0.92, text: 'I am here.' }),
  )
  expect(speak).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ lang: 'en-US', rate: 0.65, text: 'I am here.' }),
  )
  vi.stubGlobal('speechSynthesis', undefined)
  await press(user, screen.getByRole('button', { name: 'Прослушать' }))
  expect(screen.getByText('Woman: I am here.')).toBeTruthy()
})

it('берёт запись для аудирования и при ошибке воспроизводит тот же текст голосом браузера', async () => {
  const text = 'Mia: I am ready.'
  const key = 'a'.repeat(64)
  const url = learnAudioUrl(key)
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak, cancel: vi.fn() })
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      constructor(readonly text: string) {}
    },
  )
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const lesson = LearnLessonContent.parse({
    title: 'Фраза',
    blocks: [
      {
        id: 'listen',
        type: 'exercise',
        props: {
          id: 'listen',
          type: 'listen',
          audio: text,
          prompt: 'Что прозвучало?',
          options: ['Да', 'Нет'],
          answer: 0,
        },
      },
    ],
  })
  const { container } = render(
    <LessonPlayer
      lesson={{
        ...lesson,
        id: 'lesson',
        audio: {
          keys: { [learnAudioPhraseId({ text, language: 'en-US' })]: key },
          urls: { [key]: url },
        },
      }}
    />,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Прослушать' }))
  const audio = container.querySelector('audio')
  expect(audio?.getAttribute('src')).toBe(url)
  expect(audio?.playbackRate).toBe(1)
  expect(play).toHaveBeenCalledOnce()
  expect(speak).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Остановить озвучку' }))
  expect(pause).toHaveBeenCalledOnce()

  play.mockRejectedValueOnce(new Error('Запись недоступна'))
  await user.click(screen.getByRole('button', { name: 'Медленно' }))
  expect(audio?.playbackRate).toBeCloseTo(0.65 / 0.92)
  await waitFor(() =>
    expect(speak).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ lang: 'en-US', text: 'I am ready.', rate: 0.65 }),
    ),
  )
})

it('при недоступном микрофоне сообщает причину и учитывает пропуск отдельно', async () => {
  vi.stubGlobal('SpeechRecognition', undefined)
  vi.stubGlobal('webkitSpeechRecognition', undefined)
  const { user, onChecked } = open({ type: 'speak', id: 'skip', phrase: 'See you later.' })
  await press(user, screen.getByRole('button', { name: 'Произнести' }))
  expect(screen.getByRole('alert').textContent).toContain('Распознавание речи недоступно')
  await press(user, screen.getByRole('button', { name: 'Пропустить проверку' }))
  expect(onChecked).toHaveBeenCalledExactlyOnceWith({ exerciseId: 'skip', status: 'skipped' })
  expect(document.activeElement?.textContent).toBe('Проверка пропущена.')
})

it('выводит блоки урока по порядку и сохраняет подписи, IPA и лицензию источника', async () => {
  const lesson = LearnLessonContent.parse({
    title: 'Знакомство',
    blocks: [
      {
        type: 'theory',
        id: 'theory',
        props: {
          text: '**Глагол** с *примером*. <script>опасный текст</script>\n\n- **I am** — я\n- **we are** — мы\n\n- Первый пункт',
        },
      },
      {
        type: 'exercise',
        id: 'gap-block',
        props: { type: 'gap', id: 'gap', prompt: 'I ___ fine.', answers: ['am'] },
      },
      { type: 'examples', id: 'examples', props: { items: [['I am ready.', 'Я готов.']] } },
      {
        type: 'vocabulary',
        id: 'words',
        props: { items: [{ word: 'table', ipa: '/ˈteɪbl/', translation: 'стол' }] },
      },
      {
        type: 'dialogue',
        id: 'dialogue',
        props: {
          title: 'At home',
          lines: [{ speaker: 'Kim', text: 'Hi!', translation: 'Привет!' }],
        },
      },
      {
        type: 'phrases',
        id: 'phrases',
        props: {
          title: 'Фразы для работы',
          items: [['Nice to meet you.', 'Приятно познакомиться.']],
        },
      },
      {
        type: 'sources',
        id: 'sources',
        props: {
          items: [{ title: 'Справка', license: 'CC BY-SA 4.0', url: 'https://example.org/' }],
        },
      },
      { type: 'summary', id: 'summary', props: { items: ['Повторить фразы.'] } },
    ],
  })
  const onChecked = vi.fn()
  const { container, rerender } = render(
    <LessonPlayer lesson={{ id: 'lesson', ...lesson }} onChecked={onChecked} />,
  )
  expect(screen.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual([
    'Знакомство',
    'Правило',
    'Упражнения',
    '1 · Пропуск',
    'Примеры',
    'Слова урока',
    'At home',
    'Фразы для работы',
    'Источники',
    'Что запомнить',
  ])
  expect(screen.getByText('Глагол').tagName).toBe('STRONG')
  expect(screen.getByText('примером').tagName).toBe('EM')
  const forms = screen.getByText('I am').closest('ul')
  expect(forms?.querySelectorAll('li')).toHaveLength(2)
  expect(forms?.textContent).toContain('я')
  expect(screen.getByText('Первый пункт').tagName).toBe('LI')
  expect(container.querySelector('script')).toBeNull()
  expect(screen.getByText('/ˈteɪbl/')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Справка' }).getAttribute('href')).toBe(
    'https://example.org/',
  )
  expect(screen.getByText(/CC BY-SA 4.0/)).toBeTruthy()
  const user = userEvent.setup()
  await press(user, screen.getByRole('button', { name: 'Перевод' }))
  expect(screen.getByText('Привет!')).toBeTruthy()
  await press(user, screen.getByRole('textbox', { name: 'Пропущенное слово' }), 'am{Enter}')
  expect(onChecked).toHaveBeenCalledExactlyOnceWith(
    {
      exerciseId: 'gap',
      status: 'correct',
      answer: 'am',
    },
    { type: 'gap', id: 'gap', prompt: 'I ___ fine.', answers: ['am'] },
  )
  rerender(<LessonPlayer lesson={{ id: 'another', ...lesson }} onChecked={onChecked} />)
  expect(
    (screen.getByRole('textbox', { name: 'Пропущенное слово' }) as HTMLInputElement).value,
  ).toBe('')
})

it('после ошибки даёт подсказку и раскрывает ответ без второй отправки результата', async () => {
  const { user, onChecked } = open({
    type: 'gap',
    id: 'gap',
    prompt: 'They ___ at home.',
    answers: ['are'],
    explanation: 'После they нужна форма множественного числа.',
  })
  await press(user, screen.getByRole('textbox', { name: 'Пропущенное слово' }), 'is{Enter}')
  expectResult(onChecked, false)
  expect(screen.getByText('После they нужна форма множественного числа.')).toBeTruthy()
  expect(screen.queryByText('are', { exact: true })).toBeNull()
  await press(user, screen.getByRole('button', { name: 'Показать ответ' }))
  expect(screen.getByText('are', { exact: true })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Скрыть ответ' }).getAttribute('aria-expanded')).toBe(
    'true',
  )
  expect(onChecked).toHaveBeenCalledTimes(1)
})

it('из результата тренировки переходит к следующему заданию и возвращает фокус к материалу', async () => {
  const lesson = {
    id: 'lesson',
    ...LearnLessonContent.parse({
      title: 'Практика',
      blocks: [
        {
          type: 'exercise',
          id: 'first',
          props: {
            type: 'choice',
            id: 'choice',
            prompt: 'I ___ here.',
            options: ['am', 'is'],
            answer: 0,
          },
        },
        {
          type: 'exercise',
          id: 'second',
          props: { type: 'gap', id: 'gap', prompt: 'We ___ here.', answers: ['are'] },
        },
        { type: 'summary', id: 'summary', props: { items: ['Запомни форму глагола.'] } },
      ],
    }),
  }

  function Study() {
    const [answered, setAnswered] = useState<string[]>([])
    return (
      <LessonPlayer
        lesson={lesson}
        study={{ context: 'Урок 1', answered }}
        onChecked={({ exerciseId }) => setAnswered((current) => [...current, exerciseId])}
      />
    )
  }

  render(<Study />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Открыть упражнения' }))
  const first = screen.getByRole('region', { name: '1 · Выбор ответа' })
  expect(document.activeElement).toBe(first)
  await user.click(within(first).getByRole('radio', { name: 'am' }))
  await user.click(within(first).getByRole('button', { name: 'Проверить' }))
  expect(
    screen.getByRole('progressbar', { name: 'Выполнено упражнений' }).getAttribute('value'),
  ).toBe('1')
  await user.click(within(first).getByRole('button', { name: 'Дальше' }))
  const second = screen.getByRole('region', { name: '2 · Пропуск' })
  expect(document.activeElement).toBe(second)
  await press(
    user,
    within(second).getByRole('textbox', { name: 'Пропущенное слово' }),
    'are{Enter}',
  )
  await user.click(within(second).getByRole('button', { name: 'Дальше' }))
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Что запомнить' }))
  expect(screen.queryByRole('button', { name: 'Закрыть упражнения' })).toBeNull()
})

describe('теория, которая начинается с заголовка', () => {
  const lesson = (text: string, topic?: string) => ({
    id: 'own',
    ...LearnLessonContent.parse({
      title: 'Знакомство',
      ...(topic && { topic }),
      blocks: [{ id: 'own', type: 'theory', props: { text } }],
    }),
  })
  const task = '## Твоя очередь\n\nРасскажи о себе.\n\n## Образец\n\nHello!'

  it('называет шаг своим заголовком и не повторяет его в тексте', () => {
    render(<LessonPlayer lesson={lesson(task)} />)
    expect(screen.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual([
      'Знакомство',
      'Твоя очередь',
      'Образец',
    ])
    expect(screen.getByText('Расскажи о себе.')).toBeTruthy()
  })

  it.each([
    [task, 'Твоя очередь', 'выполните задание и сверьтесь с образцом'],
    ['## Present Simple\n\nI am.', 'Present Simple', 'прочитайте правило и примеры'],
    ['I am.', 'правило', 'прочитайте правило и примеры'],
  ])('в тетради подписывает шаг и подсказывает действие: %s', (text, kind, hint) => {
    for (const topic of kind === 'правило' ? ['Глагол to be'] : [undefined, 'Глагол to be']) {
      const { unmount } = render(
        <LearnPlayerUi value={lessonNotebook}>
          <LessonPlayer
            lesson={lesson(text, topic)}
            study={{
              context: 'Урок',
              answered: [],
              frame: (player, navigation) => (
                <>
                  {player}
                  <output>{navigation.hint}</output>
                </>
              ),
            }}
          />
        </LearnPlayerUi>,
      )
      expect(screen.getByText(kind, { selector: 'p' })).toBeTruthy()
      expect(screen.getByRole('status').textContent).toBe(hint)
      unmount()
    }
  })

  it.each([
    ['## Твоя очередь\r\n\r\nТекст', 'Твоя очередь'],
    ['##\tФормы  \r\nТекст', 'Формы'],
    ['## A*\n\nТекст', 'A*'],
    ['## 2 * 3 * 4\n\nТекст', '2 * 3 * 4'],
    ['## **Present** *Simple*\n\nТекст', 'Present Simple'],
  ])('разбирает заголовок так же, как текст урока: %j', (text, title) => {
    render(<LessonPlayer lesson={lesson(text)} />)
    expect(screen.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual([
      'Знакомство',
      title,
    ])
    expect(screen.getByText('Текст')).toBeTruthy()
  })

  it('без текста после заголовка остаётся правилом', () => {
    render(<LessonPlayer lesson={lesson('## Твоя очередь')} />)
    expect(screen.getByRole('heading', { name: 'Правило' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Твоя очередь' })).toBeTruthy()
  })
})

describe('возврат на шаг урока в тетради кабинета', () => {
  const theory = { id: 'rule', type: 'theory', props: { text: 'Прочитайте правило.' } }
  function StepLesson({
    exercise,
    onChecked,
  }: {
    exercise: Record<string, unknown>
    onChecked: (result: ExerciseResult) => void
  }) {
    const [answered, setAnswered] = useState<string[]>([])
    const lesson = LearnLessonContent.parse({
      title: 'Шаги',
      blocks: [{ id: 'task', type: 'exercise', props: { id: 'task', ...exercise } }, theory],
    })
    return (
      <LearnPlayerUi value={lessonNotebook}>
        <LessonPlayer
          lesson={{ id: 'steps', ...lesson }}
          onChecked={(result) => {
            setAnswered((current) => [...current, result.exerciseId])
            onChecked(result)
          }}
          study={{
            context: 'Шаги',
            answered,
            frame: (player, { previous, next }) => (
              <>
                {player}
                {previous && (
                  <button type="button" onClick={previous}>
                    Шаг назад
                  </button>
                )}
                {next && (
                  <button type="button" onClick={next}>
                    Шаг вперёд
                  </button>
                )}
              </>
            ),
          }}
        />
      </LearnPlayerUi>
    )
  }

  it('новый шаг начинается сверху: фокус на части не прокручивает к ней страницу', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    try {
      const user = userEvent.setup()
      render(
        <StepLesson
          exercise={{ type: 'choice', prompt: 'Выберите', options: ['да', 'нет'], answer: 0 }}
          onChecked={vi.fn()}
        />,
      )
      await user.click(screen.getByRole('button', { name: 'Шаг вперёд' }))
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Правило' }))
      expect(scroll).not.toHaveBeenCalled()
    } finally {
      scroll.mockRestore()
    }
  })

  it.each([
    {
      exercise: { type: 'choice', prompt: 'Выберите', options: ['да', 'нет'], answer: 0 },
      answer: (user: Keyboard) => user.click(screen.getByRole('radio', { name: 'нет' })),
      shown: () =>
        (screen.getByRole('radio', { name: 'нет', checked: true }) as HTMLInputElement).value,
    },
    {
      exercise: { type: 'gap', prompt: 'I ___ early.', answers: ['am'] },
      answer: (user: Keyboard) => user.type(screen.getByRole('textbox'), 'is'),
      shown: () => (screen.getByRole('textbox') as HTMLInputElement).value,
    },
    {
      exercise: {
        type: 'order',
        prompt: 'Соберите',
        answer: 'the cat and the dog',
        distractors: ['at home', 'at'],
      },
      answer: async (user: Keyboard) => {
        for (const name of ['at home', 'dog', 'the', 'at'])
          await user.click(screen.getAllByRole('button', { name })[0] as HTMLElement)
      },
      shown: () => {
        const pressed = screen.getAllByRole('button', { pressed: true })
        return [
          screen.getByLabelText('Собранное предложение').textContent,
          ...pressed.map(({ textContent }) => textContent).sort(),
        ]
      },
    },
    {
      // Лишние слова пересекаются с началом фразы: по тексту «I go home» выбор не узнать
      exercise: {
        type: 'order',
        prompt: 'Соберите',
        answer: 'I go',
        distractors: ['I go', 'go home'],
      },
      answer: async (user: Keyboard) => {
        for (const name of ['I', 'go home']) await user.click(screen.getByRole('button', { name }))
      },
      shown: () => [
        screen.getByLabelText('Собранное предложение').textContent,
        ...screen.getAllByRole('button', { pressed: true }).map(({ textContent }) => textContent),
      ],
    },
    {
      exercise: {
        type: 'match',
        prompt: 'Сопоставьте',
        pairs: [
          ['sun', 'солнце'],
          ['moon', 'луна'],
          ['star', 'звезда'],
        ],
      },
      answer: async (user: Keyboard) => {
        for (const [index, select] of [...document.querySelectorAll('select')].entries())
          await user.selectOptions(select, String((index + 1) % 3))
      },
      shown: () => [...document.querySelectorAll('select')].map(({ value }) => value),
    },
    {
      exercise: {
        type: 'reading',
        passage:
          'Tess visited her uncle after school. He was waiting for her in the garden with soup.',
        questions: [
          { prompt: 'Who?', options: ['Tess', 'Greg'], answer: 0 },
          { prompt: 'When?', options: ['Before', 'After'], answer: 1 },
        ],
      },
      answer: async (user: Keyboard) => {
        await user.click(screen.getByRole('radio', { name: 'Greg' }))
        await user.click(screen.getByRole('radio', { name: 'After' }))
      },
      shown: () =>
        screen
          .getAllByRole('radio', { checked: true })
          .map((radio) => (radio as HTMLInputElement).value),
    },
  ])('оставляет проверенный ответ: $exercise.type', async ({ exercise, answer, shown }) => {
    const onChecked = vi.fn<(result: ExerciseResult) => void>()
    render(<StepLesson exercise={exercise} onChecked={onChecked} />)
    const user = userEvent.setup()
    await answer(user)
    await user.click(screen.getByRole('button', { name: 'Проверить' }))
    const before = shown()
    const feedback = document.querySelector('[data-result="incorrect"] [role="status"]')
    expect(feedback?.textContent).toContain('правильно:')

    await user.click(screen.getByRole('button', { name: 'Шаг вперёд' }))
    expect(screen.getByText('Прочитайте правило.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Шаг назад' }))
    expect(screen.queryByRole('button', { name: 'Проверить' })).toBeNull()
    expect(shown()).toEqual(before)
    const kept = document.querySelector('[data-result="incorrect"] [role="status"]')
    expect(kept?.textContent).toBe(feedback?.textContent)
    // Результат уже объявлен: при возврате фокус — на шаге, а не на отзыве
    expect(document.activeElement).not.toBe(kept)
    expect(onChecked).toHaveBeenCalledOnce()
  })

  it('не предлагает снова пропущенное произношение', async () => {
    const onChecked = vi.fn<(result: ExerciseResult) => void>()
    render(
      <StepLesson exercise={{ type: 'speak', phrase: 'See you later.' }} onChecked={onChecked} />,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Пропустить проверку' }))
    await user.click(screen.getByRole('button', { name: 'Шаг вперёд' }))
    await user.click(screen.getByRole('button', { name: 'Шаг назад' }))
    expect(screen.getByText('Проверка пропущена.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Произнести' })).toBeNull()
    expect(onChecked).toHaveBeenCalledOnce()
  })
})
