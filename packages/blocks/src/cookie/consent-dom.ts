import {
  analyticsStorageKeys,
  type ConsentMode,
  type ConsentPorts,
  createConsent,
  forgetCookies,
} from './consent'

// Браузерная часть cookie-уведомления: находит разметку CookieNotice, вешает кнопки, открывает
// окно и вставляет счётчики. Без фреймворков и внешних загрузок; что делать — решает consent.ts.
// Работает и в старых браузерах: <dialog> без showModal (iOS до 15.4) открывается атрибутом open,
// а фокус внутри держит своя ловушка. Глобального HTMLDialogElement там нет вовсе, поэтому окно
// узнаём по тегу, а методы dialog проверяем перед вызовом

/** Канал, по которому вкладки сайта сообщают друг другу о новом выборе */
export const CONSENT_CHANNEL = 'averra_consent'

/** Корень уведомления на странице: его ищет скрипт */
export const CONSENT_ROOT_SELECTOR = '[data-cookie-consent]'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

type AnyFunction = (...args: unknown[]) => void
type AnalyticsWindow = Window & {
  ym?: AnyFunction & { a?: IArguments[]; l?: number }
  dataLayer?: unknown[]
  gtag?: AnyFunction
}

function insertScript(doc: Document, src: string) {
  const script = doc.createElement('script')
  script.async = true
  script.src = src
  doc.head.append(script)
}

/**
 * Метрика и GA4 — те же вызовы, что в их официальных кодах, только номер — проверенный.
 * Вебвизор выключен: он записывает, что посетитель вводит в форму
 */
export function loadAnalytics(doc: Document, ids: { metrika: string; ga4: string }) {
  const win = doc.defaultView as AnalyticsWindow | null
  if (!win) return
  if (ids.metrika !== '') {
    let ym = win.ym
    if (!ym) {
      // Как в официальном коде Метрики: очередь вызовов — объекты arguments, их разбирает tag.js
      const stub = function ym() {
        stub.a = stub.a ?? []
        // biome-ignore lint/complexity/noArguments: формат очереди ym.a — объект arguments
        stub.a.push(arguments)
      } as NonNullable<AnalyticsWindow['ym']>
      stub.l = Date.now()
      ym = stub
      win.ym = stub
    }
    insertScript(doc, 'https://mc.yandex.ru/metrika/tag.js')
    ym(Number(ids.metrika), 'init', {
      clickmap: true,
      trackLinks: true,
      accurateTrackBounce: true,
    })
  }
  if (ids.ga4 !== '') {
    const dataLayer = win.dataLayer ?? []
    win.dataLayer = dataLayer
    // gtag ждёт в dataLayer объект arguments, а не массив: так его код отличает вызовы от данных
    const gtag: AnyFunction = function gtag() {
      // biome-ignore lint/complexity/noArguments: формат dataLayer у gtag — объект arguments
      dataLayer.push(arguments)
    }
    win.gtag = gtag
    gtag('js', new Date())
    gtag('config', ids.ga4)
    insertScript(doc, `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ids.ga4)}`)
  }
}

/** <dialog>; в старых браузерах — элемент без showModal и close */
type DialogElement = HTMLElement & { showModal?: () => void; close?: () => void }

type Modal = {
  open: (opener: Element | null) => void
  close: () => void
  isOpen: () => boolean
}

type ModalOptions = {
  /** Открытые окна по порядку: Tab и Esc — у верхнего (настройки поверх «окна по центру») */
  layers: DialogElement[]
  onEscape: () => void
  onToggle?: (open: boolean) => void
  /**
   * Фокус при открытии — на само окно (у него tabindex="-1"), а не на первую ссылку: иначе первое
   * Enter в окне уведомления уводит на политику вместо выбора
   */
  focusSelf?: boolean
}

/**
 * Модальное окно на <dialog>: showModal, где он есть (фон недоступен, окно поверх всего), иначе
 * атрибут open. Фокус переходит внутрь и не выходит по Tab, Esc закрывает, после закрытия фокус
 * возвращается туда, откуда окно открыли. Tab и Esc слушает document, а не окно: без showModal
 * фокус может оказаться за окном — клик по затемнению ставит его на body, — и ловушка должна
 * вернуть его и оттуда
 */
function modal(root: HTMLElement, dialog: DialogElement, options: ModalOptions): Modal {
  const { layers, onEscape, onToggle = () => {}, focusSelf = false } = options
  const doc = dialog.ownerDocument
  let opener: HTMLElement | null = null
  const focusables = () =>
    Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => !element.closest('[hidden]'),
    )
  const isOpen = () => dialog.hasAttribute('open')
  const isTop = () => layers[layers.length - 1] === dialog

  function onKeydown(event: KeyboardEvent) {
    if (!isTop()) return
    if (event.key === 'Escape') {
      event.preventDefault()
      onEscape()
      return
    }
    if (event.key !== 'Tab') return
    const items = focusables()
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) return
    const active = doc.activeElement
    // Фокус на самом окне или за ним (на body): Tab ведёт к первому элементу окна, Shift+Tab —
    // к его последнему элементу
    const inside = active !== dialog && dialog.contains(active)
    if (event.shiftKey && (active === first || !inside)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !inside)) {
      event.preventDefault()
      first.focus()
    }
  }
  // Фокус ушёл за окно иначе, чем по Tab (экранный диктор, скрипт страницы), — вернуть внутрь
  function onFocusin(event: FocusEvent) {
    const target = event.target as Node | null
    if (!isTop() || !target || dialog.contains(target)) return
    const back = focusables()[0] ?? dialog
    back.focus()
  }
  // Закрытие средствами браузера (кнопка «назад» на Android) — тем же путём, что Esc
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault()
    onEscape()
  })

  return {
    isOpen,
    open(from) {
      if (isOpen()) return
      opener = from instanceof HTMLElement ? from : null
      root.setAttribute('data-modal-open', '')
      layers.push(dialog)
      onToggle(true)
      // У showModal окно модально само, у атрибута open — нет: диктору говорим об этом явно
      dialog.setAttribute('aria-modal', 'true')
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
      doc.addEventListener('keydown', onKeydown)
      doc.addEventListener('focusin', onFocusin)
      const target = focusSelf ? dialog : focusables()[0]
      target?.focus()
    },
    close() {
      if (!isOpen()) return
      doc.removeEventListener('keydown', onKeydown)
      doc.removeEventListener('focusin', onFocusin)
      layers.splice(layers.indexOf(dialog), 1)
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
      dialog.removeAttribute('aria-modal')
      onToggle(false)
      if (!root.querySelector('dialog[open]')) root.removeAttribute('data-modal-open')
      // Кнопка, которая открыла окно, могла пропасть (уведомление скрыто) — тогда фокус на
      // содержимое страницы, а не на body
      if (opener?.isConnected && !opener.closest('[hidden]')) opener.focus()
      else if (layers.length === 0) focusPageContent(doc)
      opener = null
    },
  }
}

/** Стереть ключи счётчиков из localStorage и sessionStorage. Хранилище бывает недоступно */
function forgetStorage(win: Window) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = win[name]
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')
      for (const key of analyticsStorageKeys(keys)) storage.removeItem(key)
    } catch {
      // Хранилище запрещено настройками браузера: счётчик туда тоже ничего не записал
    }
  }
}

/**
 * Разметка внутри шаблона своего блока — не наша: шаблон стоит раньше настоящего уведомления и мог
 * бы подложить копию со своим счётчиком. Граница — обёртка HTML шаблона [data-custom-block-root]:
 * строка документов своего подвала — разметка Averra в его корне, вне обёртки. Своя копия
 * проверки, а не импорт: скрипт остаётся одним маленьким модулем
 */
const insideCustomBlock = (element: Element) => element.closest('[data-custom-block-root]') !== null

/**
 * Уведомление ушло, а фокус был в нём (или окно закрылось и вернуть фокус некуда): без этого
 * фокус упал бы на body, и человек с клавиатуры потерял бы место. Фокус — на содержимое страницы
 * (main, tabindex="-1"), без прокрутки: следующий Tab ведёт по странице с её начала
 */
function focusPageContent(doc: Document) {
  const main = doc.querySelector<HTMLElement>('main')
  if (!main) return
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
  main.focus({ preventScroll: true })
}

/**
 * Плашка и карточка лежат поверх низа страницы: элемент, на который перешёл фокус, оказался бы
 * под ними, а браузер счёл бы его видимым и не прокрутил. Пока они видны, у документа отступ
 * прокрутки снизу — их высота (scroll-padding-bottom), и фокус останавливается над ними
 */
function reserveNoticeSpace(doc: Document, notice: HTMLElement) {
  const html = doc.documentElement
  const update = () => {
    if (notice.hidden) html.style.removeProperty('scroll-padding-bottom')
    else html.style.setProperty('scroll-padding-bottom', `${notice.offsetHeight}px`)
  }
  const ResizeWatcher = doc.defaultView?.ResizeObserver
  const observer = ResizeWatcher ? new ResizeWatcher(update) : null
  return {
    show() {
      update()
      observer?.observe(notice)
    },
    hide() {
      observer?.disconnect()
      update()
    },
  }
}

/** Запустить уведомление на странице. Нет разметки — ничего не делает */
export function startCookieConsent(doc: Document = document) {
  // Не первый в документе, а вне своих блоков: шаблон блока стоит раньше настоящего уведомления
  const root =
    Array.from(doc.querySelectorAll<HTMLElement>(CONSENT_ROOT_SELECTOR)).find(
      (element) => !insideCustomBlock(element),
    ) ?? null
  const win = doc.defaultView
  if (!root || !win) return undefined
  const mode: ConsentMode = root.dataset.mode === 'notice' ? 'notice' : 'consent'
  const notice = root.querySelector<HTMLElement>('[data-consent-notice]')
  const settings = root.querySelector<DialogElement>('dialog[data-consent-settings]')
  const analyticsSwitch = settings?.querySelector<HTMLInputElement>('input[name="analytics"]')
  if (!notice) return undefined

  // Корень без JS скрыт целиком: уведомление показывает только скрипт
  root.hidden = false
  const space = reserveNoticeSpace(doc, notice)
  let lastFocus: Element | null = null
  // Вид «окно по центру» — <dialog>. По тегу, а не instanceof: в iOS до 15.4 HTMLDialogElement нет
  const layers: DialogElement[] = []
  const noticeModal =
    notice.tagName === 'DIALOG'
      ? modal(root, notice, { layers, onEscape: () => noticeModal?.close(), focusSelf: true })
      : null
  // Пока открыто окно настроек, уведомление под ним приглушено (CSS по data-settings-open)
  const settingsModal = settings
    ? modal(root, settings, {
        layers,
        onEscape: () => settingsModal?.close(),
        onToggle: (open) => root.toggleAttribute('data-settings-open', open),
      })
    : null

  // Другие вкладки сайта узнают о новом выборе сразу; в браузере без BroadcastChannel — когда
  // вкладку снова откроют (visibilitychange ниже)
  const channel =
    typeof win.BroadcastChannel === 'function' ? new win.BroadcastChannel(CONSENT_CHANNEL) : null
  const ports: ConsentPorts = {
    readCookies: () => doc.cookie,
    writeCookie: (cookie) => {
      doc.cookie = cookie
    },
    announce: () => channel?.postMessage('changed'),
    loadAnalytics: (ids) => loadAnalytics(doc, ids),
    forgetAnalytics: ({ reload }) => {
      for (const cookie of forgetCookies(doc.cookie, win.location.hostname)) doc.cookie = cookie
      forgetStorage(win)
      if (reload) win.location.reload()
    },
    showNotice: () => {
      if (noticeModal) noticeModal.open(doc.activeElement)
      else {
        notice.hidden = false
        space.show()
      }
    },
    hideNotice: () => {
      const hadFocus = notice.contains(doc.activeElement)
      if (noticeModal) noticeModal.close()
      else {
        notice.hidden = true
        space.hide()
      }
      const active = doc.activeElement
      if (hadFocus && (!active || active === doc.body || notice.contains(active))) {
        focusPageContent(doc)
      }
    },
    openSettings: (analytics) => {
      if (!settingsModal || !analyticsSwitch) return
      analyticsSwitch.checked = analytics
      settingsModal.open(lastFocus)
    },
    closeSettings: () => settingsModal?.close(),
  }
  const consent = createConsent(
    {
      mode,
      metrika: root.dataset.metrika ?? '',
      ga4: root.dataset.ga4 ?? '',
      secure: win.location.protocol === 'https:',
    },
    ports,
  )

  const actions: Record<string, () => void> = {
    all: consent.acceptAll,
    necessary: consent.necessaryOnly,
    ok: consent.acknowledge,
    settings: consent.openSettings,
    save: () => consent.saveSettings(analyticsSwitch?.checked ?? false),
    close: () => settingsModal?.close(),
  }
  root.addEventListener('click', (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>('[data-consent-action]')
    const action = button && actions[button.dataset.consentAction ?? '']
    if (!action) return
    lastFocus = button
    action()
  })
  // «Настройки cookie» внизу страницы: без JS и в режиме уведомления их нет. Подвал, где кроме
  // них ничего (политика не опубликована), без JS скрыт целиком — показываем и его
  if (mode === 'consent' && settingsModal) {
    for (const link of doc.querySelectorAll<HTMLElement>('[data-consent-open]')) {
      if (insideCustomBlock(link)) continue
      link.hidden = false
      const footer = link.closest<HTMLElement>('[data-legal-footer]')
      if (footer) footer.hidden = false
      link.addEventListener('click', () => {
        lastFocus = link
        consent.openSettings()
      })
    }
  }
  // Уведомление убрали со страницы (её содержимое заменили) — сверять больше нечего
  const sync = () => {
    if (root.isConnected) consent.sync()
  }
  if (channel) channel.onmessage = sync
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') sync()
  })
  consent.start()
  return consent
}
