import {
  breadcrumbHomeLabel,
  defaultLearnReferenceSeo,
  ROBOTS_RULES_MAX,
  RobotsRules,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  siteRobotsTxt,
} from '@averra/schema'
import { useState } from 'react'
import { TextInput } from '../ui/Field'
import { LongTextField } from '../ui/LongTextField'
import { Switch } from '../ui/Switch'
import styles from './SearchMarkupSections.module.scss'
import { SearchSnippet } from './SearchSnippet'
import { SettingsCard } from './SettingsCard'
import { SAMPLE_PAGE_TITLE, snippetAddress, textLines, titleExample } from './seo-format'
import { type SettingsView, useSettingsForm } from './use-settings-form'

type SectionProps = { siteId: string; view: SettingsView }

export function SearchAppearanceSection({ siteId, view }: SectionProps) {
  const { settings, installationUrl } = view
  const [values, setValues] = useState(settings.searchMarkup)
  const [alternateNames, setAlternateNames] = useState(
    settings.searchMarkup.alternateNames.join('\n'),
  )
  const form = useSettingsForm({
    siteId,
    patch: { searchMarkup: { ...values, alternateNames: textLines(alternateNames) } },
    done: 'Разметка сохранена. Сайт пересобирается',
    onSaved: ({ searchMarkup }) => {
      setValues(searchMarkup)
      setAlternateNames(searchMarkup.alternateNames.join('\n'))
    },
  })
  const update = <K extends 'siteName' | 'breadcrumbs' | 'homeLabel'>(
    key: K,
    value: (typeof values)[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }))
    form.clear(`searchMarkup.${key}`)
  }
  const path = values.breadcrumbs
    ? `${values.homeLabel.trim() || breadcrumbHomeLabel} › ${SAMPLE_PAGE_TITLE}`
    : `${snippetAddress(settings.url, installationUrl, '/')}/ceny/`
  return (
    <SettingsCard id="search-appearance" title="Название и путь в поиске" form={form}>
      <TextInput
        label="Название сайта для поиска"
        name="searchMarkup.siteName"
        value={values.siteName}
        placeholder={settings.name}
        maxChars={80}
        error={form.error('searchMarkup.siteName')}
        hint="Пустое поле подставляет название сайта из основных настроек."
        onChange={(event) => update('siteName', event.target.value)}
      />
      <LongTextField
        label="Альтернативные названия"
        name="searchMarkup.alternateNames"
        value={alternateNames}
        hint="До 10 вариантов по одному в строке. Например, краткое название или аббревиатура."
        error={form.error('searchMarkup.alternateNames')}
        onChange={(value) => {
          setAlternateNames(value)
          form.clear('searchMarkup.alternateNames')
        }}
      />
      <Switch
        label="Хлебные крошки в поиске"
        name="searchMarkup.breadcrumbs"
        checked={values.breadcrumbs}
        hint="Передаёт поисковику путь от главной до страницы."
        onChange={(event) => update('breadcrumbs', event.target.checked)}
      />
      <TextInput
        label="Подпись главной в пути"
        name="searchMarkup.homeLabel"
        value={values.homeLabel}
        placeholder={breadcrumbHomeLabel}
        maxChars={80}
        disabled={!values.breadcrumbs}
        error={form.error('searchMarkup.homeLabel')}
        onChange={(event) => update('homeLabel', event.target.value)}
      />
      <SearchSnippet
        engine="google"
        siteName={values.siteName.trim() || settings.name}
        address={path}
        title={titleExample(settings.titleTemplate)}
        description={settings.description}
      />
    </SettingsCard>
  )
}

export function RobotsSection({ siteId, view }: SectionProps) {
  const [value, setValue] = useState(view.settings.robotsRules.join('\n'))
  const rules = textLines(value)
  const parsed = RobotsRules.safeParse(rules)
  const { hideFromSearch } = view.settings
  const sitemap = view.url ? new URL('/sitemap.xml', view.url).href : undefined
  const form = useSettingsForm({
    siteId,
    patch: { robotsRules: rules },
    done: 'Правила обхода сохранены. Сайт пересобирается',
    onSaved: (settings) => setValue(settings.robotsRules.join('\n')),
  })
  return (
    <SettingsCard id="robots" title="Правила обхода сайта" form={form}>
      <LongTextField
        label="Дополнительные строки robots.txt"
        name="robotsRules"
        value={value}
        mono
        placeholder={'Disallow: /archive/\nAllow: /archive/public/'}
        hint={`До ${ROBOTS_RULES_MAX} строк Allow: /путь или Disallow: /путь. ${hideFromSearch ? 'Пока сайт скрыт от поисковиков, закрыт весь сайт.' : 'Раздел /api/ закрыт всегда.'}`}
        error={form.error('robotsRules')}
        onChange={(next) => {
          setValue(next)
          form.clear('robotsRules')
        }}
      />
      <figure className={styles.file}>
        <figcaption className={styles.caption}>Итоговый robots.txt</figcaption>
        {parsed.success || hideFromSearch ? (
          <pre className={styles.preview}>
            {siteRobotsTxt({ hideFromSearch, rules: parsed.data ?? [], sitemap })}
          </pre>
        ) : (
          <p className={styles.caption}>Исправьте правила, чтобы увидеть итоговый файл.</p>
        )}
      </figure>
    </SettingsCard>
  )
}

export function ReferenceSeoSection({ siteId, view }: SectionProps) {
  const [values, setValues] = useState(view.settings.learnReferenceSeo)
  const form = useSettingsForm({
    siteId,
    patch: { learnReferenceSeo: values },
    done: 'Настройки справочника сохранены',
    onSaved: (settings) => setValues(settings.learnReferenceSeo),
  })
  const update = (key: keyof typeof values, value: string) => {
    setValues((current) => ({ ...current, [key]: value }))
    form.clear(`learnReferenceSeo.${key}`)
  }
  return (
    <SettingsCard
      id="reference-search"
      title="Справочник обучения"
      description="Заголовок и описание для поиска на странице /grammar/ кабинета."
      form={form}
    >
      <TextInput
        label="Заголовок справочника"
        name="learnReferenceSeo.title"
        value={values.title}
        placeholder={`${defaultLearnReferenceSeo.title} · ${view.settings.name}`}
        maxChars={SEO_TITLE_MAX}
        error={form.error('learnReferenceSeo.title')}
        onChange={(event) => update('title', event.target.value)}
      />
      <LongTextField
        label="Описание справочника"
        name="learnReferenceSeo.description"
        value={values.description}
        placeholder={defaultLearnReferenceSeo.description}
        maxChars={SEO_DESCRIPTION_MAX}
        error={form.error('learnReferenceSeo.description')}
        onChange={(value) => update('description', value)}
      />
    </SettingsCard>
  )
}
