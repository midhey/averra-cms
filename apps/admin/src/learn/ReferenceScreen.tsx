import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { formatDateTime } from '../pages-format'
import { canPublishLessons } from '../permissions'
import { siteQuery } from '../queries'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { buttonClassName } from '../ui/Button'
import { DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { Select, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { SkeletonLines } from '../ui/Skeleton'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import { LearnStatus, LearnWriteError } from './authoring-ui'
import {
  courseQuery,
  type ReferenceArticleRow,
  referenceArticleQuery,
  referenceQuery,
} from './learn-api'
import { PublicArticleLink, ReferenceEditor } from './ReferenceEditor'
import styles from './ReferenceScreen.module.scss'

const screenPath = '/courses/$slug/reference'

export function ReferenceScreen({
  slug,
  selection,
}: {
  slug: string
  selection: string | null | undefined
}) {
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: course } = useSuspenseQuery(courseQuery(siteId, slug))
  const { data: articles } = useSuspenseQuery(referenceQuery(siteId, slug))
  const article = useQuery({
    ...referenceArticleQuery(siteId, slug, selection ?? ''),
    enabled: typeof selection === 'string',
  })
  const navigate = useNavigate()
  usePageTitle('Справочник')
  const path = (
    <Breadcrumbs
      label="Путь"
      // Открыта статья — «Справочник» ведёт к списку; сама статья названа в заголовке экрана
      current={selection === undefined}
      items={[
        { label: 'Курсы', link: (props) => <Link to="/courses" {...props} /> },
        {
          label: course.draft.title,
          link: (props) => <Link to="/courses/$slug" params={{ slug }} {...props} />,
        },
        {
          label: 'Справочник',
          link: (props) => <Link to={screenPath} params={{ slug }} {...props} />,
        },
      ]}
    />
  )

  if (selection === undefined) {
    return (
      <Screen layout="wide">
        {path}
        <PageHeader
          title="Справочник"
          actions={
            <Link
              to={screenPath}
              params={{ slug }}
              search={{ create: true }}
              className={buttonClassName({ variant: 'primary' })}
            >
              <Icon name="plus" /> Новая статья
            </Link>
          }
        />
        <ReferenceTable slug={slug} articles={articles} />
      </Screen>
    )
  }

  return (
    <Screen layout="wide">
      <LearnWriteError error={article.error} />
      {selection !== null && !article.data ? (
        <>
          {path}
          {article.isPending && <SkeletonLines label="Загружаем статью" />}
        </>
      ) : (
        <ReferenceEditor
          key={selection ?? ''}
          siteId={siteId}
          slug={slug}
          articleKey={selection}
          draft={selection === null ? undefined : article.data?.draft}
          version={selection === null ? undefined : article.data?.version}
          articles={articles}
          canPublish={canPublishLessons(site.access)}
          path={path}
          onCreated={(key) =>
            void navigate({
              to: screenPath,
              params: { slug },
              search: { article: key },
              replace: true,
              ignoreBlocker: true,
            })
          }
        />
      )}
    </Screen>
  )
}

const statuses = [
  ['draft', 'Черновик'],
  ['published', 'Опубликовано'],
  ['changed', 'Есть черновик'],
] as const

function ReferenceTable({ slug, articles }: { slug: string; articles: ReferenceArticleRow[] }) {
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState('')
  const [status, setStatus] = useState('')
  const query = search.trim().toLocaleLowerCase('ru')
  const levels = [...new Set(articles.map(({ level }) => level))]
  const visible = articles.filter((row) => {
    const state = !row.published ? 'draft' : row.changed ? 'changed' : 'published'
    return (
      (!query || row.title.toLocaleLowerCase('ru').includes(query) || row.key.includes(query)) &&
      (!level || row.level === level) &&
      (!status || state === status)
    )
  })
  return (
    <div className={styles.listScreen}>
      <div className={styles.filters}>
        <TextInput
          label="Поиск статей"
          hideLabel
          type="search"
          icon="search"
          placeholder="Название или ключ"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          label="Уровень"
          hideLabel
          value={level}
          onChange={(event) => setLevel(event.target.value)}
        >
          <option value="">Все уровни</option>
          {levels.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>
        <Select
          label="Статус"
          hideLabel
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">Все статусы</option>
          {statuses.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        caption="Статьи справочника"
        rows={visible}
        rowKey={({ key }) => key}
        compact
        empty={
          articles.length ? (
            <EmptyState icon="search" title="Статьи не найдены">
              Измените запрос или фильтры.
            </EmptyState>
          ) : (
            <EmptyState icon="pages" title="Статей пока нет">
              Добавьте первую статью курса.
            </EmptyState>
          )
        }
        columns={[
          {
            key: 'title',
            header: 'Название',
            wrap: 'anywhere',
            cell: ({ key, title }) => (
              <Link to={screenPath} params={{ slug }} search={{ article: key }}>
                {title}
              </Link>
            ),
          },
          {
            key: 'key',
            header: 'Ключ',
            width: '22%',
            mono: true,
            wrap: 'anywhere',
            cell: ({ key }) => key,
          },
          {
            key: 'level',
            header: 'Уровень',
            width: '10%',
            wrap: 'anywhere',
            cell: ({ level }) => level,
          },
          {
            key: 'status',
            header: 'Статус',
            cell: (row) => <LearnStatus published={row.published} changed={row.changed} />,
          },
          {
            key: 'updatedAt',
            header: 'Обновлено',
            muted: true,
            wrap: 'nowrap',
            cell: ({ updatedAt }) =>
              updatedAt ? <time dateTime={updatedAt}>{formatDateTime(updatedAt)}</time> : '—',
          },
          {
            key: 'public',
            header: 'Открыть статью',
            label: '',
            cell: (row) => <PublicArticleLink row={row} />,
          },
        ]}
      />
    </div>
  )
}
