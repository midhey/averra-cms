import { useSuspenseQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import { useEffect } from 'react'
import { ExportSection } from '../export/ExportSection'
import { InvitationsSection } from '../invitations/InvitationsSection'
import { LeadSettingsSection } from '../leads/LeadSettingsSection'
import { canExportData, canInvite, canPublish, canSeeLeads, canSharePreview } from '../permissions'
import { PreviewLinks } from '../preview/PreviewLinks'
import { BuildSection } from '../publish/BuildSection'
import { siteQuery } from '../queries'
import { UnsavedChangesGuard } from '../seo/unsaved'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'

/**
 * Настройки сайта: заявки, участники и ссылка на черновики (владелец и администратор сайта), сайт
 * на сервере и выгрузка.
 * Что роль не может, не показываем — решает всё равно API
 */
export function SiteSettingsScreen() {
  return <SiteSettings siteId={useSiteId()} />
}

function SiteSettings({ siteId }: { siteId: string }) {
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { hash } = useLocation()
  usePageTitle('Настройки', site.name)

  // Пришли по ссылке «Настроить» или «Подробнее» (#leads, #build) — к своему разделу: роутер
  // прокручивает к якорю до того, как разделы отрисовались, поэтому повторяем после показа
  useEffect(() => {
    if (hash) document.getElementById(hash)?.scrollIntoView()
  }, [hash])

  return (
    <Screen layout="column">
      <PageHeader eyebrow={site.name} title="Настройки сайта" />
      <UnsavedChangesGuard>
        {canSeeLeads(site.access) && <LeadSettingsSection id="leads" siteId={siteId} />}
      </UnsavedChangesGuard>
      {canInvite(site.access) && (
        <InvitationsSection id="members" siteId={siteId} access={site.access} />
      )}
      {canSharePreview(site.access) && <PreviewLinks id="preview" siteId={siteId} />}
      <BuildSection id="build" siteId={siteId} canBuild={canPublish(site.access)} />
      <ExportSection id="export" siteId={siteId} canExportData={canExportData(site.access)} />
    </Screen>
  )
}
