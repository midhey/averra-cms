import { pageSlugParam } from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { api } from '../api'
import { messageOf } from '../errors'
import { pluralRu } from '../format/plural'
import { type LeadField, leadName, leadPreview, leadSource } from '../leads/lead-format'
import { type PageRow, PagesTable, RelativeTime } from '../pages/PagesTable'
import { PublishOutcome } from '../pages/PublishOutcome'
import { usePageTree } from '../pages/page-tree'
import { publishPages, publishQuestion } from '../pages/publish-all'
import { pagesSummary, pagesWithChanges } from '../pages-format'
import { canEditSeo, canManagePages, canPublish, canSeeLeads } from '../permissions'
import { buildSummary, failedBuildOutcome } from '../publish/build-format'
import { useBuild } from '../publish/use-build'
import {
  meQuery,
  pagesQuery,
  queryKeys,
  recentLeadsQuery,
  recordTypesQuery,
  siteQuery,
  statusQuery,
} from '../queries'
import { SetupChecklist } from '../setup/SetupChecklist'
import { Button, buttonClassName } from '../ui/Button'
import { cardClassName } from '../ui/Card'
import { useConfirm } from '../ui/Confirm'
import { EmptyState } from '../ui/EmptyState'
import { TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { mutedClassName, Screen, Section } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { usePageTitle } from '../ui/use-page-title'
import { useCurrentSite, useSiteId } from '../use-site'
import { OtherSitesNote } from './OtherSitesNote'
import styles from './OverviewScreen.module.scss'

/**
 * Обзор сайта: сверху то, что ждёт действия (правки к публикации, упавшая сборка, скрытый сайт),
 * потом карточки, «Что заполнить» до запуска, страницы и последние заявки
 */
export function OverviewScreen() {
  // Сайт у установки один: id нужен только запросам в API
  return <Overview siteId={useSiteId()} />
}

function Overview({ siteId }: { siteId: string }) {
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: pages } = useSuspenseQuery(pagesQuery(siteId))
  const { data: recordTypes } = useQuery(recordTypesQuery(siteId))
  const { otherSites } = useCurrentSite()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const tree = usePageTree()
  usePageTitle('Обзор', site.name)

  const changed = pagesWithChanges(pages)
  const lastPublished = pages
    .map((page) => page.publishedAt)
    .filter((at): at is string => at !== null)
    .sort()
    .at(-1)

  const confirm = useConfirm()
  // Каждая страница публикуется той версией черновика, что была в списке, когда человек нажал
  // кнопку: черновик, который за это время сохранили в другом месте, на сайт без просмотра не
  // уйдёт — такая страница попадёт в итог «не опубликованы» с причиной
  const publishAll = useMutation({
    mutationFn: (targets: readonly PageRow[]) =>
      publishPages(targets, (slug) =>
        api.sites[':siteId'].pages[':slug'].publish.$post({
          param: { siteId, slug: pageSlugParam(slug) },
          json: { updatedAt: targets.find((page) => page.slug === slug)?.updatedAt },
        }),
      ),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.pages(siteId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) }),
      ]),
  })

  // Несколько страниц уходят на публичный сайт одним нажатием: сначала спрашиваем, какие
  async function confirmPublish() {
    const yes = await confirm({
      title: 'Опубликовать правки?',
      description: publishQuestion(changed),
      confirmLabel: 'Опубликовать',
      tone: 'primary',
    })
    if (yes) publishAll.mutate(changed)
  }

  const managePages = canManagePages(site.access)
  const query = search.trim()
  // SMTP — настройка всей установки: ссылку на «Почту» видит только её владелец, а не роль на сайте
  const { data: me } = useQuery(meQuery())
  const installationOwner = me?.role === 'owner'

  return (
    <Screen layout="wide">
      <PageHeader
        title={site.name}
        meta={
          <>
            {lastPublished ? (
              <StatusPill tone="success" appearance="dot">
                Опубликован <RelativeTime iso={lastPublished} />
              </StatusPill>
            ) : (
              <StatusPill tone="neutral" appearance="dot">
                Ещё не опубликован
              </StatusPill>
            )}
            {changed.length > 0 && (
              <StatusPill tone="warning" appearance="dot">
                Неопубликованные правки на {changed.length}{' '}
                {pluralRu(changed.length, ['странице', 'страницах', 'страницах'])}
              </StatusPill>
            )}
            <BuildMeta siteId={siteId} />
          </>
        }
        actions={
          <>
            {managePages && (
              <Link to="/pages" hash="new-page" className={buttonClassName()}>
                <Icon name="plus" />
                Новая страница
              </Link>
            )}
            {canPublish(site.access) && changed.length > 0 && (
              <Button variant="primary" loading={publishAll.isPending} onClick={confirmPublish}>
                Опубликовать правки
              </Button>
            )}
          </>
        }
      />

      <PublishOutcome result={publishAll.data} error={publishAll.error} />

      <BuildFailure siteId={siteId} />

      {site.hiddenFromSearch && canEditSeo(site.access) && <HiddenFromSearchNote />}

      <OtherSitesNote otherSites={otherSites} />

      <section aria-label="Коротко" className={styles.stats}>
        {canSeeLeads(site.access) && site.newLeads !== null && (
          <Link
            to="/leads"
            search={{ status: 'new' }}
            className={cardClassName({ interactive: true })}
          >
            <span className={styles.statLabel}>Новые заявки</span>
            <span className={styles.statFigure}>{site.newLeads}</span>
            <span className={styles.statLink}>
              Разобрать <Icon name="arrow-right" size={16} />
            </span>
          </Link>
        )}
        <div className={cardClassName()}>
          <span className={styles.statLabel}>Страницы</span>
          <span className={styles.statFigure}>{pages.length}</span>
          <span className={styles.statNote}>{pagesSummary(pages)}</span>
        </div>
        {site.studentCount !== undefined && (
          <Link to="/students" className={cardClassName({ interactive: true })}>
            <span className={styles.statLabel}>Ученики</span>
            <span className={styles.statFigure}>{site.studentCount}</span>
            <span className={styles.statLink}>
              Открыть список <Icon name="arrow-right" size={16} />
            </span>
          </Link>
        )}
        <BuildCard siteId={siteId} />
        <BackupCard />
      </section>

      {canEditSeo(site.access) && site.setup && (
        <SetupChecklist items={site.setup} installationOwner={installationOwner} />
      )}

      <Section
        title="Страницы"
        wideActions
        actions={
          <TextInput
            label="Найти страницу"
            hideLabel
            icon="search"
            type="search"
            placeholder="Найти страницу"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={styles.search}
          />
        }
      >
        <PagesTable
          pages={pages}
          search={search}
          tree={tree}
          recordTypes={recordTypes}
          empty={
            query ? (
              <EmptyState
                title="Ничего не нашлось"
                icon="search"
                headingLevel={3}
                action={
                  <Button type="button" onClick={() => setSearch('')}>
                    Сбросить поиск
                  </Button>
                }
              >
                Нет страниц, в заголовке или адресе которых есть «{query}».
              </EmptyState>
            ) : (
              <EmptyState
                title="Страниц пока нет"
                headingLevel={3}
                action={
                  managePages ? (
                    <Link to="/pages" hash="new-page" className={buttonClassName()}>
                      <Icon name="plus" />
                      Создать страницу
                    </Link>
                  ) : undefined
                }
              >
                Создайте первую страницу сайта.
              </EmptyState>
            )
          }
        />
      </Section>

      {canSeeLeads(site.access) && site.newLeads !== null && <RecentLeads siteId={siteId} />}
    </Screen>
  )
}

/** Состояние сборки в строке сведений: только если сайт собирается на этом сервере */
function BuildMeta({ siteId }: { siteId: string }) {
  const { data } = useBuild(siteId)
  if (!data?.enabled || !data.latest) return null
  const summary = buildSummary(data.latest)
  return (
    <StatusPill tone={summary.tone} appearance="dot">
      Сборка: {summary.label.toLowerCase()}
    </StatusPill>
  )
}

/** Упавшая сборка — заметно и с причиной в «Настройках сайта» */
function BuildFailure({ siteId }: { siteId: string }) {
  const { data } = useBuild(siteId)
  if (!data?.enabled || data.latest?.status !== 'failed') return null
  return (
    <InlineAlert
      tone="danger"
      title="Последняя сборка упала"
      action={
        <Link to="/settings" hash="build" className={buttonClassName({ size: 'small' })}>
          Подробнее
        </Link>
      }
    >
      {failedBuildOutcome(Boolean(data.live?.finishedAt))}
    </InlineAlert>
  )
}

function BuildCard({ siteId }: { siteId: string }) {
  const build = useBuild(siteId)
  // Сборка — второстепенное: её сбой виден в своей карточке с «Повторить», экран остаётся
  if (build.isError && !build.data) {
    return (
      <div className={cardClassName()}>
        <span className={styles.statLabel}>Последняя сборка</span>
        <span className={styles.statValue}>Не загрузилась</span>
        <span className={styles.statNote}>{messageOf(build.error)}</span>
        <div>
          <Button size="small" loading={build.isFetching} onClick={() => void build.refetch()}>
            Повторить
          </Button>
        </div>
      </div>
    )
  }
  const { data } = build
  if (!data?.enabled || !data.latest) return null
  const summary = buildSummary(data.latest)
  return (
    <div className={cardClassName()}>
      <span className={styles.statLabel}>Последняя сборка</span>
      <span className={styles.statValue}>{summary.label}</span>
      <span className={styles.statNote}>
        <RelativeTime iso={summary.at} />
      </span>
    </div>
  )
}

/** Бэкап — только владельцу (состояние установки) и только там, где бэкапы ведутся */
function BackupCard() {
  const { data: me } = useQuery(meQuery())
  const status = useQuery({
    ...statusQuery(),
    enabled: me?.role === 'owner',
    retryOnMount: false,
  })
  const last = status.data?.backup.enabled ? status.data.backup.last : null
  if (!last) return null
  return (
    <div className={cardClassName()}>
      <span className={styles.statLabel}>Бэкап</span>
      <span className={styles.statValue}>{last.ok ? 'Сделан' : 'Не удался'}</span>
      <span className={styles.statNote}>
        <RelativeTime iso={last.finishedAt} />
        {last.ok && last.verified && ', проверен восстановлением'}
      </span>
    </div>
  )
}

function RecentLeads({ siteId }: { siteId: string }) {
  const leads = useQuery({ ...recentLeadsQuery(siteId), retryOnMount: false })
  const { data: pages } = useSuspenseQuery(pagesQuery(siteId))
  const pageTitles = new Map(pages.map((page) => [page.slug, page.title]))
  const recent = leads.data?.items ?? []
  return (
    <Section
      title="Последние заявки"
      actions={
        <Link to="/leads" className={styles.sectionLink}>
          Все заявки
        </Link>
      }
    >
      {leads.isError ? (
        <p className={mutedClassName}>
          Не удалось загрузить заявки: {messageOf(leads.error)}.{' '}
          <Button size="small" onClick={() => leads.refetch()}>
            Повторить
          </Button>
        </p>
      ) : recent.length === 0 ? (
        <div className={cardClassName()}>
          <EmptyState title="Заявок пока нет" icon="leads" headingLevel={3}>
            Они придут с форм на сайте — здесь и письмом.
          </EmptyState>
        </div>
      ) : (
        <ul className={styles.leads}>
          {recent.map((lead) => {
            const fields = lead.data as LeadField[]
            return (
              <li key={lead.id}>
                <Link
                  to="/leads/$leadId"
                  params={{ leadId: lead.id }}
                  className={cardClassName({ padding: 'compact', interactive: true })}
                >
                  <span className={styles.leadMeta}>
                    <span>{leadSource(lead, pageTitles.get(lead.pageSlug))}</span>
                    <RelativeTime iso={lead.createdAt} />
                  </span>
                  <span className={styles.leadName}>
                    {lead.status === 'new' && <span className="visually-hidden">Новая: </span>}
                    {leadName(fields)}
                  </span>
                  <span className={styles.leadPreview}>{leadPreview(fields)}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

/**
 * Сайт скрыт от поисковиков. Новый сайт создаётся скрытым, пока его делают, — до запуска это
 * нормально, а после запуска забытый флажок не даст найти сайт. Поэтому напоминаем владельцу
 * (он один может его снять) на первом экране
 */
function HiddenFromSearchNote() {
  return (
    <InlineAlert
      tone="warning"
      title="Сайт скрыт от поисковиков"
      action={
        <Link to="/seo" hash="indexing" className={buttonClassName({ size: 'small' })}>
          Открыть в SEO
        </Link>
      }
    >
      Так и задумано, пока сайт делают. Перед запуском снимите флажок «Скрыть сайт от поисковиков» в
      разделе SEO — иначе сайт не появится в поиске.
    </InlineAlert>
  )
}
