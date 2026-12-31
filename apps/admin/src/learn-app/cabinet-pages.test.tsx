// @vitest-environment happy-dom
import {
  defaultTheme,
  initialLearnState,
  type LearnAchievementIcons,
  type LearnCabinetAchievement,
  LearnCourseOutline,
  learnAchievementIcons,
  learnAchievementImagePath,
} from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { createLearnRouter } from './router'
import { cardKey, newCard } from './srs'
import { emptySnapshot } from './sync-batches'
import { cabinetTestTimeout } from './test-timeout'

const photo = LearnCourseOutline.parse({
  slug: 'photo',
  title: 'Мобильная фотография',
  description: 'Композиция и работа со светом.',
  hasPlacement: false,
  hasVocabulary: false,
  modules: [
    { id: 'basics', title: 'Основы', description: 'Настройки камеры телефона.' },
    { id: 'practice', title: 'Практика', description: 'Съёмка в вечернем городе.' },
  ],
  units: [
    {
      id: 'camera',
      title: 'Камера телефона',
      description: '',
      moduleId: 'basics',
      access: 'free',
      lessons: [{ id: 'focus', title: 'Экспозиция и фокус', access: 'free' }],
    },
  ],
})

const focusLesson = {
  id: 'focus',
  title: 'Экспозиция и фокус',
  access: 'free',
  blocks: [
    {
      id: 'theory',
      type: 'theory',
      props: { text: 'Коснись объекта на экране, чтобы навести фокус.' },
    },
    {
      id: 'choice',
      type: 'exercise',
      props: {
        id: 'focus-choice',
        type: 'choice',
        prompt: 'Как навести фокус?',
        options: ['Коснуться объекта на экране', 'Включить вспышку'],
        answer: 0,
      },
    },
  ],
}

// Клиент запросов последнего открытого кабинета: тест может перезапросить данные сам
let cabinetQuery: QueryClient | undefined

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function openCabinet(
  course: LearnCourseOutline,
  achievementIcons?: LearnAchievementIcons,
  achievements?: LearnCabinetAchievement[],
  options?: {
    courses?: LearnCourseOutline[]
    state?: ReturnType<typeof initialLearnState>
    personal?: LearnCourseOutline[]
  },
) {
  const catalog = '/api/learn/app/courses'
  const endpoint = `${catalog}/${course.slug}`
  const profile = {
    id: '38499924-0b91-4c32-8cf2-6c6daa332565',
    name: 'Анна',
    email: 'learner@example.test',
  }
  const state = options?.state ?? initialLearnState()
  const snapshot = { ...emptySnapshot(), state }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const pathname = new URL(input, window.location.origin).pathname
    if (pathname === '/api/learn/app/theme')
      return Response.json({ name: 'Школа', theme: defaultTheme, achievementIcons, achievements })
    if (pathname === catalog) return Response.json(options?.courses ?? [course])
    if (options?.personal && pathname === '/api/learn/app/me/state')
      return Response.json({ profile, snapshot })
    const personal = options?.personal?.find(({ slug }) => pathname === `${catalog}/${slug}`)
    if (personal && init?.credentials === 'same-origin') return Response.json(personal)
    if (pathname === endpoint) return Response.json(course)
    if (pathname === `${endpoint}/lessons/focus`) return Response.json(focusLesson)
    return Response.json({}, { status: 404 })
  })
  const url = '/learn.html/courses'
  const { studentStore } = await import('./student-store')
  studentStore.refresh()
  if (options?.personal) {
    studentStore.open(profile.id)
    studentStore.receive(profile.id, snapshot)
  } else studentStore.update(() => state)
  const router = createLearnRouter(createMemoryHistory({ initialEntries: [url] }))
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  cabinetQuery = query
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

function badgePath(title: string) {
  return screen
    .getByRole('heading', { name: title })
    .closest('li')
    ?.querySelector('svg path')
    ?.getAttribute('d')
}

it('показывает названия и задания опубликованного курса без словаря и теста', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = await openCabinet(photo)
  expect(await screen.findByRole('heading', { level: 1, name: 'Курсы' })).toBeTruthy()
  expect(await screen.findByRole('article', { name: photo.title })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Мои курсы' })).toBeNull()
  expect(screen.getByText('Бесплатно')).toBeTruthy()
  expect(screen.queryByRole('link', { name: /словарь/i })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Не уверены в уровне?' })).toBeNull()

  await user.click(screen.getByRole('link', { name: `Открыть курс: ${photo.title}` }))
  const modules = within(await screen.findByRole('tablist', { name: 'Модули' }))
  expect(modules.getByRole('tab', { name: 'Основы 0 из 1', selected: true })).toBeTruthy()
  await user.click(modules.getByRole('tab', { name: 'Практика 0 из 0' }))
  expect(screen.getByRole('heading', { name: 'Практика' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Тест уровня' })).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Начать курс' }))
  expect(await screen.findByRole('heading', { name: focusLesson.title })).toBeTruthy()
  // По шагу на экран (макет): на первом шаге — только правило, упражнения — на следующем
  expect(screen.getByRole('region', { name: 'Правило' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Упражнения' })).toBeNull()
  const disclosure = screen.getByText('В уроке · Правило').closest('details')
  if (!disclosure) throw new Error('Оглавление урока не найдено')
  expect(within(disclosure).getByText('Упражнения · 0/1').closest('a')).toBeTruthy()
  expect(within(disclosure).queryByText(/Слова урока/)).toBeNull()

  expect(screen.queryByRole('navigation', { name: 'Кабинет ученика' })).toBeNull()
  expect(screen.queryByRole('contentinfo')).toBeNull()
  const controls = within(screen.getByRole('navigation', { name: 'Навигация по уроку' }))
  expect(screen.getByText('шаг 1 из 2')).toBeTruthy()
  await user.click(controls.getByRole('button', { name: 'Дальше' }))
  expect(screen.getByText('шаг 2 из 2')).toBeTruthy()
  const exercises = within(screen.getByRole('region', { name: 'Упражнения' }))
  expect(screen.getByRole('region', { name: 'Упражнения' })).toBe(document.activeElement)
  expect(screen.queryByRole('region', { name: 'Правило' })).toBeNull()
  expect(exercises.getByText('Как навести фокус?')).toBeTruthy()
  expect(exercises.getByRole('radio', { name: 'Коснуться объекта на экране' })).toBeTruthy()
  expect(
    (controls.getByRole('button', { name: 'Завершить урок' }) as HTMLButtonElement).disabled,
  ).toBe(true)
  await user.click(controls.getByRole('button', { name: 'Назад' }))
  expect(screen.getByRole('region', { name: 'Правило' })).toBe(document.activeElement)
  expect(screen.getByText('шаг 1 из 2')).toBeTruthy()
  await user.click(screen.getByRole('link', { name: 'Закрыть урок' }))
  await user.click(await screen.findByRole('link', { name: 'Прогресс' }))
  expect(await screen.findByText(/XP — очки за занятия/)).toBeTruthy()
  expect(screen.queryByText(/тест уровня|повтор карточки|слов в словаре/i)).toBeNull()
  expect(badgePath('Первый шаг')).toBe(learnAchievementIcons.flag.path)
})

it('на прогрессе применяет сохранённый значок только к выбранному достижению', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = await openCabinet(photo, { 'first-lesson': 'rocket' })
  await user.click(await screen.findByRole('link', { name: 'Прогресс' }))
  await screen.findByRole('heading', { name: 'Достижения' })
  expect(badgePath('Первый шаг')).toBe(learnAchievementIcons.rocket.path)
  expect(badgePath('Без ошибок')).toBe(learnAchievementIcons.star.path)
})

it('показывает своё достижение с картинкой и датой после выполнения условия', {
  timeout: cabinetTestTimeout,
}, async () => {
  const badge = {
    id: 'custom-focus',
    title: 'В фокусе',
    description: 'Первый результат по фотографии',
    icon: 'target',
    condition: { type: 'course', slug: photo.slug },
    mediaId: '336517ea-e7ba-444b-b699-c2da9d6d3165',
  } as const
  const user = await openCabinet(photo, undefined, [badge])
  const { studentStore } = await import('./student-store')
  await user.click(await screen.findByRole('link', { name: 'Прогресс' }))
  const title = await screen.findByRole('heading', { name: badge.title })
  const item = title.closest('li')
  if (!item) throw new Error('Не найдена карточка достижения')
  const current = within(item)
  expect(current.getByRole('img', { name: badge.title }).getAttribute('src')).toBe(
    learnAchievementImagePath(badge.mediaId),
  )
  expect(current.getByText('Впереди')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Первый шаг' })).toBeNull()
  studentStore.update((state) => ({
    ...state,
    courses: {
      [photo.slug]: {
        lessons: { focus: { score: 1, completedAt: '2026-12-01' } },
        certificates: {},
        placement: null,
      },
    },
  }))
  expect(await current.findByText(/^Получено /)).toBeTruthy()
  expect(studentStore.getSnapshot().state.achievements[badge.id]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})

it('выдаёт сертификат уровня и достижение за него по объединённому прогрессу', {
  timeout: cabinetTestTimeout,
}, async () => {
  const level = LearnCourseOutline.parse({
    ...photo,
    slug: 'english',
    modules: [{ id: 'a1', level: 'A1', title: 'A1', description: '' }],
    units: photo.units.map((unit) => ({ ...unit, moduleId: 'a1' })),
  })
  const lessons = Object.fromEntries(
    level.units.flatMap((unit) =>
      unit.lessons.map(({ id }) => [id, { score: 1, completedAt: '2026-12-01' }]),
    ),
  )
  await openCabinet(level, undefined, undefined, {
    state: {
      ...initialLearnState(),
      courses: { english: { lessons, certificates: {}, placement: null } },
    },
    personal: [level],
  })
  const { studentStore } = await import('./student-store')
  await waitFor(() =>
    expect(studentStore.getSnapshot().state).toMatchObject({
      courses: { english: { certificates: { a1: '2026-12-01' } } },
      achievements: { level: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    }),
  )
})

it('завершает последнее задание из общей панели и показывает XP за каждую попытку', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = await openCabinet(photo)
  await user.click(await screen.findByRole('link', { name: `Открыть курс: ${photo.title}` }))
  await user.click(await screen.findByRole('link', { name: 'Начать курс' }))
  await screen.findByRole('heading', { name: focusLesson.title })

  async function finishPractice() {
    const controls = within(screen.getByRole('navigation', { name: 'Навигация по уроку' }))
    // Упражнения — следующий шаг урока
    await user.click(controls.getByRole('button', { name: 'Дальше' }))
    const start = screen.getByRole('button', { name: 'Открыть упражнения' })
    await user.click(start)
    expect(screen.getByRole('region', { name: '1 · Выбор ответа' })).toBe(document.activeElement)
    const finish = controls.getByRole('button', { name: 'Завершить урок' }) as HTMLButtonElement
    expect(finish.disabled).toBe(true)
    await user.click(controls.getByRole('button', { name: 'Назад' }))
    expect(start).toBe(document.activeElement)
    await user.click(start)
    await user.click(screen.getByRole('radio', { name: 'Коснуться объекта на экране' }))
    await user.click(screen.getByRole('button', { name: 'Проверить' }))
    expect(finish.disabled).toBe(false)
    await user.click(finish)
    expect(screen.getByRole('heading', { name: /^Урок (пройден|завершён)$/ })).toBe(
      document.activeElement,
    )
  }

  await finishPractice()
  expect(screen.getAllByText('+17 XP')).toHaveLength(2)
  expect(
    within(screen.getByRole('list', { name: 'Шаги урока' }))
      .getAllByRole('listitem')
      .map((step) => step.textContent),
  ).toEqual(['Шаг 1, пройден', 'Шаг 2, пройден'])
  await user.click(screen.getByRole('button', { name: 'Пройти урок ещё раз' }))
  expect(screen.getByText('шаг 1 из 2')).toBeTruthy()
  // Итог урока ушёл вместе с кнопкой: фокус — на заголовке урока, а не на body
  await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'))
  await finishPractice()
  expect(screen.getAllByText('+12 XP')).toHaveLength(2)
})

it('не теряет ответы начатого урока, если фоновая перезагрузка не удалась', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = await openCabinet(photo)
  await user.click(await screen.findByRole('link', { name: `Открыть курс: ${photo.title}` }))
  await user.click(await screen.findByRole('link', { name: 'Начать курс' }))
  await screen.findByRole('heading', { name: focusLesson.title })
  const controls = within(screen.getByRole('navigation', { name: 'Навигация по уроку' }))
  await user.click(controls.getByRole('button', { name: 'Дальше' }))
  await user.click(screen.getByRole('button', { name: 'Открыть упражнения' }))
  await user.click(screen.getByRole('radio', { name: 'Коснуться объекта на экране' }))
  await user.click(screen.getByRole('button', { name: 'Проверить' }))
  const finish = controls.getByRole('button', { name: 'Завершить урок' }) as HTMLButtonElement
  expect(finish.disabled).toBe(false)

  // Сеть пропала: курс и урок перезагружаются с ошибкой, и не один раз
  vi.stubGlobal('fetch', async () => Response.json({}, { status: 503 }))
  if (!cabinetQuery) throw new Error('Кабинет не открыт')
  await cabinetQuery.refetchQueries()
  await cabinetQuery.refetchQueries()
  const failed = (key: string) =>
    cabinetQuery?.getQueryCache().find({ queryKey: ['learn', key, photo.slug], exact: false })
  await vi.waitFor(() => {
    expect(failed('lesson')?.state.status).toBe('error')
    expect(failed('course')?.state.status).toBe('error')
  })
  // Экран успел отрисовать ошибки
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.queryByText('Материалы не загрузились')).toBeNull()
  expect(screen.getByRole('heading', { name: focusLesson.title })).toBeTruthy()
  // Ответ на месте: урок можно завершить
  expect(
    (
      within(screen.getByRole('navigation', { name: 'Навигация по уроку' })).getByRole('button', {
        name: 'Завершить урок',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false)
})

it.each([
  'до завершения',
  'при завершении',
  'при ошибке сети',
  'при молчащей сети',
  'после завершения',
])(
  'обновление упражнения %s сохраняет только ответы своей редакции',
  {
    timeout: cabinetTestTimeout,
  },
  async (when) => {
    const { studentStore } = await import('./student-store')
    if (when === 'при завершении') studentStore.update(initialLearnState)
    const user = await openCabinet(
      photo,
      undefined,
      undefined,
      when === 'при завершении' ? { personal: [photo] } : undefined,
    )
    await user.click(await screen.findByRole('link', { name: `Открыть курс: ${photo.title}` }))
    await user.click(await screen.findByRole('link', { name: 'Начать курс' }))
    await screen.findByRole('heading', { name: focusLesson.title })
    const controls = within(screen.getByRole('navigation', { name: 'Навигация по уроку' }))
    const finish = () =>
      controls.getByRole('button', { name: 'Завершить урок' }) as HTMLButtonElement
    await user.click(controls.getByRole('button', { name: 'Дальше' }))
    await user.click(screen.getByRole('radio', { name: 'Коснуться объекта на экране' }))
    await user.click(screen.getByRole('button', { name: 'Проверить' }))
    expect(finish().disabled).toBe(false)

    // Преподаватель поправил вопрос и верный вариант, id упражнения прежний
    const updated = {
      ...focusLesson,
      blocks: focusLesson.blocks.map((block) =>
        block.type === 'exercise'
          ? { ...block, props: { ...block.props, prompt: 'Как подсветить объект?', answer: 1 } }
          : block,
      ),
    }
    const saved = globalThis.fetch
    let requests = 0
    const network = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      if (!String(input).endsWith('/lessons/focus')) return saved(input, init)
      requests++
      if (when === 'при ошибке сети' || when === 'при молчащей сети') return network.promise
      return Response.json(when === 'после завершения' && requests === 1 ? focusLesson : updated)
    })
    if (when === 'при ошибке сети') {
      await user.click(finish())
      await user.click(finish())
      expect(requests).toBe(1)
      network.reject(new TypeError('Нет сети'))
      expect(await screen.findByText('Верно: 1 из 1 ответа')).toBeTruthy()
      expect(studentStore.getSnapshot().state.xp).toBe(17)
      expect(studentStore.getSnapshot().state.courses.photo?.lessons.focus).toMatchObject({
        score: 1,
      })
      return
    }
    if (when === 'при молчащей сети') {
      await user.click(finish())
      // Пока ответа нет, ученик видит, что нажатие принято
      expect(finish().getAttribute('aria-busy')).toBe('true')
      // Ответа так и нет: кнопка не должна остаться «мёртвой», урок засчитан по загруженной редакции
      expect(await screen.findByText('Верно: 1 из 1 ответа', {}, { timeout: 5_000 })).toBeTruthy()
      expect(requests).toBe(1)
      expect(studentStore.getSnapshot().state.courses.photo?.lessons.focus).toMatchObject({
        score: 1,
      })
      return
    }
    if (when === 'после завершения') {
      await user.click(finish())
      expect(await screen.findByText('Верно: 1 из 1 ответа')).toBeTruthy()
      await cabinetQuery?.refetchQueries()
      await waitFor(() =>
        expect(
          cabinetQuery
            ?.getQueryCache()
            .find({ queryKey: ['learn', 'lesson', photo.slug], exact: false })?.state.data,
        ).toMatchObject({ blocks: updated.blocks }),
      )
      expect(screen.getByText('Верно: 1 из 1 ответа')).toBeTruthy()
      expect(screen.getByText('100%')).toBeTruthy()
      expect(screen.getAllByText('+17 XP')).toHaveLength(2)
      return
    }
    const before = studentStore.getSnapshot()
    if (when === 'при завершении') await user.click(finish())
    else await cabinetQuery?.refetchQueries()
    expect(await screen.findByText('Как подсветить объект?')).toBeTruthy()
    const option = screen.getByRole('radio', {
      name: 'Коснуться объекта на экране',
    }) as HTMLInputElement
    expect(option).toMatchObject({ checked: false, disabled: false })
    expect(finish().disabled).toBe(true)
    if (when === 'при завершении') {
      expect(before.studentId).toBeTruthy()
      expect(studentStore.getSnapshot().pending).toBe(before.pending)
      expect(studentStore.getSnapshot().state.courses.photo?.lessons.focus).toBeUndefined()
      expect(studentStore.next(before.studentId ?? '')?.batch.lessons).toEqual([])
      return
    }

    await user.click(option)
    await user.click(screen.getByRole('button', { name: 'Проверить' }))
    await user.click(finish())
    await screen.findByText('Верно: 0 из 1 ответа')
    expect(studentStore.getSnapshot().state.courses.photo?.lessons.focus?.score).toBe(0)
  },
)

it('объясняет пустой словарь и показывает неделю с границей месяца и правилами XP', {
  timeout: cabinetTestTimeout,
}, async () => {
  vi.setSystemTime(new Date(2026, 11, 2, 12))
  const english = LearnCourseOutline.parse({
    slug: 'english',
    title: 'Английский',
    description: '',
    hasVocabulary: true,
    hasPlacement: true,
    units: [],
  })
  const user = await openCabinet(english)
  const nav = within(await screen.findByRole('navigation', { name: 'Кабинет ученика' }))
  await user.click(await nav.findByRole('link', { name: 'Словарь' }))
  expect(await screen.findByText(/Слова появятся здесь после завершения уроков/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'К урокам' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: /^Повторить слова/ })).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Прогресс' }))
  const week = within(await screen.findByRole('list', { name: 'Опыт по дням, XP' }))
  expect(week.getAllByRole('listitem')).toHaveLength(7)
  expect(week.getByRole('listitem', { name: /четверг, 26 ноября/ })).toBeTruthy()
  expect(
    week.getByRole('listitem', { name: /вторник, 1 декабря/ }).hasAttribute('data-month-start'),
  ).toBe(true)
  expect(
    week.getByRole('listitem', { name: /среда, 2 декабря/ }).getAttribute('aria-current'),
  ).toBe('date')
  const rules = await screen.findByText(/XP — очки за занятия/)
  expect(rules.textContent).toContain('первое завершение урока — 10, за повторное — 5')
  expect(rules.textContent).toContain('за каждый верный ответ — 2, за результат 100% — ещё 5')
  expect(rules.textContent).toContain('За тест уровня — 20. За повтор карточки — 1.')
})

it('ищет по названию и описанию во всём каталоге и раскрывает следующие курсы', {
  timeout: cabinetTestTimeout,
}, async () => {
  const courses = Array.from({ length: 14 }, (_, index) => ({
    ...photo,
    slug: `photo-${index + 1}`,
    title: `Программа ${index + 1}`,
    description: index === 13 ? 'Знакомство со СВЕТОМ' : photo.description,
  }))
  const user = await openCabinet(photo, undefined, undefined, { courses })
  const list = within(await screen.findByRole('region', { name: 'Все курсы' }))
  const search = screen.getByRole('searchbox', { name: 'Поиск по курсам' })
  expect(list.getAllByRole('article')).toHaveLength(12)
  expect(list.queryByRole('group', { name: /фильтр/i })).toBeNull()
  await user.click(list.getByRole('button', { name: 'Показать ещё 2 курса' }))
  expect(list.getAllByRole('article')).toHaveLength(14)
  // Кнопка ушла вместе с последней порцией: фокус — в первой новой карточке, а не на body
  await waitFor(() =>
    expect(
      list.getByRole('article', { name: 'Программа 13' }).contains(document.activeElement),
    ).toBe(true),
  )
  await user.type(search, '  знакомство со светом  ')
  expect(list.getAllByRole('article')).toHaveLength(1)
  expect(list.getByRole('article', { name: 'Программа 14' })).toBeTruthy()
  await user.clear(search)
  expect(list.getAllByRole('article')).toHaveLength(12)
  await user.type(search, 'ПРОГРАММА 13')
  expect(list.getAllByRole('article')).toEqual([
    list.getByRole('article', { name: 'Программа 13' }),
  ])
  await user.type(search, '99')
  expect(list.getByRole('heading', { name: 'По этому запросу курсы не найдены' })).toBeTruthy()
  // Итог поиска диктор слышит из постоянной области статуса, а не из абзаца, который появился
  expect(list.getByText('Курсов не найдено').getAttribute('role')).toBe('status')
})

it('показывает ученику начатые курсы и курсы с открытым доступом', {
  timeout: cabinetTestTimeout,
}, async () => {
  const first = photo.units[0]
  if (!first) throw new Error('Не найден тестовый юнит')
  const paid = {
    ...photo,
    slug: 'paid',
    title: 'Практика фотографа',
    units: [
      {
        ...first,
        access: 'locked' as const,
        lessons: [{ id: 'camera', title: 'Камера', access: 'locked' as const }],
      },
    ],
  }
  const hidden = { ...paid, slug: 'locked', title: 'Закрытый курс' }
  const granted: LearnCourseOutline = {
    ...paid,
    units: [
      { ...first, lessons: [{ id: 'camera', title: 'Камера', access: 'locked', granted: true }] },
    ],
  }
  const saved = initialLearnState()
  saved.courses[photo.slug] = {
    lessons: { focus: { score: 0.4, completedAt: '2026-12-02' } },
    certificates: {},
    placement: null,
  }
  const user = await openCabinet(photo, undefined, undefined, {
    courses: [photo, paid, hidden],
    state: saved,
    personal: [granted],
  })
  const mine = within(await screen.findByRole('region', { name: 'Мои курсы' }))
  const started = within(mine.getByRole('article', { name: photo.title }))
  expect(started.getByText('Идёт')).toBeTruthy()
  expect(started.getByRole('link', { name: 'Продолжить' }).getAttribute('href')).toBe(
    '/learn.html/courses/photo/lessons/focus',
  )
  const available = within(await mine.findByRole('article', { name: paid.title }))
  expect(available.getByText('Не начат')).toBeTruthy()
  expect(available.getByRole('link', { name: 'Начать' }).getAttribute('href')).toBe(
    '/learn.html/courses/paid/lessons/camera',
  )
  expect(mine.queryByRole('article', { name: hidden.title })).toBeNull()
  expect(screen.getByRole('complementary', { name: 'Сегодня' })).toBeTruthy()
  await user.type(screen.getByRole('searchbox', { name: 'Поиск по курсам' }), paid.title)
  expect(mine.getAllByRole('article')).toEqual([mine.getByRole('article', { name: paid.title })])
})

it('показывает ход курса, сохранённый сертификат уровня и сертификат пройденного курса', {
  timeout: cabinetTestTimeout,
}, async () => {
  vi.setSystemTime(new Date(2026, 11, 2, 12))
  const first = photo.units[0]
  if (!first) throw new Error('Не найден тестовый юнит')
  const course: LearnCourseOutline = {
    ...photo,
    modules: [{ id: 'a1', level: 'A1', title: 'Первый уровень', description: '' }],
    units: [
      { ...first, moduleId: 'a1' },
      {
        ...first,
        id: 'light',
        moduleId: undefined,
        lessons: [{ id: 'light', title: 'Портрет', access: 'free' }],
      },
    ],
  }
  const saved = initialLearnState()
  saved.xp = 76
  saved.activity = { '2026-11-30': 30, '2026-12-01': 26, '2026-12-02': 20 }
  saved.streak = { current: 5, best: 5, lastDay: '2026-12-02' }
  saved.courses[course.slug] = {
    lessons: {
      focus: { score: 0.8, completedAt: '2026-12-01' },
      light: { score: 0.6, completedAt: '2026-12-02' },
    },
    placement: null,
    certificates: { a1: '2026-12-01' },
  }
  const user = await openCabinet(course, undefined, undefined, { state: saved })
  await user.click(await screen.findByRole('link', { name: 'Прогресс' }))
  const chart = within(await screen.findByRole('list', { name: 'Опыт по дням, XP' }))
  expect(chart.getByRole('listitem', { name: /30 XP · цель выполнена/i })).toBeTruthy()
  expect(chart.getByRole('listitem', { name: /26 XP · меньше цели/i })).toBeTruthy()
  expect(chart.getByRole('listitem', { name: /20 XP · сегодня, меньше цели/i })).toBeTruthy()
  const ahead = within(screen.getByRole('complementary', { name: 'Впереди' }))
  expect(ahead.getByText('5 / 7')).toBeTruthy()
  const result = within(screen.getByRole('article', { name: course.title }))
  expect(result.getByRole('list', { name: /уровни и модули/i }).textContent).toContain('A1 100%')
  expect(result.getByRole('cell', { name: '80%' })).toBeTruthy()
  expect(result.getByRole('link', { name: 'Сертификат A1' }).getAttribute('href')).toBe(
    '/learn.html/courses/photo/certificate/a1',
  )
  await user.click(result.getByRole('link', { name: 'Сертификат курса' }))
  expect(await screen.findByRole('heading', { name: 'Сертификат курса' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Скачать PNG' })).toBeTruthy()
})

it('повторяет слово по клавишам после ответа и показывает фактически начисленный XP', {
  timeout: cabinetTestTimeout,
}, async () => {
  vi.setSystemTime(new Date(2026, 11, 2, 12))
  const saved = initialLearnState()
  const word = newCard(
    { word: 'focus', translation: 'фокус', example: 'Focus on the picture.' },
    '2026-12-02',
  )
  const id = cardKey(word)
  saved.vocab[id] = word
  saved.xp = 12
  const user = await openCabinet({ ...photo, hasVocabulary: true }, undefined, undefined, {
    state: saved,
  })
  await user.click(await screen.findByRole('link', { name: 'Словарь' }))
  expect(await screen.findByRole('button', { name: 'Прослушать focus' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Удалить focus' })).toBeTruthy()
  await user.click(screen.getByRole('link', { name: /^Повторить слова\s*1/ }))
  expect(await screen.findByRole('heading', { name: 'focus' })).toBe(document.activeElement)
  expect(screen.queryByRole('navigation', { name: 'Кабинет ученика' })).toBeNull()
  await user.keyboard('4')
  expect(screen.getByText('Карточка 1 из 1')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Легко/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Показать ответ' }))
  expect(screen.getByText('Focus on the picture.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Легко Через 4 дня' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Не помню Снова сегодня' })).toBeTruthy()
  await user.keyboard('1')
  expect(await screen.findByText('Карточка 2 из 2')).toBeTruthy()
  await user.click(screen.getByRole('switch', { name: 'Сначала перевод' }))
  expect(screen.getByRole('heading', { name: 'фокус' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Показать ответ' }))
  expect(screen.getByRole('button', { name: 'Не помню Через 1 день' })).toBeTruthy()
  await user.keyboard('4')
  expect(await screen.findByRole('heading', { name: 'Повторение завершено' })).toBe(
    document.activeElement,
  )
  expect(screen.getByText(/Проверено карточек: 2 · \+2 XP/)).toBeTruthy()
  const { studentStore } = await import('./student-store')
  expect(studentStore.getSnapshot().state).toMatchObject({
    xp: 14,
    vocab: { [id]: { interval: 4, due: '2026-12-06' } },
  })
  await user.click(screen.getByRole('link', { name: 'К словарю' }))
  expect(await screen.findByRole('heading', { name: 'Мой словарь' })).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Кабинет ученика' })).toBeTruthy()
})

const twoUnits = LearnCourseOutline.parse({
  slug: 'steps',
  title: 'Курс по шагам',
  description: 'Два юнита по два урока.',
  hasPlacement: false,
  hasVocabulary: false,
  modules: [{ id: 'one', title: 'Основы', description: '' }],
  units: [
    {
      id: 'first',
      title: 'Первый юнит',
      description: '',
      moduleId: 'one',
      access: 'free',
      lessons: [
        { id: 'l1', title: 'Урок один', access: 'free' },
        { id: 'l2', title: 'Урок два', access: 'free' },
      ],
    },
    {
      id: 'second',
      title: 'Второй юнит',
      description: '',
      moduleId: 'one',
      access: 'free',
      lessons: [
        { id: 'l3', title: 'Урок три', access: 'free' },
        { id: 'l4', title: 'Урок четыре', access: 'free' },
      ],
    },
  ],
})

it('на программе курса номер следующего урока сквозной по курсу, а не внутри юнита', {
  timeout: cabinetTestTimeout,
}, async () => {
  const saved = initialLearnState()
  saved.courses[twoUnits.slug] = {
    lessons: {
      l1: { score: 1, completedAt: '2026-12-01' },
      l2: { score: 1, completedAt: '2026-12-02' },
    },
    certificates: {},
    placement: null,
  }
  const user = await openCabinet(twoUnits, undefined, undefined, { state: saved })
  const [open] = await screen.findAllByRole('link', { name: `Продолжить: ${twoUnits.title}` })
  if (!open) throw new Error('Нет ссылки на курс')
  await user.click(open)
  // Следующий — первый урок второго юнита: в юните он первый, в курсе — третий
  expect(await screen.findByRole('link', { name: /^Продолжить урок 3/ })).toBeTruthy()
  expect(screen.getByText('урок 3 из 4')).toBeTruthy()
  const nearby = within(screen.getByRole('list', { name: 'Соседние уроки' }))
  expect(nearby.getByText('Урок три').closest('li')?.getAttribute('aria-current')).toBe('step')
})

it('юнит, пройденный до отзыва доступа, помечен закрытым, а не пройденным', {
  timeout: cabinetTestTimeout,
}, async () => {
  const revoked: LearnCourseOutline = {
    ...twoUnits,
    units: twoUnits.units.map((unit) =>
      unit.id === 'second'
        ? {
            ...unit,
            access: 'locked',
            lessons: unit.lessons.map((lesson) => ({ ...lesson, access: 'locked' })),
          }
        : unit,
    ),
  }
  const saved = initialLearnState()
  saved.courses[revoked.slug] = {
    lessons: {
      l3: { score: 1, completedAt: '2026-12-01' },
      l4: { score: 1, completedAt: '2026-12-02' },
    },
    certificates: {},
    placement: null,
  }
  const user = await openCabinet(revoked, undefined, undefined, { state: saved })
  const [open] = await screen.findAllByRole('link', { name: `Продолжить: ${revoked.title}` })
  if (!open) throw new Error('Нет ссылки на курс')
  await user.click(open)
  const second = within(await screen.findByRole('article', { name: 'Второй юнит' }))
  expect(second.getByText('Закрыт')).toBeTruthy()
  expect(second.queryByText('Пройден ✓')).toBeNull()
})
