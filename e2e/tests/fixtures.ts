import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import type { AppType } from '@averra/api'
import {
  defaultFooter,
  defaultHeader,
  defaultTheme,
  demoPage,
  demoPageTitle,
  type Footer,
  type Header,
  MAIN_PAGE_SLUG,
  pageSlugParam,
  type SiteSettingsPatchInput,
  sameFooter,
  sameHeader,
  sameTheme,
  type Theme,
} from '@averra/schema'
import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { hc } from 'hono/client'
import { ownerStateFile, urls } from '../urls'

/**
 * Cookie сессии владельца из файла, который сохранил проект setup, и Origin админки:
 * без него API не примет изменяющий запрос с cookie. Так ходит в API и сама админка
 */
async function ownerHeaders() {
  const state = JSON.parse(await readFile(ownerStateFile, 'utf8')) as {
    cookies: { name: string; value: string }[]
  }
  const cookie = state.cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
  return { cookie, origin: urls.admin }
}

/** Типизированный клиент API e2e от имени владельца: поменяется API — тесты не скомпилируются */
export const ownerApi = hc<AppType>(urls.api, { headers: ownerHeaders }).api

export const sites = ownerApi.sites

type DemoSite = { id: string; name: string }

/** Название демо-сайта в базе e2e (его кладёт сид API): к нему же возвращает сброс */
export const DEMO_SITE_NAME = 'Демо: ремонт квартир'

/**
 * Демо-сайт — сайт установки: его кладёт API при старте в пустую базу (--dev). Одна установка —
 * один сайт, поэтому id берётся так же, как его берёт админка, — без id в адресе
 */
async function findDemoSite(): Promise<DemoSite> {
  const res = await ownerApi.site.$get()
  if (res.status !== 200) {
    throw new Error(`В базе e2e нет сайта установки: API ответил ${res.status}`)
  }
  const { id, name } = await res.json()
  return { id, name }
}

/**
 * Настройки и главная демо-сайта после полного сброса — так, как их вернул API (с умолчаниями
 * схемы). Следующий сброс сравнивает с ними и пропускает PATCH настроек и публикацию главной, если
 * тест их не менял: каждое из этих действий ставит настоящую сборку Astro (API e2e запущен с
 * PUBLISH_DIR), и сборка шла почти непрерывно, деля процессор с браузером и задерживая тесты,
 * которые ждут свою сборку. Воркер один, поэтому хватает переменных модуля
 */
let settingsAfterReset: unknown
let mainDraftAfterReset: unknown

/** Настройки SEO — как у нового сайта установки: скрыт от поисковиков, остальное пусто */
const demoSettings: SiteSettingsPatchInput = {
  name: DEMO_SITE_NAME,
  cabinet: { enabled: false, headerLink: true },
  titleTemplate: '',
  description: '',
  language: 'ru',
  url: '',
  ogImage: null,
  icon: null,
  hideFromSearch: true,
  verification: {},
  analytics: {},
  organization: {},
  localBusiness: {},
  searchMarkup: {},
  robotsRules: [],
  learnReferenceSeo: {},
  redirects: [],
  cookies: {},
}

async function readSettings(siteId: string) {
  const res = await sites[':siteId'].settings.$get({ param: { siteId } })
  if (res.status !== 200) throw new Error(`Настройки демо-сайта: ${res.status}`)
  return (await res.json()).settings
}

/**
 * Возвращает демо-сайт в исходное состояние: на нём только главная, её черновик и
 * опубликованная версия — демо. Страницы, которые создали другие тесты, удаляются.
 * Так каждый тест стартует с одного и того же известного состояния, в каком бы порядке ни шёл
 */
async function resetDemoSite() {
  const found = await findDemoSite()
  let settingsChanged = false
  const current = await readSettings(found.id)
  if (settingsAfterReset === undefined || !isDeepStrictEqual(current, settingsAfterReset)) {
    const settings = await sites[':siteId'].settings.$patch({
      param: { siteId: found.id },
      json: demoSettings,
    })
    expect(settings.status, 'сброс настроек SEO демо-сайта').toBe(200)
    settingsChanged = true
  }
  const site = { ...found, name: DEMO_SITE_NAME }
  await resetTheme(site.id)
  await resetHeader(site.id)
  await resetFooter(site.id)
  await resetSiteScript(site.id)
  await resetMainPage(site.id)
  await resetRecords(site.id)

  const page = sites[':siteId'].pages[':slug']
  const list = await sites[':siteId'].pages.$get({ param: { siteId: site.id } })
  if (list.status !== 200) throw new Error(`Список страниц демо-сайта: ${list.status}`)
  // Сначала вложенные: удаление раздела поднимает их на уровень выше, и адрес из списка пропал бы
  let rest = (await list.json())
    .filter(({ slug }) => slug !== MAIN_PAGE_SLUG)
    .toSorted((a, b) => b.slug.split('/').length - a.slug.split('/').length)
  if (rest.length > 0) {
    // Опубликованную политику или согласие API не удаляет, пока на них ссылается форма или
    // кабинет учеников (sites/legal-uses.ts): такие страницы — вторым проходом, когда страницы с
    // формами уже удалены. Кабинет без своей политики держит /privacy, поэтому на время удаления
    // политикой назначена главная (она есть всегда), а потом настройка снова пуста. Только когда
    // удалять есть что: каждая правка настроек — тоже сборка
    const policy = (policyPage: string) =>
      sites[':siteId'].settings.$patch({
        param: { siteId: site.id },
        json: { cookies: { policyPage } },
      })
    expect((await policy(MAIN_PAGE_SLUG)).status, 'временная политика — главная').toBe(200)
    for (let pass = 0; pass < 2 && rest.length > 0; pass += 1) {
      const kept: typeof rest = []
      for (const item of rest) {
        const { slug } = item
        const deleted = await page.$delete({
          param: { siteId: site.id, slug: pageSlugParam(slug) },
          // Как админка: страницу, которую переносили, без id API не удаляет
          query: { page: item.id },
        })
        if (deleted.status === 409 && pass === 0) kept.push(item)
        else expect(deleted.status, `удаление страницы ${slug} демо-сайта`).toBe(204)
      }
      rest = kept
    }
    expect((await policy('')).status, 'политика снова не выбрана').toBe(200)
    settingsChanged = true
  }
  await resetCustomBlocks(site.id)
  if (settingsChanged) settingsAfterReset = await readSettings(site.id)
  return site
}

/**
 * Типов записей на демо-сайте нет. До страниц: раздел, внутри которого есть записи, не удалить. А
 * сами записи — до типа: с ними не удалить его
 */
async function resetRecords(siteId: string) {
  const types = sites[':siteId']['record-types']
  const res = await types.$get({ param: { siteId } })
  if (res.status !== 200) throw new Error(`Типы записей демо-сайта: ${res.status}`)
  for (const { key } of await res.json()) {
    const list = await types[':key'].records.$get({ param: { siteId, key } })
    if (list.status !== 200) throw new Error(`Записи «${key}» демо-сайта: ${list.status}`)
    for (const { id } of (await list.json()).records) {
      const deleted = await sites[':siteId'].records[':id'].$delete({ param: { siteId, id } })
      expect(deleted.status, `удаление записи ${id} демо-сайта`).toBe(204)
    }
    const deleted = await types[':key'].$delete({ param: { siteId, key } })
    expect(deleted.status, `удаление типа записей ${key} демо-сайта`).toBe(204)
  }
}

/**
 * Черновик и опубликованная версия главной — демо. Сохранение с публикацией — сборка, поэтому
 * только если тест главную менял
 */
async function resetMainPage(siteId: string) {
  const param = { siteId, slug: MAIN_PAGE_SLUG }
  const page = sites[':siteId'].pages[':slug']
  const current = await page.$get({ param })
  if (current.status !== 200) throw new Error(`Главная демо-сайта: ${current.status}`)
  const main = await current.json()
  if (
    mainDraftAfterReset !== undefined &&
    main.title === demoPageTitle &&
    main.publishedTitle === demoPageTitle &&
    isDeepStrictEqual(main.draft, mainDraftAfterReset) &&
    isDeepStrictEqual(main.published, mainDraftAfterReset)
  ) {
    return
  }
  const saved = await page.$put({ param, json: { title: demoPageTitle, content: demoPage } })
  if (saved.status !== 200) throw new Error(`Сброс черновика демо-страницы: ${saved.status}`)
  mainDraftAfterReset = (await saved.json()).draft
  const published = await page.publish.$post({ json: {}, param })
  expect(published.status, 'публикация демо-страницы').toBe(200)
}

/**
 * Своих блоков на демо-сайте нет (tests/custom-blocks.spec.ts их создаёт): каталог редактора у
 * остальных тестов — 18 встроенных. Страницы с ними уже удалены выше, поэтому блоки удаляются
 */
async function resetCustomBlocks(siteId: string) {
  const custom = sites[':siteId']['custom-blocks']
  const res = await custom.$get({ param: { siteId } })
  if (res.status !== 200) throw new Error(`Свои блоки демо-сайта: ${res.status}`)
  for (const { key } of (await res.json()).blocks) {
    const deleted = await custom[':key'].$delete({ param: { siteId, key } })
    expect(deleted.status, `удаление своего блока ${key}`).toBe(204)
  }
}

/**
 * Тема демо-сайта — по умолчанию. Публикация темы пересобирает сайт, поэтому только если тему
 * поменяли (tests/theme.spec.ts): иначе каждый тест ставил бы лишнюю сборку
 */
async function resetTheme(siteId: string) {
  const theme = sites[':siteId'].theme
  const res = await theme.$get({ param: { siteId } })
  expect(res.status, 'тема демо-сайта').toBe(200)
  const view = (await res.json()) as { published: Theme; unpublished: boolean }
  if (sameTheme(view.published, defaultTheme) && !view.unpublished) return
  expect((await theme.$put({ param: { siteId }, json: defaultTheme })).status).toBe(200)
  expect((await theme.publish.$post({ param: { siteId } })).status).toBe(200)
}

/**
 * Шапки на демо-сайте нет, черновик — по умолчанию (tests/header.spec.ts её публикует). Убрать
 * с сайта — пересборка, поэтому только если шапка там есть
 */
async function resetHeader(siteId: string) {
  const header = sites[':siteId'].header
  const res = await header.$get({ param: { siteId } })
  expect(res.status, 'шапка демо-сайта').toBe(200)
  const view = (await res.json()) as { published: Header | null; draft: Header }
  if (view.published !== null) {
    expect((await header.$delete({ param: { siteId } })).status, 'убрать шапку').toBe(200)
  }
  if (!sameHeader(view.draft, defaultHeader)) {
    expect((await header.$put({ param: { siteId }, json: defaultHeader })).status).toBe(200)
  }
}

/**
 * Подвала на демо-сайте нет (внизу прежняя полоса), черновик — по умолчанию
 * (tests/footer.spec.ts его публикует). Убрать с сайта — пересборка, поэтому только если он там
 */
async function resetFooter(siteId: string) {
  const footer = sites[':siteId'].footer
  const res = await footer.$get({ param: { siteId } })
  expect(res.status, 'подвал демо-сайта').toBe(200)
  const view = (await res.json()) as { published: Footer | null; draft: Footer }
  if (view.published !== null) {
    expect((await footer.$delete({ param: { siteId } })).status, 'убрать подвал').toBe(200)
  }
  if (!sameFooter(view.draft, defaultFooter)) {
    expect((await footer.$put({ param: { siteId }, json: defaultFooter })).status).toBe(200)
  }
}

/** Скрипта сайта нет ни на сайте, ни в черновике (tests/custom-js.spec.ts его публикует) */
async function resetSiteScript(siteId: string) {
  const script = sites[':siteId'].script
  const res = await script.$get({ param: { siteId } })
  expect(res.status, 'скрипт сайта').toBe(200)
  const view = (await res.json()) as {
    published: { script: string; origins: string[] }
    unpublished: boolean
  }
  const empty = { script: '', origins: [] }
  if (view.published.script !== '' || view.published.origins.length > 0) {
    expect((await script.$put({ param: { siteId }, json: empty })).status).toBe(200)
    const published = await script.publish.$post({ param: { siteId }, json: { draft: empty } })
    expect(published.status, 'убрать скрипт сайта').toBe(200)
  } else if (view.unpublished) {
    expect((await script.$delete({ param: { siteId } })).status).toBe(200)
  }
}

export const test = base.extend<{ demoSite: DemoSite }>({
  demoSite: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright требует деструктуризацию первого аргумента фикстуры
    async ({}, use) => {
      await use(await resetDemoSite())
    },
    { auto: true },
  ],
})

export { expect }

/** Тексты демо-лендинга, которые видит человек. Записаны явно: тест сверяет с ними экран */
export const demo = {
  pageTitle: 'Ремонт квартир под ключ',
  heroTitle: 'Ремонт квартир под ключ без сюрпризов в смете',
  featuresTitle: 'Почему выбирают нас',
  ctaTitle: 'Узнайте стоимость ремонта за 1 день',
} as const

/** Редактор и его части так, как их видит человек: по ролям и подписям */
export function editor(page: Page) {
  const blockList = page.getByRole('navigation', { name: 'Блоки страницы' })
  const inspector = page.getByRole('complementary', { name: 'Поля блока' })
  const block = (name: string) => blockList.getByRole('listitem').filter({ hasText: name })
  const items = inspector.getByRole('group', { name: 'Пункты' })
  return {
    /** Редактор страницы по прямому адресу. По умолчанию — главная демо-сайта */
    open: async (slug: string = MAIN_PAGE_SLUG) => {
      await page.goto(`/pages/${slug}`)
      await expect(page.getByLabel('Заголовок страницы')).toBeVisible()
    },
    pageTitle: page.getByLabel('Заголовок страницы'),
    // Только статус редактора: у каждого списка с перетаскиванием своя живая область role=status
    status: page.getByRole('region', { name: 'Публикация' }).getByRole('status'),
    saveButton: page.getByRole('button', { name: 'Сохранить', exact: true }),
    publishButton: page.getByRole('button', { name: 'Опубликовать' }),
    blockList,
    blocks: blockList.getByRole('listitem'),
    block,
    /** Выбрать блок: его поля откроются в инспекторе. Кнопка выбора подписана типом и заголовком */
    selectBlock: (name: string) =>
      block(name)
        .getByRole('button', { name: new RegExp(`^${name}`) })
        .click(),
    /** Ручка перетаскивания блока */
    dragHandle: (name: string) => block(name).getByRole('button', { name: 'Перетащить блок' }),
    /** Что dnd-kit объявил диктору о перетаскивании блоков */
    blockAnnouncement: blockList.getByRole('status'),
    /** Пункты списка в форме блока («Пункты» у «Преимуществ») */
    items,
    itemHandles: items.getByRole('button', { name: 'Перетащить пункт' }),
    itemTitles: items.getByLabel('Заголовок', { exact: true }),
    itemAnnouncement: items.getByRole('status'),
    addBlockButton: blockList.getByRole('button', { name: 'Добавить блок' }),
    addBlockDialog: page.getByRole('dialog', { name: 'Добавить блок' }),
    /** Добавить блок из каталога: окно «Добавить блок», карточка блока по названию */
    addBlock: async (title: string) => {
      await blockList.getByRole('button', { name: 'Добавить блок' }).click()
      const dialog = page.getByRole('dialog', { name: 'Добавить блок' })
      await dialog.getByRole('button', { name: new RegExp(`^${title}`) }).click()
      await expect(dialog).toBeHidden()
    },
    /** Ссылка из полосы редактора на обзор сайта */
    backToSite: page.getByRole('link', { name: 'Назад к сайту' }),
    /** Переключатель ширины предпросмотра */
    device: (name: 'Телефон' | 'Планшет' | 'Компьютер') =>
      page.getByRole('group', { name: 'Ширина предпросмотра' }).getByRole('radio', { name }),
    previewFrame: page.getByTitle('Предпросмотр страницы'),
    inspector,
    field: (label: string) => inspector.getByLabel(label, { exact: true }),
    preview: page.getByTitle('Предпросмотр страницы').contentFrame(),
  }
}

/**
 * Перетаскивает мышью: ручку — на середину цели. Двигаем по шагам, как человек:
 * dnd-kit начинает перетаскивание только после сдвига на несколько пикселей
 */
export async function dragWithMouse(page: Page, handle: Locator, target: Locator) {
  // Мышь достаёт только то, что на экране: обе точки должны поместиться в окно сразу
  await target.scrollIntoViewIfNeeded()
  await handle.scrollIntoViewIfNeeded()
  const from = await handle.boundingBox()
  const to = await target.boundingBox()
  const height = page.viewportSize()?.height ?? 0
  if (!from || !to || to.y < 0 || to.y + to.height > height) {
    throw new Error('Ручка и цель перетаскивания не помещаются на экран вместе')
  }
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 })
  await page.mouse.up()
}

/**
 * Первая стрелка после подъёма с клавиатуры. dnd-kit начинает слушать стрелки и измеряет
 * места пунктов через тик-другой после подъёма: стрелка, нажатая раньше, теряется. Человек
 * так быстро не нажмёт, а тест нажимает, поэтому жмём, пока диктор не объявит новую позицию.
 * Дальше стрелки работают сразу, их жмём как обычно.
 *
 * Ручка за краем экрана при фокусе плавно прокручивает страницу. Пока она едет, пункт съезжает с
 * нового места, и пробел сразу после стрелки поставил бы его на прежнее: ждём, пока прокрутка встанет
 */
export async function firstArrow(
  page: Page,
  key: 'ArrowUp' | 'ArrowDown',
  announcement: Locator,
  expected: string,
) {
  await page.waitForFunction(`new Promise((done) => {
    const start = scrollY
    setTimeout(() => done(scrollY === start), 100)
  })`)
  await expect(async () => {
    await page.keyboard.press(key)
    await expect(announcement).toHaveText(expected, { timeout: 1000 })
  }).toPass({ timeout: 10_000 })
}

/** Опубликованный сайт: рендерер в dev-режиме берёт свежий снимок из API на каждый запрос */
export async function openSite(page: Page, path = '/') {
  const site = await page.context().newPage()
  await site.goto(`${urls.renderer}${path}`)
  return site
}

/**
 * Обзор сайта (/) и экран страниц (/pages) так, как их видит человек:
 * на обоих таблица «Страницы», форма «Новая страница» — только на экране страниц
 */
export function siteScreen(page: Page) {
  const newPageForm = page.getByRole('form', { name: 'Новая страница' })
  return {
    heading: page.getByRole('heading', { level: 1 }),
    pages: page.getByRole('table', { name: 'Страницы' }),
    row: (text: string) =>
      page.getByRole('table', { name: 'Страницы' }).getByRole('row').filter({ hasText: text }),
    newPageForm,
    newPage: {
      title: newPageForm.getByLabel('Заголовок'),
      section: newPageForm.getByLabel('Раздел'),
      slug: newPageForm.getByLabel('Адрес'),
      template: (label: 'С первым экраном' | 'Пустая') =>
        newPageForm.getByRole('radio', { name: label }),
      submit: newPageForm.getByRole('button', { name: 'Создать страницу' }),
    },
  }
}

/**
 * Боковая панель оболочки: название и домен сайта, разделы сайта, разработка, установка и кто вошёл.
 * На десктопе она видна всегда (e2e — окно 1280 px)
 */
export function sidebar(page: Page) {
  const sections = page.getByRole('navigation', { name: 'Разделы сайта' })
  return {
    sections,
    section: (name: string) => sections.getByRole('link', { name: new RegExp(`^${name}`) }),
    /** Свои блоки, скрипт сайта и доступ для ИИ — для разработчика сайта */
    development: page.getByRole('navigation', { name: 'Разработка' }),
    installation: page.getByRole('navigation', { name: 'Установка' }),
    /** Домен сайта в заголовке панели — ссылка на опубликованный сайт (рендерер e2e) */
    siteLink: page.getByRole('link', { name: new URL(urls.renderer).host }),
    logout: page.getByRole('button', { name: 'Выйти' }),
  }
}

/**
 * Окно подтверждения админки (useConfirm, role=alertdialog). Что в нём проверяет человек —
 * фокус, Esc, подписи кнопок — проверяет confirm.spec.ts; здесь только найти и ответить
 */
export const confirmDialog = (page: Page) => page.getByRole('alertdialog')

/**
 * Скрипт в странице для answerDialogs: следит за окном подтверждения, отдаёт его текст
 * (вопрос и описание) в __averraConfirm и нажимает кнопку по ответу. Внизу окна две кнопки,
 * безопасная — та, что в фокусе: порядок у подтверждений и окна удаления страницы разный. Строкой: у e2e нет типов DOM, а скрипт работает в браузере
 */
const WATCH_CONFIRMS = `(() => {
  if (window.__averraConfirmWatch) return
  window.__averraConfirmWatch = true
  const busy = new WeakSet()
  const check = () => {
    for (const dialog of document.querySelectorAll('dialog[role=alertdialog]')) {
      if (!dialog.open) {
        busy.delete(dialog)
        continue
      }
      if (busy.has(dialog)) continue
      busy.add(dialog)
      const title = dialog.querySelector('h2')?.textContent ?? ''
      const described = dialog.getAttribute('aria-describedby')
      const details = described ? (document.getElementById(described)?.textContent ?? '') : ''
      window.__averraConfirm(\`\${title} \${details}\`.trim()).then((yes) => {
        const buttons = [...dialog.querySelectorAll('button')].slice(-2)
        const safe = buttons.find((button) => button === document.activeElement) ?? buttons[0]
        const action = buttons.find((button) => button !== safe)
        const button = yes ? action : safe
        // Удаление страницы открыто нажатию не сразу: окно ждёт ответа API. Человек тоже подождал бы
        const press = () =>
          button?.getAttribute('aria-disabled') === 'true'
            ? dialog.open && setTimeout(press, 50)
            : button?.click()
        press()
      })
    }
  }
  new MutationObserver(check).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open'],
  })
  check()
})()`

/**
 * Считает подтверждения и отвечает на них по очереди: true — действие («Удалить»), false —
 * безопасная кнопка («Оставить»). Подтверждения админки — её окно, а не confirm() браузера:
 * в странице следит MutationObserver, текст (вопрос и описание) уходит сюда, ответ — нажатием
 * кнопки окна. Системные окна (beforeunload при перезагрузке с правками) — из той же очереди
 */
export function answerDialogs(page: Page, answers: boolean[]) {
  const messages: string[] = []
  const answer = (text: string) => {
    messages.push(text)
    return answers.shift() ?? false
  }
  page.on('dialog', (dialog) => (answer(dialog.message()) ? dialog.accept() : dialog.dismiss()))
  const ignore = () => {}
  void page
    .exposeFunction('__averraConfirm', answer)
    .then(() =>
      Promise.all([page.addInitScript({ content: WATCH_CONFIRMS }), page.evaluate(WATCH_CONFIRMS)]),
    )
    .catch(ignore)
  return messages
}

/** Панель «История» редактора так, как её видит человек */
export function historyPanel(page: Page) {
  const panel = page.getByRole('complementary', { name: 'История публикаций' })
  return {
    toggle: page.getByRole('button', { name: 'История', exact: true }),
    panel,
    versions: panel.getByRole('listitem'),
    /** Кнопка версии по номеру: «Версия 1», но не «Версия 10» */
    version: (n: number) => panel.getByRole('button', { name: new RegExp(`^Версия ${n}(?!\\d)`) }),
    restoreButton: panel.getByRole('button', { name: 'Вернуть в черновик' }),
    showDraftButton: panel.getByRole('button', { name: 'Показать черновик' }),
  }
}

/** Медиатека сайта так, как её видит человек */
export function mediaScreen(page: Page) {
  const grid = page.getByRole('list', { name: 'Картинки сайта' })
  return {
    open: async () => {
      await page.goto('/media')
      await expect(page.getByRole('heading', { level: 1, name: 'Медиатека' })).toBeVisible()
    },
    fileInput: page.getByLabel('Загрузить картинку'),
    status: page.getByRole('status'),
    alert: page.getByRole('alert'),
    grid,
    item: (name: string) => grid.getByRole('listitem').filter({ hasText: name }),
    deleteButton: (name: string) => page.getByRole('button', { name: `Удалить «${name}»` }),
  }
}

/**
 * Сколько строк занимает текст элемента: у каждой строки свой прямоугольник с другим верхом.
 * Так ловится перенос посреди слова в ячейке таблицы («owner@manual.te / st»)
 */
export function lineCount(locator: Locator) {
  return locator.evaluate((element) => {
    const range = element.ownerDocument.createRange()
    range.selectNodeContents(element)
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
  })
}

/**
 * Элемент виден глазами, а не только диктору. toBeVisible считает видимым и `visually-hidden`
 * (1 × 1 px с clip-path), и прозрачное, и уведённое за край страницы. Поэтому у самого элемента и
 * у всех предков смотрим: размер не меньше 2 px (обрезка clip-path без крошечного размера —
 * украшение, а не скрытие), непрозрачность и положение. Узел с display: contents своей рамки не
 * имеет (0 × 0) — его пропускаем
 */
export async function expectSeenByEye(locator: Locator) {
  await expect(locator).toBeVisible()
  const hidden = await locator.evaluate((element) => {
    const view = element.ownerDocument.defaultView
    for (let node = element; node; node = node.parentElement) {
      const style = view.getComputedStyle(node)
      if (style.display === 'contents') continue
      const rect = node.getBoundingClientRect()
      const name = `${node.tagName.toLowerCase()}.${node.className}`
      if (rect.width <= 1 || rect.height <= 1) return `${name}: размер ${rect.width}×${rect.height}`
      if (Number(style.opacity) === 0) return `${name}: opacity 0`
      // За левый или верхний край документа не прокрутить: left: -9999px и подобное
      if (rect.right + view.scrollX <= 0 || rect.bottom + view.scrollY <= 0) {
        return `${name}: за краем страницы`
      }
    }
    return null
  })
  expect(hidden, 'элемент или его предок скрыт от глаз').toBeNull()
}
