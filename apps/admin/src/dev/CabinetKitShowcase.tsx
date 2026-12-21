import { Theme, themePresets } from '@averra/schema'
import { type ReactNode, useState } from 'react'
import { learnThemeCss } from '../theme/learn-theme'
import { Breadcrumbs, type CrumbLinkProps } from '../ui/Breadcrumbs'
import { BurgerMenu } from '../ui/BurgerMenu'
import { Button, buttonClassName, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { CardStack } from '../ui/CardStack'
import { Checkbox } from '../ui/Checkbox'
import { ChoiceOption } from '../ui/ChoiceOption'
import { Disclosure } from '../ui/Disclosure'
import { EmptyState } from '../ui/EmptyState'
import { FilterChips } from '../ui/FilterChips'
import { FolderCard } from '../ui/FolderCard'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { LevelRoad, type LevelRoadItem } from '../ui/LevelRoad'
import { LevelTag } from '../ui/LevelTag'
import { LogoText } from '../ui/LogoText'
import type { LevelIndex, StickerTone } from '../ui/notebook'
import { PaperSheet } from '../ui/PaperSheet'
import { ProgressBar } from '../ui/ProgressBar'
import { SegmentedControl } from '../ui/SegmentedControl'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { Stamp } from '../ui/Stamp'
import { StatusPill } from '../ui/StatusPill'
import { Sticker } from '../ui/Sticker'
import { Switch } from '../ui/Switch'
import { Tabs } from '../ui/Tabs'
import { Tape, type TapePosition } from '../ui/Tape'
import { TextLink, TextLinkButton } from '../ui/TextLink'
import styles from './CabinetKitShowcase.module.scss'

/** Разделы кабинета в меню витрины: id, подпись, значок — как у остальных разделов */
export const cabinetKitSections = [
  { id: 'kit-buttons', label: 'Кабинет: кнопки', icon: 'overview' },
  { id: 'kit-links', label: 'Кабинет: ссылки', icon: 'pages' },
  { id: 'kit-states', label: 'Кабинет: прогресс и сообщения', icon: 'status' },
  { id: 'kit-chips', label: 'Кабинет: фильтры', icon: 'check' },
  { id: 'kit-tabs', label: 'Кабинет: вкладки-карточки', icon: 'pages' },
  { id: 'kit-crumbs', label: 'Кабинет: крошки', icon: 'chevron-right' },
  { id: 'kit-disclosure', label: 'Кабинет: раскрывашки', icon: 'menu' },
  { id: 'kit-notebook', label: 'Кабинет: тетрадь', icon: 'palette' },
  { id: 'kit-sheets', label: 'Кабинет: листы и стикеры', icon: 'pages' },
  { id: 'kit-folders', label: 'Кабинет: папки и стопка', icon: 'media' },
  { id: 'kit-levels', label: 'Кабинет: уровни и шаги', icon: 'status' },
  { id: 'kit-menu', label: 'Кабинет: меню и логотип', icon: 'header' },
] as const

// Тема «тетради» с досок кабинета: кремовая бумага, тёмно-зелёный акцент, рукописный акцентный
// шрифт. Это пример темы сайта, в коде цветов нет — кабинет берёт их из темы
const notebookTheme = Theme.parse({
  colors: {
    background: '#f2ece1',
    surface: '#fbf8f2',
    text: '#1d2b23',
    muted: '#5e665f',
    accent: '#1f3d2c',
    onAccent: '#f2ece1',
    border: '#e2d9c8',
  },
  fonts: { heading: 'playfair-display', body: 'golos-text', accent: 'caveat' },
  radius: 'small',
  // Фокус терракотой, как на досках: от него — чернила рукописных пометок (--hand-ink)
  focus: '#a8481f',
})

const themes = {
  notebook: { title: 'Тетрадь', theme: notebookTheme },
  night: {
    title: 'Ночная',
    theme: themePresets.find(({ id }) => id === 'night')?.theme ?? notebookTheme,
  },
  strict: {
    title: 'Строгая',
    theme: themePresets.find(({ id }) => id === 'strict')?.theme ?? notebookTheme,
  },
} as const

type ThemeId = keyof typeof themes

const STATES = [
  ['rest', 'обычная'],
  ['hover', 'наведение'],
  ['focus', 'фокус'],
  ['disabled', 'выключена'],
  ['unavailable', 'недоступна'],
  ['busy', 'занята'],
] as const

// Кнопки тёмной карточки: те же состояния, на тёмной подложке
const DARK_VARIANTS = [
  ['inverse', 'Светлая'],
  ['outline', 'Контурная'],
  ['highlight', 'Яркая'],
] as const

type DemoState = (typeof STATES)[number][0]

/** Пропсы кнопки витрины для состояния: наведение и фокус — принудительно, без мыши */
function demoProps(state: DemoState) {
  return {
    disabled: state === 'disabled',
    'aria-disabled': state === 'unavailable' || undefined,
    loading: state === 'busy',
    'data-demo-state': state === 'hover' || state === 'focus' ? state : undefined,
  }
}

const VARIANTS = [
  ['primary', 'Главная'],
  ['secondary', 'Вторичная'],
  ['quiet', 'Тихая'],
  ['danger', 'Опасная'],
] as const

const demoLink = (props: CrumbLinkProps) => <a href="#kit-crumbs" {...props} />

const TAPES: readonly TapePosition[] = [
  'top',
  'top-left',
  'top-right',
  'corner-left',
  'corner-right',
]
const TONES: readonly StickerTone[] = [1, 2, 3, 4]
const LEVELS: readonly LevelIndex[] = [1, 2, 3, 4, 5, 6]

// Дорога уровней с главной (доска HomeV3): данные — пример курса, интерфейс знает только номер
const ROAD: readonly LevelRoadItem[] = [
  ['A1', 'Начальный', 'Hello! · Вещи вокруг · Моя семья', '44 урока'],
  ['A2', 'Элементарный', 'Сейчас и обычно · Истории жизни · Еда', '44 урока'],
  ['B1', 'Средний', 'Жизненный опыт · Истории · Будущее', '44 урока'],
  ['B2', 'Выше среднего', 'Рассказы · Взгляд вперёд · Чужие слова', '44 урока'],
  ['C1', 'Продвинутый', 'Акцент · Если бы да кабы · Пассив', '26 уроков'],
  ['C2', 'В совершенстве', 'Фокус · Оттенки смысла · Идиомы', '26 уроков'],
].map(([code = '', title, description, count]) => ({
  code,
  title,
  description,
  meta: `${count} →`,
  link: (props) => <a href="#kit-levels" {...props} />,
}))

const LESSON_STEPS = ['Правило', 'Слова', 'Диалог', 'Упражнение 1', 'Упражнение 2', 'Аудио', 'Итог']
const TEST_PARTS = ['Грамматика', 'Лексика', 'Чтение', 'Аудирование']

const MENU_ITEMS = [
  { label: 'Главная', href: '#kit-menu', current: true },
  { label: 'Курсы', href: '#kit-menu' },
  { label: 'Словарь', href: '#kit-menu' },
  { label: 'Прогресс', href: '#kit-menu' },
  { label: 'Справочник', href: '#kit-menu' },
  { label: 'На сайт ↗', href: '#kit-menu' },
]

const menuActions = (
  <>
    <a href="#kit-menu" className={buttonClassName({ variant: 'secondary' })}>
      <Icon name="user" />
      Войти в кабинет
    </a>
    <a href="#kit-menu" className={buttonClassName({ variant: 'primary' })}>
      Записаться на пробный урок →
    </a>
  </>
)

const menuLogo = <LogoText text="Школа Пример" highlight="Пример" size="small" href="#kit-menu" />

type SectionProps = { id: string; title: string; children: ReactNode }

/**
 * Мастер-компоненты в теме кабинета: каждое состояние на виду, в трёх темах сайта (светлая
 * «тетрадь», тёмная, строгая без скруглений). Обёртка — как корень кабинета: data-learn-theme
 * и переменные темы сайта на ней же
 */
export function CabinetKitShowcase({ Section }: { Section: (props: SectionProps) => ReactNode }) {
  const [themeId, setThemeId] = useState<ThemeId>('notebook')
  const [filter, setFilter] = useState<'all' | 'due' | 'new' | 'learned'>('all')
  const [moduleTab, setModuleTab] = useState<'a1' | 'a2' | 'b1'>('a1')
  const [accessKind, setAccessKind] = useState<'all' | 'paid' | 'free'>('all')
  return (
    <div className={styles.cabinet} data-demo-cabinet="" data-learn-theme="">
      <style>{learnThemeCss(themes[themeId].theme, '[data-demo-cabinet]')}</style>
      <SegmentedControl
        legend="Тема сайта для разделов кабинета"
        options={Object.entries(themes).map(([value, { title }]) => ({
          value: value as ThemeId,
          label: title,
        }))}
        value={themeId}
        onChange={setThemeId}
      />

      <Section id="kit-buttons" title="Кабинет: кнопки">
        <p className={styles.note}>
          Рамка у всех видов (у залитой — цвета заливки), высота строки и отступы одни: главная и
          вторичная рядом одного размера.
        </p>
        <div className={styles.row}>
          <Button variant="primary" size="xl">
            Узнать свой уровень →
          </Button>
          <Button variant="secondary" size="xl">
            Сразу к урокам
          </Button>
        </div>
        <p className={styles.note}>
          Первый экран и «Повторить слова» — size="xl" (17 px). Кнопка формы входа — size="large" и
          block: во всю ширину колонки, подпись по центру.
        </p>
        <div className={styles.narrow}>
          <Button variant="primary" size="large" block>
            Получить код
          </Button>
        </div>
        <p className={styles.note}>
          «К оглавлению курса» — вид brand: вторичная с рамкой цвета темы. wrap — длинная подпись
          переносится, кнопка не шире колонки (кнопка в узкой карточке курса).
        </p>
        <div className={styles.row}>
          <Button variant="brand">К оглавлению курса</Button>
          <Button variant="brand" data-demo-state="hover">
            Наведение
          </Button>
        </div>
        <div className={styles.narrow}>
          <Button variant="primary" wrap>
            Продолжить урок «Present Perfect и разница с Past Simple»
          </Button>
        </div>
        <div className={styles.row}>
          <TextLinkButton variant="action">Изменить почту</TextLinkButton>
          <TextLinkButton variant="action" disabled>
            Выключена (disabled)
          </TextLinkButton>
          {/* Так её держат на минуту паузы: в фокусе, но выглядит недоступной */}
          <TextLinkButton variant="action" aria-disabled>
            Отправить код ещё раз
          </TextLinkButton>
          <TextLinkButton variant="action" loading>
            Меняем почту
          </TextLinkButton>
          <TextLinkButton variant="action" danger>
            Удалить аккаунт…
          </TextLinkButton>
        </div>
        <div className={styles.row}>
          <Button variant="primary">Продолжить урок</Button>
          <Button variant="secondary" icon="user">
            Войти в кабинет
          </Button>
          <Button variant="quiet" icon="history">
            История
          </Button>
          <Button variant="danger" icon="trash">
            Удалить слово
          </Button>
        </div>
        <div className={styles.row}>
          <Button variant="primary" size="small">
            Маленькая главная
          </Button>
          <Button size="small">Маленькая вторичная</Button>
          <Button variant="quiet" size="small">
            Отмена
          </Button>
          <Button loading>Сохраняю…</Button>
          <IconButton label="Закрыть подсказку" icon="close" variant="secondary" />
          <IconButton label="Настройки урока" icon="settings" />
          <IconButton label="Выход из кабинета: недоступна" icon="logout" aria-disabled />
          <IconButton label="Выход из кабинета: занята" icon="logout" loading />
        </div>
        <div className={styles.row}>
          <IconButton
            label="Озвучить слово"
            icon="play"
            variant="secondary"
            size="compact"
            shape="round"
          />
          <IconButton label="Удалить слово" icon="trash" variant="secondary" size="compact" />
          <Button size="compact">Компактная</Button>
        </div>
        <p className={styles.note}>
          size="compact" — строка списка слов: 28 px, на сенсорном экране 44. Круг — shape="round".
        </p>
        <table className={styles.states}>
          <caption className="visually-hidden">Состояния кнопок кабинета</caption>
          <thead>
            <tr>
              <td />
              {STATES.map(([state, label]) => (
                <th key={state} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {VARIANTS.map(([variant, name]) => (
              <tr key={variant}>
                <th scope="row">{name}</th>
                {STATES.map(([state, label]) => (
                  <td key={state}>
                    <Button variant={variant} {...demoProps(state)}>
                      {name}: {label}
                    </Button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className={styles.inverse}>
          <p>Тёмная карточка «С чего начать»: светлая кнопка — вид inverse.</p>
          <div className={styles.row}>
            <Button variant="inverse" size="large">
              Начать с A2
            </Button>
          </div>
          <p>Вторичная рядом с ней («Тест уровня» в программе курса) — вид outline.</p>
          <div className={styles.row}>
            <Button variant="outline">Тест уровня</Button>
          </div>
          <ProgressBar tone="inverse" size="thin" value={3} max={8} aria-label="Пройдено уроков" />
          <p>«Следующий урок», «Начать с уровня…»: яркая заливка темы — вид highlight.</p>
          <div className={styles.row}>
            <Button variant="highlight" size="large">
              Следующий урок
            </Button>
          </div>
          <table className={styles.states}>
            <caption className="visually-hidden">Состояния кнопок тёмной карточки</caption>
            <thead>
              <tr>
                <td />
                {STATES.map(([state, label]) => (
                  <th key={state} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DARK_VARIANTS.map(([variant, name]) => (
                <tr key={variant}>
                  <th scope="row">{name}</th>
                  {STATES.map(([state, label]) => (
                    <td key={state}>
                      <Button variant={variant} {...demoProps(state)}>
                        {name}: {label}
                      </Button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="kit-links" title="Кабинет: ссылки">
        <p className={styles.prose}>
          Обычная ссылка в тексте — <a href="#kit-links">цвет текста темы</a> и тонкая линия, под
          курсором — акцент. Синего браузерного цвета нет нигде, в том числе у{' '}
          <TextLink href="#kit-links">ссылки через TextLink</TextLink>.
        </p>
        <div className={styles.row}>
          <TextLink href="#kit-links" variant="action">
            Все курсы →
          </TextLink>
          <TextLink href="#kit-links" variant="action">
            Открыть справочник →
          </TextLink>
          <TextLink href="#kit-links" variant="action" size="caption">
            Справочник курса
          </TextLink>
          <TextLinkButton variant="action" size="caption">
            Пройти урок ещё раз
          </TextLinkButton>
        </div>
        <p className={styles.note}>
          Кегль — пропс size: без него как текст вокруг, body, caption. Страница кегль ссылки не
          меняет.
        </p>
        <div className={styles.inverse}>
          <p>
            На тёмной карточке ссылка берёт цвет карточки: <a href="#kit-links">подробнее</a>.
          </p>
        </div>
      </Section>

      <Section id="kit-states" title="Кабинет: прогресс, сообщения, поля">
        <div className={styles.grid}>
          <ProgressBar value={5} max={12} aria-label="Пройдено уроков курса" />
          <ProgressBar tone="level" value={7} max={20} aria-label="Пройдено карточек" />
          <ProgressBar tone="action" value={12} max={20} aria-label="Есть записи" />
        </div>
        {/* Вариант ответа плеера: таблетка урока, карточка теста уровня, неверный после проверки */}
        <fieldset className={styles.row}>
          <legend>Вариант ответа (ChoiceOption)</legend>
          <ChoiceOption>
            <input type="radio" name="kit-choice" defaultChecked />{' '}
            <span data-part="option-text">went</span>
          </ChoiceOption>
          <ChoiceOption result="incorrect">
            <input type="radio" name="kit-choice-checked" defaultChecked />{' '}
            <span data-part="option-text">goed</span>
            <span data-part="option-result">× Неверный ответ</span>
          </ChoiceOption>
          <ChoiceOption appearance="card">
            <input type="radio" name="kit-choice-card" defaultChecked />
            <span data-part="option-key" aria-hidden="true">
              A
            </span>
            <span data-part="option-text">I have been here since Monday.</span>
          </ChoiceOption>
          <ChoiceOption appearance="card">
            <input type="radio" name="kit-choice-card" />
            <span data-part="option-key" aria-hidden="true">
              B
            </span>
            <span data-part="option-text">I am here since Monday.</span>
          </ChoiceOption>
        </fieldset>
        <InlineAlert tone="info" live>
          Сейчас прогресс хранится только в этой вкладке.
        </InlineAlert>
        <InlineAlert tone="warning" title="Тестовый режим оплаты: деньги не спишутся" />
        <InlineAlert tone="danger">Не удалось начать оплату. Попробуй ещё раз.</InlineAlert>
        <EmptyState icon="search" title="По этому запросу курсы не найдены" />
        <div className={styles.row}>
          <StatusPill appearance="label" tone="level-1" size="large">
            48 уроков
          </StatusPill>
          <StatusPill appearance="label" tone="level-2" size="large">
            12 бесплатно
          </StatusPill>
          <StatusPill appearance="label" tone="level-3" size="large">
            без регистрации
          </StatusPill>
          <StatusPill appearance="tag" tone="success">
            Есть бесплатные уроки
          </StatusPill>
          <StatusPill appearance="chip" tone="neutral">
            <Icon name="lock" /> Платный
          </StatusPill>
        </div>
        <p className={styles.note}>
          Плашки первого экрана — tone level-1…6 и size="large"; цвет не зависит от порядка пунктов.
        </p>
        <div className={styles.row}>
          <Checkbox label="Согласие на обработку персональных данных" />
          <Switch label="Сначала перевод" />
        </div>
      </Section>

      <Section id="kit-chips" title="Кабинет: фильтры">
        <FilterChips
          label="Показать слова"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Все', count: 128 },
            { value: 'due', label: 'Пора повторить', count: 12 },
            { value: 'new', label: 'Новые', count: 9 },
            { value: 'learned', label: 'Выучены', count: 107 },
          ]}
        />
        <p className={styles.note}>
          На телефоне (уже 640 px) — одна строка, лента листается пальцем, полосы прокрутки не
          видно.
        </p>
        <SegmentedControl
          legend="Вид доступа"
          appearance="chips"
          value={accessKind}
          onChange={setAccessKind}
          options={[
            { value: 'all', label: 'Все' },
            { value: 'paid', label: 'Купленные' },
            { value: 'free', label: 'Выданные бесплатно' },
          ]}
        />
        <p className={styles.note}>
          SegmentedControl appearance="chips" (радиокнопки) и FilterChips (aria-pressed) — одна
          пилюля: общий миксин chip-pill, различается только семантика.
        </p>
      </Section>

      <Section id="kit-tabs" title="Кабинет: вкладки-карточки">
        <Tabs
          label="Уровни"
          appearance="cards"
          items={[
            { id: 'a1', label: 'A1', detail: '3 из 12' },
            { id: 'a2', label: 'A2', detail: '0 из 10' },
            { id: 'b1', label: 'B1 Intermediate', detail: '0 из 14' },
          ]}
          value={moduleTab}
          onChange={setModuleTab}
          panelFocusable={false}
        >
          <p className={styles.note}>
            Tabs appearance="cards": покой, наведение — рамка цвета темы, выбранная — заливка и
            подчёркивание, кольцо фокуса — внутри заливки (стрелками по вкладкам).
          </p>
        </Tabs>
        <Tabs
          label="Уровни курса"
          appearance="folder"
          items={[
            { id: 'a1', label: 'A1', detail: '4 из 44', level: 1, note: 'вы здесь' },
            { id: 'a2', label: 'A2', detail: '0 из 44', level: 2 },
            { id: 'b1', label: 'B1', detail: '0 из 44', level: 3 },
          ]}
          value={moduleTab}
          onChange={setModuleTab}
          panelFocusable={false}
        >
          <p className={styles.note}>
            Tabs appearance="folder" (программа курса): закладки картотеки с полоской цвета уровня,
            выбранная светлее, приподнята, подчёркнута и сливается с листом; пометка «вы здесь» — у
            уровня, где ученик сейчас.
          </p>
        </Tabs>
        <Tabs
          label="Модули курса"
          appearance="folder"
          items={[
            { id: 'a1', label: 'IT-словарь и основы', detail: '0 из 12', level: 1 },
            { id: 'a2', label: 'Код, ревью и документация', detail: '0 из 12', level: 2 },
            { id: 'b1', label: 'Карьера и собеседования', detail: '0 из 12', level: 3 },
          ]}
          value={moduleTab}
          onChange={setModuleTab}
          panelFocusable={false}
        >
          <p className={styles.note}>
            Длинные названия модулей: закладка по ширине подписи, на телефоне полоса листается, а не
            сжимает подписи друг на друга.
          </p>
        </Tabs>
      </Section>

      <Section id="kit-crumbs" title="Кабинет: крошки">
        <Breadcrumbs
          items={[
            { label: 'Курсы', link: demoLink },
            { label: 'Английский A1–C2', link: demoLink },
            { label: 'Present Simple' },
          ]}
        />
        <div className={styles.narrow}>
          <Breadcrumbs
            label="Длинный путь"
            items={[
              { label: 'Справочник', link: demoLink },
              { label: 'Английский для IT-специалистов: от A2 до B2', link: demoLink },
              { label: 'Present Perfect Continuous и разница с Present Perfect' },
            ]}
          />
        </div>
        <Breadcrumbs
          label="Путь к уроку"
          current={false}
          items={[{ label: 'Английский A1–C2', link: demoLink }, { label: 'Юнит 2 · Семья' }]}
        />
      </Section>

      <Section id="kit-disclosure" title="Кабинет: раскрывашки">
        <div className={styles.grid}>
          <Disclosure summary="Проверить ответ">
            <p>Правильный ответ: does.</p>
          </Disclosure>
          <Disclosure summary="Разбор ответов (открыто)" open>
            <p>Тихая раскрывашка открыта: шеврон смотрит вверх.</p>
          </Disclosure>
          <Disclosure variant="card" summary="Юниты в доступе">
            <p>Карточка свёрнута.</p>
          </Disclosure>
          <Disclosure variant="card" summary="Юниты в доступе (открыто)" open>
            <p>Карточка открыта: содержимое с полями.</p>
          </Disclosure>
          <Disclosure variant="add" summary="+ своё слово">
            <p>Пунктирная карточка: место, где добавляют своё.</p>
          </Disclosure>
          <Disclosure variant="add" summary="+ своё слово (открыто)" open>
            <p>Форма «Слово или фраза», «Перевод», «Добавить».</p>
          </Disclosure>
          <Disclosure variant="action" summary="Изменить цель">
            <p>Ссылка-действие: линия цвета темы видна всегда.</p>
          </Disclosure>
          <Disclosure variant="action" summary="Изменить цель (открыто)" open>
            <p>Под ссылкой раскрывается форма цели.</p>
          </Disclosure>
          <Disclosure variant="divider" summary="Мои данные и удаление аккаунта">
            <p>Второстепенный раздел под чертой.</p>
          </Disclosure>
          <Disclosure variant="divider" summary="Мои данные и удаление аккаунта (открыто)" open>
            <p>Храним почту, имя, прогресс и словарь.</p>
          </Disclosure>
          <Disclosure variant="toc" summary="Все темы">
            <p>Оглавление свёрнуто.</p>
          </Disclosure>
          <Disclosure variant="toc" summary="На странице" open>
            <p>Оглавление раскрыто.</p>
          </Disclosure>
        </div>
        <div className={styles.inverse}>
          <Disclosure summary="Разбор ответов">
            <p>На тёмной карточке раскрывашка берёт её цвет.</p>
          </Disclosure>
        </div>
      </Section>

      <Section id="kit-notebook" title="Кабинет: тетрадь">
        <p className={styles.note}>
          Производные токены из темы: бумага с линейкой и полем, клетка, уровни 1–6 (текст на них не
          ниже 4,5:1), стикеры, скотч, штампы и рукописный шрифт.
        </p>
        <div className={styles.paper}>
          <p className={styles.hand}>Рукописная пометка — --font-hand</p>
          <p>Лист: --paper, линейка --paper-line, поле --paper-margin.</p>
        </div>
        <div className={styles.grid6}>
          {[1, 2, 3, 4, 5, 6].map((level) => (
            <div key={level} className={styles.level} data-level={level}>
              <strong>Уровень {level}</strong>
              <span>--level-{level}</span>
            </div>
          ))}
        </div>
        <div className={styles.grid6}>
          {[1, 2, 3, 4, 5, 6].map((level) => (
            <div key={level} className={styles.levelSoft} data-level={level}>
              --level-{level}-soft
            </div>
          ))}
        </div>
        <div className={styles.row}>
          {[1, 2, 3, 4].map((sticker) => (
            <div key={sticker} className={styles.sticker} data-sticker={sticker}>
              Стикер {sticker}
            </div>
          ))}
        </div>
        <div className={styles.row}>
          <div className={styles.grid}>
            <div className={styles.taped}>Лист со скотчем — --tape</div>
          </div>
          <span className={styles.stamp}>Пройдено</span>
          <span className={styles.stamp} data-tone="accent">
            B1
          </span>
        </div>
        <section className={styles.scroll} aria-label="Пример полосы прокрутки">
          <p>
            Полоса прокрутки в цветах темы — один глобальный стиль для всех прокручиваемых областей:
            тонкая, без дорожки, ползунок темнеет под курсором.{' '}
            <a href="#kit-notebook">Ссылка внутри</a> — до области можно дойти с клавиатуры.
          </p>
        </section>
      </Section>

      <Section id="kit-sheets" title="Кабинет: листы и стикеры">
        <p className={styles.note}>
          Лист: линейка, клетка или чистый; поле с красной линией, номера строк на поле, шапка с
          подчёркиванием, наклон. Скотч, стикеры пяти оттенков темы, штампы и рукописные пометки.
        </p>
        <div className={styles.sheets}>
          <PaperSheet
            tilt="left"
            title="Попробуйте · урок 1"
            titleAside={<LevelTag level={1}>A1</LevelTag>}
          >
            <Tape />
            <p lang="en" className={styles.sheetLine}>
              I{' '}
              <HandNote as="span" tone="ink">
                am
              </HandNote>{' '}
              a student.
            </p>
            <span className={styles.stampCorner}>
              <Stamp size="small">Верно</Stamp>
            </span>
          </PaperSheet>
          <PaperSheet numbered aria-label="Упражнение с номерами строк" as="section">
            <ol>
              <li lang="en">This is my brother, Max.</li>
              <li lang="en">I am twelve years old.</li>
              <li lang="en">They are twins.</li>
            </ol>
          </PaperSheet>
          <PaperSheet rule="grid" title="Клетка" tilt="right">
            <p>Лист в клетку: черновик, разбор.</p>
          </PaperSheet>
          <PaperSheet rule="plain" margin>
            <p>Чистый лист с полем.</p>
          </PaperSheet>
        </div>
        <div className={styles.tapes}>
          {TAPES.map((position) => (
            <PaperSheet key={position} rule="plain">
              <Tape position={position} />
              <p>Скотч: {position}</p>
            </PaperSheet>
          ))}
        </div>
        <div className={styles.stickers}>
          {TONES.map((tone) => (
            <Sticker key={tone} tone={tone} tilt={tone % 2 ? 'left' : 'right'}>
              Стикер {tone}
            </Sticker>
          ))}
          <Sticker tone={3} torn tilt="right">
            Small steps, big opportunities ♡
          </Sticker>
          <Sticker tone={1} font="body" tilt="none">
            <Tape position="top-left" />
            <strong>Не знаете свой уровень?</strong>
            <HandNote size="small" tone="text">
              15–25 вопросов — и ясно, с какого урока начать
            </HandNote>
          </Sticker>
        </div>
        <div className={styles.row}>
          <Stamp>Пройдено</Stamp>
          <Stamp tone="accent" tilt="right">
            Новое
          </Stamp>
          <Stamp tone="ink" size="small" label="Курс пройден на 100 процентов">
            100%
          </Stamp>
          <Stamp size="small" tilt="none" label="4 из 5 верно">
            4/5
          </Stamp>
          <Stamp size="large">A2</Stamp>
        </div>
        <div className={styles.notes}>
          <HandNote>выберите тетрадь</HandNote>
          <HandNote size="large" tilt="left">
            Учитесь в своём темпе ✎
          </HandNote>
          <HandNote arrow="right" size="small">
            ваш путь · листайте
          </HandNote>
          <HandNote arrow="down" tone="muted">
            вы здесь
          </HandNote>
          <HandNote arrow="up-right" tilt="right">
            ответ сразу
          </HandNote>
          <HandNote arrow="wave" />
        </div>
      </Section>

      <Section id="kit-folders" title="Кабинет: папки и стопка">
        <p className={styles.note}>
          Папка с язычком: живая цифра, пометка и одна ссылка на всю карточку; под курсором и при
          фокусе приподнимается (без движения при prefers-reduced-motion). На телефоне — строка.
        </p>
        <div className={styles.folders}>
          <FolderCard
            label="Словарь"
            value="12"
            note="слов к повтору сегодня"
            action="Открыть словарь"
            href="#kit-folders"
            tone={2}
            tilt="left"
          />
          <FolderCard
            label="Прогресс"
            value="18 XP"
            note="цель дня — 30 XP"
            action="Мой прогресс"
            href="#kit-folders"
            tone={3}
            tilt="right"
          />
          <FolderCard
            label="Справочник"
            value="71"
            note="карточка по грамматике"
            action="В картотеку"
            href="#kit-folders"
            tone={1}
          />
          <FolderCard label="Пройдено уроков" value="49" tone={4} />
        </div>
        <div className={styles.stacks}>
          <CardStack>
            <Tape position="top-left" />
            <span className={styles.eyebrow}>На сегодня</span>
            <strong lang="en" className={styles.word}>
              to borrow
            </strong>
            <HandNote size="small">…и ещё 11 карточек</HandNote>
            <Button variant="primary">Повторить слова</Button>
          </CardStack>
          <CardStack depth={1}>
            <span className={styles.eyebrow}>Один лист под карточкой</span>
            <strong lang="en" className={styles.word}>
              to look forward to
            </strong>
          </CardStack>
        </div>
      </Section>

      <Section id="kit-levels" title="Кабинет: уровни и шаги">
        <p className={styles.note}>
          Цвет уровня — номер 1…6 из темы; код (A1) — данные курса. Пройдено, текущее и впереди
          видно не только цветом: обводка, пометка «вы здесь», галочка и текст для диктора.
        </p>
        <div className={styles.row}>
          {LEVELS.map((level) => (
            <LevelTag key={level} level={level}>
              Уровень {level}
            </LevelTag>
          ))}
        </div>
        <div className={styles.tabs}>
          {LEVELS.map((level) => (
            <LevelTag key={level} level={level} shape="tab">
              {ROAD[level - 1]?.code}
            </LevelTag>
          ))}
        </div>
        <LevelRoad label="Дорога по уровням курса" items={ROAD} current={1} />
        <LevelRoad
          label="Уровни с отдельными отметками прохождения"
          items={ROAD.map((item, index) => ({ ...item, completed: index === 1 }))}
          current={2}
        />
        <div className={styles.scale}>
          <LevelRoad label="Шкала уровней" variant="scale" items={ROAD} current={1} />
          <LevelRoad
            label="Шкала: уровень ещё не определён"
            variant="scale"
            items={ROAD}
            current={-1}
          />
          <LevelRoad label="Мини-шкала части теста" variant="compact" items={ROAD} current={1} />
          <Card tone="inverse">
            <strong>С чего начать</strong>
            <Button variant="inverse">Начать урок</Button>
          </Card>
          <Card padding="roomy">
            <strong>Слова урока</strong>
            <span>padding="roomy": 18 × 20, на телефоне 16</span>
          </Card>
        </div>
        <div className={styles.grid}>
          <div className={styles.stack}>
            <span className={styles.eyebrow}>Шаги урока: шаг 5 из 7</span>
            <SegmentedProgress
              label="Шаги урока"
              segments={LESSON_STEPS}
              current={4}
              completed={[true, true, false, true, false, false, false]}
            />
          </div>
          <div className={styles.stack}>
            <span className={styles.eyebrow}>Части теста</span>
            <SegmentedProgress label="Части теста" segments={TEST_PARTS} current={3} showLabels />
          </div>
          <div className={styles.stack}>
            <span className={styles.eyebrow}>Всё пройдено</span>
            <SegmentedProgress
              label="Части теста пройдены"
              segments={TEST_PARTS}
              current={TEST_PARTS.length}
              showLabels
            />
          </div>
          <div className={styles.stack}>
            <span className={styles.eyebrow}>Прогресс по уровням</span>
            <SegmentedProgress
              label="Прогресс по уровням"
              progress={[
                { label: 'A1', value: 100, level: 1 },
                { label: 'A2', value: 30, level: 2 },
                { label: 'B1', value: 0, level: 3 },
              ]}
              showLabels
            />
          </div>
        </div>
      </Section>

      <Section id="kit-menu" title="Кабинет: меню и логотип">
        <p className={styles.note}>
          Шапка телефона одной строкой: логотип и «Меню ☰». Меню — details без JS: полоски
          становятся крестиком, «Войти» — вторичная кнопка внутри, под ней главная кнопка сайта.
        </p>
        <div className={styles.phones}>
          <div className={styles.phone}>
            <BurgerMenu
              logo={menuLogo}
              label="Разделы кабинета: закрыто"
              items={MENU_ITEMS}
              actions={menuActions}
            />
          </div>
          <div className={styles.phone}>
            <BurgerMenu
              logo={menuLogo}
              label="Разделы кабинета: открыто"
              items={MENU_ITEMS}
              actions={menuActions}
              defaultOpen
            />
          </div>
        </div>
        <div className={styles.logos}>
          <LogoText text="Школа Пример" highlight="Пример" size="large" pencil />
          <LogoText text="Школа Пример" highlight="Пример" href="#kit-menu" />
          <LogoText text="Школа Пример" highlight="Пример" size="small" />
          <LogoText text="Averra" />
        </div>
        <div className={styles.inverse}>
          <LogoText text="Школа Пример" highlight="Пример" tone="inverse" />
        </div>
      </Section>
    </div>
  )
}
