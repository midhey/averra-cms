import { form } from '@averra/schema'
import { urls } from '../urls'
import { editor, expect, sites, test } from './fixtures'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'
import { openLessonPart } from './learn-lesson'

test('с лендинга в тест, открытый урок и аккаунт с сохранённым прогрессом', async ({
  page,
  browser,
  demoSite,
}) => {
  const slug = 'learn-demo'
  const course = 'e2e-english'
  const lessonUrl = `${urls.admin}/learn.html/courses/${course}/lessons/open`
  const testUrl = `${urls.admin}/learn.html/courses/${course}/test`
  const siteUrl = `${urls.renderer}/${slug}/`
  const tutorUrl = `${siteUrl}#course-form`
  const text = 'Проверьте английский перед первым занятием.'
  const site = sites[':siteId']
  const param = { siteId: demoSite.id, slug }
  const saved = await site.pages[':slug'].$put({
    param,
    json: {
      title: 'Курс английского',
      content: {
        blocks: [
          { id: 'hero', type: 'hero', props: { title: 'Курс английского' } },
          { id: 'course-form', type: 'form', props: form.example },
        ],
      },
    },
  })
  expect(saved.status).toBe(200)
  const settings = await site.settings.$patch({
    param: { siteId: demoSite.id },
    json: {
      organization: {
        name: 'Школа английского',
        email: 'school@e2e.test',
      },
    },
  })
  expect(settings.status).toBe(200)

  const ed = editor(page)
  await ed.open(slug)
  await ed.addBlock('Программа курса')
  const courseSelect = ed.field('Курс')
  await expect(courseSelect.locator(`option[value="${course}"]`)).toHaveCount(1)
  await courseSelect.selectOption(course)
  await expect(ed.preview.getByRole('heading', { name: 'Программа курса' })).toBeVisible()
  await ed.addBlock('Тест уровня')
  await courseSelect.selectOption(course)
  await ed.field('Текст').fill(text)
  await ed.publishButton.click()
  await expect(ed.status).toHaveText('Опубликовано. Обнови сайт, чтобы увидеть')

  const noJs = await browser.newContext({ javaScriptEnabled: false })
  try {
    const landing = await noJs.newPage()
    await landing.goto(siteUrl)
    await expect(landing.getByRole('heading', { name: 'Программа курса' })).toBeVisible()
    await expect(landing.getByText('Уровень A1', { exact: true })).toBeVisible()
    await expect(landing.getByRole('link', { name: 'Знакомство', exact: true })).toBeVisible()
    await expect(landing.getByText(/Разговор в классе.*Закрыт/)).toBeVisible()
    await expect(landing.getByRole('link', { name: 'Начать бесплатно' })).toHaveAttribute(
      'href',
      lessonUrl,
    )
    await expect(
      landing
        .locator('section')
        .filter({ hasText: text })
        .getByRole('link', { name: 'Пройти тест уровня' }),
    ).toHaveAttribute('href', testUrl)
  } finally {
    await noJs.close()
  }

  const guest = await browser.newContext({ baseURL: urls.admin })
  try {
    const learner = await guest.newPage()
    await learner.goto(siteUrl)
    const programme = learner
      .locator('section')
      .filter({ has: learner.getByRole('heading', { name: 'Программа курса' }) })
    await programme.getByRole('link', { name: 'Пройти тест уровня' }).click()
    await expect(learner).toHaveURL(testUrl)
    await expect(learner.getByRole('link', { name: 'На сайт' })).toHaveAttribute(
      'href',
      urls.renderer,
    )
    await expect(learner.getByRole('link', { name: 'school@e2e.test' })).toHaveAttribute(
      'href',
      'mailto:school@e2e.test',
    )
    await learner.getByRole('button', { name: 'Начать тест' }).click()
    await learner.getByRole('radio', { name: 'is', exact: true }).check()
    await learner.getByRole('button', { name: 'Ответить' }).click()
    await expect(learner.getByRole('heading', { name: 'Твой уровень — A1' })).toBeVisible()
    await expect(
      learner.getByRole('link', { name: 'Заниматься с преподавателем' }),
    ).toHaveAttribute('href', tutorUrl)
    await learner.getByRole('link', { name: 'Начать с уровня A1' }).click()
    await expect(learner).toHaveURL(lessonUrl)
    await openLessonPart(learner, /^Упражнения/)
    await learner.getByRole('radio', { name: 'I', exact: true }).check()
    await learner.getByRole('button', { name: 'Проверить', exact: true }).first().click()
    await learner.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
    await learner.getByRole('button', { name: 'Проверить', exact: true }).click()
    await learner.locator('summary').filter({ hasText: 'В уроке ·' }).click()
    await learner
      .getByRole('navigation', { name: 'Части урока' })
      .getByRole('link', { name: 'Что запомнить' })
      .click()
    await learner.getByRole('button', { name: 'Завершить урок' }).click()
    await expect(learner.getByRole('heading', { name: /^Урок (пройден|завершён)$/ })).toBeVisible()

    await learner.getByRole('link', { name: 'Закрыть урок' }).click()
    await learner.getByRole('link', { name: 'Войти', exact: true }).click()
    const email = `learn-landing-${Date.now()}@e2e.test`
    await requestLearnCode(learner, email)
    await enterLearnCode(learner, email)
    await completeLearnRegistration(learner)
    await expect(learner.getByRole('heading', { name: 'Мой аккаунт' })).toBeVisible()
    await expect
      .poll(async () => {
        const response = await learner.request.get('/api/learn/app/me/state')
        if (!response.ok()) return undefined
        return (await response.json()).snapshot.state.courses[course]
      })
      .toMatchObject({ lessons: { open: { score: 1 } }, placement: { level: 'A1' } })
  } finally {
    await guest.close()
  }
})
