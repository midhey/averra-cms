import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { type ReactNode, useEffect } from 'react'
import { siteQuery, siteSettingsQuery } from '../queries'
import { NotFoundSection } from '../seo/NotFoundSection'
import { RedirectsSection } from '../seo/RedirectsSection'
import {
  ReferenceSeoSection,
  RobotsSection,
  SearchAppearanceSection,
} from '../seo/SearchMarkupSections'
import { SeoNav } from '../seo/SeoNav'
import {
  AnalyticsSection,
  GeneralSection,
  IconSection,
  IndexingSection,
  OrganizationSection,
  VerificationSection,
} from '../seo/SeoSections'
import { UnsavedChangesGuard } from '../seo/unsaved'
import type { SettingsView } from '../seo/use-settings-form'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'

/**
 * Раздел «SEO и аналитика» — всё, что влияет на поиск, соцсети и аналитику сайта целиком. Он
 * разбит на подэкраны (вкладки SeoNav): поиск и соцсети, аналитика, организация, редиректы и
 * Cookie (/seo/cookies, свой экран). Кнопка «Сохранить» одна на подэкран: она сохраняет все
 * изменённые карточки по очереди, каждая — своим запросом, и сохранение пересобирает сайт.
 * Несохранённое в карточке помечено, а уход с подэкрана с ним — с вопросом. Ошибка проверки полей
 * не даёт сохранить ничего; ошибка сервера в одной карточке оставляет сохранёнными те, что до неё
 */
export function SeoScreen() {
  return (
    <SeoFrame title="Поиск и соцсети">
      {(props) => (
        <>
          <UnsavedChangesGuard saveAll>
            <GeneralSection {...props} />
            <IndexingSection {...props} />
            <IconSection {...props} />
            <VerificationSection {...props} />
          </UnsavedChangesGuard>
          <NotFoundSection siteId={props.siteId} />
        </>
      )}
    </SeoFrame>
  )
}

export function SeoAnalyticsScreen() {
  return (
    <SeoFrame title="Аналитика">
      {(props) => (
        <UnsavedChangesGuard saveAll>
          <AnalyticsSection {...props} />
        </UnsavedChangesGuard>
      )}
    </SeoFrame>
  )
}

export function SeoSearchMarkupScreen() {
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  return (
    <SeoFrame title="Разметка для поиска">
      {(props) => (
        <UnsavedChangesGuard saveAll>
          <SearchAppearanceSection {...props} />
          <RobotsSection {...props} />
          {site.learnAppUrl && <ReferenceSeoSection {...props} />}
          <p>
            Часы работы, ценовой диапазон и область обслуживания — во вкладке{' '}
            <Link to="/seo/organization">«Организация»</Link>.
          </p>
        </UnsavedChangesGuard>
      )}
    </SeoFrame>
  )
}

export function SeoOrganizationScreen() {
  return (
    <SeoFrame title="Организация">
      {(props) => (
        <UnsavedChangesGuard saveAll>
          <OrganizationSection {...props} />
        </UnsavedChangesGuard>
      )}
    </SeoFrame>
  )
}

export function SeoRedirectsScreen() {
  return (
    <SeoFrame title="Редиректы">
      {(props) => (
        <UnsavedChangesGuard saveAll>
          <RedirectsSection {...props} />
        </UnsavedChangesGuard>
      )}
    </SeoFrame>
  )
}

type FrameProps = {
  /** Подраздел — во вкладке браузера, заголовок экрана общий: «SEO и аналитика» */
  title: string
  children: (props: { siteId: string; view: SettingsView }) => ReactNode
}

function SeoFrame({ title, children }: FrameProps) {
  const siteId = useSiteId()
  const { data: view } = useSuspenseQuery(siteSettingsQuery(siteId))
  const { hash } = useLocation()
  usePageTitle(`SEO: ${title.toLowerCase()}`, view.settings.name)

  // Пришли по ссылке с обзора (#indexing) — к своей карточке, когда карточки уже на экране
  useEffect(() => {
    if (hash) document.getElementById(hash)?.scrollIntoView()
  }, [hash])

  return (
    <Screen layout="column">
      <PageHeader
        eyebrow={view.settings.name}
        title="SEO и аналитика"
        meta={
          view.settings.hideFromSearch ? (
            <StatusPill tone="warning" appearance="dot">
              Сайт скрыт от поисковиков
            </StatusPill>
          ) : (
            <StatusPill tone="success" appearance="dot">
              Сайт открыт поисковикам
            </StatusPill>
          )
        }
      />
      <SeoNav />
      {children({ siteId, view })}
    </Screen>
  )
}
