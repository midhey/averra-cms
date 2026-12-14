// Логика cookie-уведомления на сайте — без DOM, чтобы её проверяли юнит-тесты. Браузерную часть
// (кнопки, окно, вставка счётчиков) делает consent-dom.ts через порты ConsentPorts. Выбор
// посетителя — одна cookie первой стороны на год: только выбор, без идентификаторов

/** Имя cookie с выбором посетителя */
export const CONSENT_COOKIE = 'averra_consent'

/** Сколько живёт выбор: год, потом сайт спросит снова */
export const CONSENT_MAX_AGE = 365 * 24 * 60 * 60

/**
 * Выбор посетителя: analytics — «Принять все» или аналитика включена в настройках,
 * necessary — «Только необходимые», notice — «Понятно» в режиме «только уведомление»
 */
export type ConsentChoice = 'analytics' | 'necessary' | 'notice'

export type ConsentMode = 'consent' | 'notice'

/** Сервис аналитики в значении cookie: ym — Метрика, ga — GA4 */
export type AnalyticsService = 'ym' | 'ga'

export type ConsentConfig = {
  mode: ConsentMode
  /** Номер счётчика Метрики или пусто */
  metrika: string
  /** Идентификатор потока GA4 или пусто */
  ga4: string
  /** Сайт открыт по https: cookie выбора — с флагом Secure */
  secure: boolean
}

// Те же шаблоны, что у схемы настроек (MetrikaId, Ga4Id): номер уходит в адрес и вызов счётчика,
// поэтому скрипт проверяет его ещё раз, а не верит атрибуту страницы
const METRIKA_ID = /^\d{4,12}$/
const GA4_ID = /^G-[A-Z0-9]{4,16}$/

/** Номера счётчиков, которые прошли проверку. Пусто — счётчика нет */
export function analyticsIds(config: Pick<ConsentConfig, 'metrika' | 'ga4'>) {
  return {
    metrika: METRIKA_ID.test(config.metrika) ? config.metrika : '',
    ga4: GA4_ID.test(config.ga4) ? config.ga4 : '',
  }
}

/** Сервисы аналитики сайта по проверенным номерам — в порядке, в котором их пишет cookie */
export function analyticsServices(ids: { metrika: string; ga4: string }): AnalyticsService[] {
  const services: AnalyticsService[] = []
  if (ids.metrika !== '') services.push('ym')
  if (ids.ga4 !== '') services.push('ga')
  return services
}

/** Значение cookie по имени из document.cookie */
export function cookieValue(cookies: string, name: string) {
  for (const part of cookies.split(';')) {
    const [key, ...rest] = part.split('=')
    if (key?.trim() === name) return rest.join('=').trim()
  }
  return undefined
}

/**
 * Значение cookie: necessary — отказ от всего, без набора; analytics и notice — с набором
 * сервисов, о которых человеку сказали: analytics.ym, notice.ym.ga. Старое значение без набора
 * (до того, как набор появился) — пустой набор
 */
const CHOICE_VALUE = /^(?:necessary|(analytics|notice)((?:\.(?:ym|ga))*))$/

/**
 * Выбор из cookie. Согласие и «Понятно» действуют, только если покрывают все сервисы сайта
 * сейчас: владелец добавил GA4 — согласившиеся на одну Метрику увидят вопрос снова, а не получат
 * GA4 молча. Незнакомое значение — выбора нет: сайт спросит снова
 */
export function readChoice(
  cookies: string,
  services: readonly AnalyticsService[],
): ConsentChoice | undefined {
  const match = CHOICE_VALUE.exec(cookieValue(cookies, CONSENT_COOKIE) ?? '')
  if (!match) return undefined
  const [, kind, list = ''] = match
  if (kind !== 'analytics' && kind !== 'notice') return 'necessary'
  const known = list.split('.').filter(Boolean)
  return services.every((service) => known.includes(service)) ? kind : undefined
}

/**
 * Счётчики уже работали у этого посетителя: прежний выбор — согласие или «Понятно» (с любым
 * набором сервисов, даже если набор устарел и сайт спрашивает снова). Тогда в браузере могли
 * остаться их cookie и _ym_uid в хранилище
 */
export function hadAnalytics(cookies: string) {
  const match = CHOICE_VALUE.exec(cookieValue(cookies, CONSENT_COOKIE) ?? '')
  return match?.[1] === 'analytics' || match?.[1] === 'notice'
}

/** Значение cookie для выбора: у согласия и «Понятно» — сервисы, о которых сказали */
export const choiceValue = (choice: ConsentChoice, services: readonly AnalyticsService[]) =>
  choice === 'necessary' ? choice : [choice, ...services].join('.')

/** Строка для document.cookie: выбор на год на весь сайт */
export function choiceCookie(
  choice: ConsentChoice,
  secure: boolean,
  services: readonly AnalyticsService[],
) {
  return `${CONSENT_COOKIE}=${choiceValue(choice, services)}; Max-Age=${CONSENT_MAX_AGE}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** Показывать ли уведомление при этом выборе */
export function needsNotice(mode: ConsentMode, choice: ConsentChoice | undefined) {
  // «Понятно» из режима уведомления — не согласие: включили согласие — сайт спросит
  if (mode === 'consent') return choice !== 'analytics' && choice !== 'necessary'
  // Отказ из режима согласия — не ответ на «мы используем cookie»: владелец переключил сайт на
  // уведомление, счётчики уже работают, и отказавшийся должен хотя бы узнать об этом
  return choice !== 'analytics' && choice !== 'notice'
}

/**
 * Следы счётчиков: Метрика (_ym_…), Google Analytics (_ga, _ga_…, _gid, _gat…) и метки рекламы
 * gtag (_gcl_…). Одни и те же префиксы у cookie и ключей localStorage и sessionStorage
 */
const ANALYTICS_KEY = /^(_ym|_ga|_gid|_gat|_gcl)/

/** Имена cookie счётчиков из document.cookie */
export function analyticsCookieNames(cookies: string) {
  return cookies
    .split(';')
    .map((part) => part.split('=')[0]?.trim() ?? '')
    .filter((name) => ANALYTICS_KEY.test(name))
}

/**
 * Ключи хранилища браузера, которые оставили счётчики. Метрика держит _ym_uid и в localStorage и
 * при новом согласии восстановила бы из него прежний идентификатор — стираем и их
 */
export const analyticsStorageKeys = (keys: readonly string[]) =>
  keys.filter((key) => ANALYTICS_KEY.test(key))

/**
 * Домены, на которые счётчик мог поставить cookie: без Domain, сам хост и все его родители
 * (Метрика ставит cookie на домен второго уровня). Стереть cookie можно, только назвав её домен
 */
export function cookieDomains(hostname: string) {
  const parts = hostname.split('.')
  const domains: string[] = ['']
  // IP-адрес и localhost — только сам хост
  if (parts.length < 2 || /^[\d.]+$/.test(hostname))
    return hostname === '' ? domains : ['', hostname]
  for (let index = 0; index < parts.length - 1; index++) {
    domains.push(parts.slice(index).join('.'))
  }
  return domains
}

/**
 * Срок в прошлом рядом с Max-Age=0: браузер стирает cookie по любому из них, а срок в 1970 году
 * истёк наверняка — Max-Age=0 даёт срок «сейчас», и проверка «истёк ли» в ту же миллисекунду
 * может его ещё не засчитать
 */
const EXPIRED = 'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT'

/** Строки для document.cookie, которые стирают cookie счётчиков на всех доменах */
export function forgetCookies(cookies: string, hostname: string) {
  return analyticsCookieNames(cookies).flatMap((name) =>
    cookieDomains(hostname).map(
      (domain) => `${name}=; ${EXPIRED}; Path=/${domain === '' ? '' : `; Domain=${domain}`}`,
    ),
  )
}

/** Что контроллер просит у страницы */
export type ConsentPorts = {
  readCookies: () => string
  writeCookie: (cookie: string) => void
  /**
   * Сказать другим открытым вкладкам сайта, что выбор поменялся: cookie общая, но сама по себе
   * вкладке о перемене не сообщает. Они перечитают выбор (sync)
   */
  announce: () => void
  /** Вставить счётчики с этими номерами */
  loadAnalytics: (ids: { metrika: string; ga4: string }) => void
  /**
   * Согласие отозвано: стереть cookie и ключи хранилища счётчиков (forgetCookies,
   * analyticsStorageKeys). reload — счётчики уже работают на этой странице: перезагрузить её,
   * выгрузить скрипт нельзя
   */
  forgetAnalytics: (options: { reload: boolean }) => void
  showNotice: () => void
  hideNotice: () => void
  /** Открыть окно настроек; analytics — включён ли переключатель аналитики */
  openSettings: (analytics: boolean) => void
  closeSettings: () => void
}

/**
 * Контроллер уведомления. В режиме согласия счётчики грузятся только после выбора «аналитика»
 * — сейчас или сохранённого раньше; в режиме уведомления — сразу, при любом выборе: уведомление
 * только сообщает о них. Вставляет их этот же модуль, а не скрипт в <head>: на сайте нет inline-
 * скриптов, CSP их запрещает
 */
export function createConsent(config: ConsentConfig, ports: ConsentPorts) {
  const ids = analyticsIds(config)
  const services = analyticsServices(ids)
  let choice = readChoice(ports.readCookies(), services)
  // Прежнее согласие могло устареть (владелец добавил GA4 — сайт спрашивает снова), но следы
  // счётчиков от него в браузере остались: отказ на повторный вопрос стирает и их
  let traces = config.mode === 'consent' && hadAnalytics(ports.readCookies())
  let loaded = false

  /** Счётчики работают при этом выборе: в режиме уведомления — всегда */
  const counting = (current: ConsentChoice | undefined) =>
    config.mode === 'notice' || current === 'analytics'

  function load() {
    if (loaded || (ids.metrika === '' && ids.ga4 === '')) return
    loaded = true
    ports.loadAnalytics(ids)
  }

  function choose(next: ConsentChoice) {
    choice = next
    ports.writeCookie(choiceCookie(next, config.secure, services))
    ports.announce()
    ports.closeSettings()
    ports.hideNotice()
    if (counting(next)) {
      load()
    } else if (loaded) {
      loaded = false
      traces = false
      ports.forgetAnalytics({ reload: true })
    } else if (traces) {
      traces = false
      ports.forgetAnalytics({ reload: false })
    }
  }

  return {
    /** Выбор посетителя сейчас */
    get choice() {
      return choice
    },
    /** Счётчики уже вставлены */
    get loaded() {
      return loaded
    },
    /** Страница открылась: счётчики по сохранённому согласию и уведомление, если выбора нет */
    start() {
      if (counting(choice)) load()
      if (needsNotice(config.mode, choice)) ports.showNotice()
    },
    /** «Принять все» */
    acceptAll: () => choose(config.mode === 'consent' ? 'analytics' : 'notice'),
    /** «Только необходимые» */
    necessaryOnly: () => choose('necessary'),
    /** «Понятно» в режиме уведомления */
    acknowledge: () => choose('notice'),
    /** «Настроить» в уведомлении или «Настройки cookie» внизу страницы */
    openSettings: () => ports.openSettings(choice === 'analytics'),
    /** «Сохранить выбор» в окне настроек */
    saveSettings: (analytics: boolean) => choose(analytics ? 'analytics' : 'necessary'),
    /**
     * Выбор могли поменять в другой вкладке: cookie там уже записана. Отзыв согласия — стереть
     * следы и перезагрузить страницу, если счётчики здесь уже работают (выгрузить их нельзя),
     * согласие — включить счётчики. Сам выбор не пишет и другим вкладкам не сообщает
     */
    sync() {
      const next = readChoice(ports.readCookies(), services)
      if (next === choice) return
      choice = next
      if (counting(next)) {
        load()
      } else if (loaded) {
        loaded = false
        traces = false
        ports.forgetAnalytics({ reload: true })
        return
      }
      if (needsNotice(config.mode, next)) {
        ports.showNotice()
      } else {
        ports.closeSettings()
        ports.hideNotice()
      }
    },
  }
}

export type Consent = ReturnType<typeof createConsent>
