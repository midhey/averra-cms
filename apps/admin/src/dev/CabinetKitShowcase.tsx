import { Theme, themePresets } from '@averra/schema'
import { type ReactNode, useState } from 'react'
import { learnThemeCss } from '../theme/learn-theme'
import { Breadcrumbs, type CrumbLinkProps } from '../ui/Breadcrumbs'
import { Button, IconButton } from '../ui/Button'
import { Disclosure } from '../ui/Disclosure'
import { FilterChips } from '../ui/FilterChips'
import { SegmentedControl } from '../ui/SegmentedControl'
import { TextLink } from '../ui/TextLink'
import styles from './CabinetKitShowcase.module.scss'

/** Разделы кабинета в меню витрины: id, подпись, значок — как у остальных разделов */
export const cabinetKitSections = [
  { id: 'kit-buttons', label: 'Кабинет: кнопки', icon: 'overview' },
  { id: 'kit-links', label: 'Кабинет: ссылки', icon: 'pages' },
  { id: 'kit-chips', label: 'Кабинет: фильтры', icon: 'check' },
  { id: 'kit-crumbs', label: 'Кабинет: крошки', icon: 'chevron-right' },
  { id: 'kit-disclosure', label: 'Кабинет: раскрывашки', icon: 'menu' },
  { id: 'kit-notebook', label: 'Кабинет: тетрадь', icon: 'palette' },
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
] as const

const VARIANTS = [
  ['primary', 'Главная'],
  ['secondary', 'Вторичная'],
  ['quiet', 'Тихая'],
  ['danger', 'Опасная'],
] as const

const demoLink = (props: CrumbLinkProps) => <a href="#kit-crumbs" {...props} />

type SectionProps = { id: string; title: string; children: ReactNode }

/**
 * Мастер-компоненты в теме кабинета: каждое состояние на виду, в трёх темах сайта (светлая
 * «тетрадь», тёмная, строгая без скруглений). Обёртка — как корень кабинета: data-learn-theme
 * и переменные темы сайта на ней же
 */
export function CabinetKitShowcase({ Section }: { Section: (props: SectionProps) => ReactNode }) {
  const [themeId, setThemeId] = useState<ThemeId>('notebook')
  const [filter, setFilter] = useState<'all' | 'due' | 'new' | 'learned'>('all')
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
          <Button variant="primary" size="large">
            Узнать свой уровень →
          </Button>
          <Button variant="secondary" size="large">
            Сразу к урокам
          </Button>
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
        </div>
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
                    <Button
                      variant={variant}
                      disabled={state === 'disabled'}
                      data-demo-state={state === 'hover' || state === 'focus' ? state : undefined}
                    >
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
            <Button variant="inverse">Обычная</Button>
            <Button variant="inverse" data-demo-state="hover">
              Наведение
            </Button>
            <Button variant="inverse" disabled>
              Выключена
            </Button>
          </div>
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
        </div>
        <div className={styles.inverse}>
          <p>
            На тёмной карточке ссылка берёт цвет карточки: <a href="#kit-links">подробнее</a>.
          </p>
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
          <Disclosure variant="card" summary="Мои данные и удаление аккаунта">
            <p>Храним почту, имя, прогресс и словарь.</p>
          </Disclosure>
          <Disclosure variant="card" summary="Юниты в доступе" open>
            <p>Карточка открыта: содержимое с полями.</p>
          </Disclosure>
          <Disclosure variant="toc" summary="Все темы">
            <p>Оглавление свёрнуто.</p>
          </Disclosure>
          <Disclosure variant="toc" summary="На странице" open>
            <p>Оглавление раскрыто.</p>
          </Disclosure>
        </div>
        <div className={styles.inverse}>
          <Disclosure summary="Изменить цель">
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
          {[1, 2, 3, 4, 5].map((sticker) => (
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
    </div>
  )
}
