import { pageSlugParam } from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useRouterState } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { DraftActionBar } from '../editor/DraftActionBar'
import { keepEditedDuringSave } from '../editor/draft-state'
import {
  draftChangedNotice,
  freshLoadedNotice,
  isDraftChanged,
  useDraftActions,
} from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { type FieldProps, SchemaForm, type Widgets } from '../forms/SchemaForm'
import { ImageField } from '../media/ImageField'
import { canDefineRecordTypes, canMovePages, canPublish, type SiteAccess } from '../permissions'
import { queryKeys, recordQuery, recordTypeQuery, siteQuery } from '../queries'
import { RecordAddress } from '../records/RecordAddress'
import { RecordSeo } from '../records/RecordSeo'
import { RelationField } from '../records/RelationField'
import {
  draftIssues,
  droppedEdits,
  errorsAfterEdit,
  formWithin,
  keepRemoved,
  liveText,
  lostEdits,
  pickSchemaFields,
  type RecordErrors,
  type RecordForm,
  recordBody,
  recordErrors,
  recordFormOf,
  recordFormParts,
  recordFormSchema,
  recordStatus,
  sameRecordForm,
} from '../records/record-form'
import {
  pageGapsOf,
  type RecordTypeView,
  type RecordView,
  recordLiveUrl,
  recordName,
} from '../records/record-format'
import { UnsavedChangesGuard, useReportUnsaved } from '../seo/unsaved'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { Button } from '../ui/Button'
import { cardClassName } from '../ui/Card'
import { useConfirm } from '../ui/Confirm'
import { ExternalLink } from '../ui/ExternalLink'
import { TextInput } from '../ui/Field'
import { FormLock } from '../ui/FormLock'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { mutedClassName, Screen, Section } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { textLinkClassName } from '../ui/TextLink'
import { useFocusAboveBar } from '../ui/use-focus-above-bar'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './RecordScreen.module.scss'

const route = getRouteApi('/_app/records/$type/$id')

/** Запись: поля типа, публикация, адрес и данные для поиска */
export function RecordScreen() {
  const { type: typeKey, id } = route.useParams()
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: type } = useSuspenseQuery(recordTypeQuery(siteId, typeKey))
  const { data: record } = useSuspenseQuery(recordQuery(siteId, id))
  usePageTitle(recordName(record.title), site.name)
  return (
    <Screen layout="wide">
      <UnsavedChangesGuard>
        <RecordEditor
          key={id}
          siteId={siteId}
          siteUrl={site.seo.url}
          access={site.access}
          type={type}
          record={record}
        />
      </UnsavedChangesGuard>
    </Screen>
  )
}

const noErrors: RecordErrors = { values: {}, seo: {} }

type RecordEditorProps = {
  siteId: string
  siteUrl: string | null
  access: SiteAccess
  type: RecordTypeView
  record: RecordView
}

function RecordEditor({ siteId, siteUrl, access, type, record }: RecordEditorProps) {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const narrow = useMediaQuery(NARROW_SCREEN)
  // Запись, как её последний раз отдал API этому экрану. Не из кеша: фоновое обновление не должно
  // подменить версию под правками
  const [server, setServer] = useState(record)
  const [stored, setSaved] = useState(() => recordFormOf(record))
  const [typed, setForm] = useState(stored)
  // Поля типа могли убрать, пока запись открыта: форма и сохранение — только с нынешними
  const form = useMemo(() => formWithin(type.fields, typed), [type.fields, typed])
  const saved = useMemo(() => formWithin(type.fields, stored), [type.fields, stored])
  const [opened] = useState(type.fields)
  const [dropped, setDropped] = useState<RecordForm['values']>({})
  const lost = lostEdits(
    opened,
    type.fields,
    { ...typed, values: { ...dropped, ...typed.values } },
    stored,
  )
  const [slug, setSlug] = useState(record.slug)
  const [found, setFound] = useState<RecordErrors>(noErrors)
  const [moving, setMoving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const version = useRef(record.updatedAt)
  const sent = useRef(form)
  const heading = useRef<HTMLHeadingElement>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const created = useRouterState({ select: (state) => state.location.state.created === true })
  useFocusAboveBar(bar, narrow)
  useEffect(() => {
    if (created) heading.current?.focus()
  }, [created])

  const unsaved = !sameRecordForm(form, saved)
  const slugChanged = slug !== server.slug
  useReportUnsaved(unsaved || slugChanged)

  const { photo, head, rest } = useMemo(() => recordFormParts(type.fields), [type.fields])
  const schema = useMemo(() => recordFormSchema(type.fields), [type.fields])
  const errors = useMemo(() => {
    // Пределы видны сразу, пустые обязательные — после отказа публикации
    const local = recordErrors(draftIssues(type.fields, form))
    return { ...found.values, ...local.values } as Record<string, string>
  }, [type.fields, form, found])

  const recordApi = api.sites[':siteId'].records[':id']
  const param = { siteId, id: server.id }

  const change = (next: Partial<RecordForm>) => {
    setForm((current) => keepRemoved(type.fields, current, { ...current, ...next }))
    setFound((errors) => errorsAfterEdit(errors, form, { ...form, ...next }))
    draft.clear()
  }

  /** Ответ API. keepEdits — набранное за время запроса остаётся */
  function accept(next: RecordView, keepEdits: RecordForm | null) {
    const fresh = recordFormOf(next)
    version.current = next.updatedAt
    setServer(next)
    setDropped((all) => (keepEdits ? { ...all, ...droppedEdits(keepEdits, saved, fresh) } : {}))
    setSaved((current) => (keepEdits ? keepRemoved(type.fields, current, fresh) : fresh))
    setForm((current) => (keepEdits ? keepEditedDuringSave(keepEdits, current, fresh) : fresh))
    queryClient.setQueryData(queryKeys.record(siteId, next.id), next)
  }

  const refresh = () =>
    Promise.all([
      // Название записи стоит и в связях других типов: сбрасываем все списки
      queryClient.invalidateQueries({ queryKey: [...queryKeys.records(siteId), 'list'] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.recordTypes(siteId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId), exact: true }),
      queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) }),
    ])

  // Фокус — на первую ошибку, но только когда ошибки уже на местах: после ответа API React рисует их
  // не сразу, и следующий кадр мог прийти раньше
  const focusErrors = useRef(false)
  useEffect(() => {
    if (!focusErrors.current) return
    focusErrors.current = false
    formRef.current
      ?.querySelector<HTMLElement>(
        '[aria-invalid="true"], [data-invalid] :is(button, input, textarea)',
      )
      ?.focus()
  }, [found])
  const showErrors = (errors: RecordErrors) => {
    focusErrors.current = true
    setFound(errors)
  }

  const draft = useDraftActions({
    unsaved,
    unpublished: server.publishedAt === null || server.hasUnpublishedChanges,
    prepare(action) {
      sent.current = form
      if (action === 'publish') return { ok: true, body: recordBody(form) }
      const title = form.title.trim() === '' ? 'Введите название' : undefined
      const issues = recordErrors(draftIssues(type.fields, form))
      if (title === undefined && Object.keys(issues.values).length === 0) {
        return { ok: true, body: recordBody(form) }
      }
      return {
        ok: false,
        notice: { tone: 'danger', text: 'Не сохранить: поправьте отмеченные поля' },
        focus: () => showErrors({ ...issues, ...(title && { title }) }),
      }
    },
    async saveRequest(body) {
      const cleared = Object.keys(saved.values).filter(
        (name) => !Object.hasOwn(body.content.values, name),
      )
      const res = await recordApi.$put({
        param,
        json: { ...body, ...(cleared.length > 0 && { cleared }), updatedAt: version.current },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async fresh() {
      const next = await fetchRecord()
      return {
        body: recordBody(recordFormOf(next)),
        adoptVersion: () => {
          version.current = next.updatedAt
        },
      }
    },
    savedBody: (next) => recordBody(recordFormOf(next)),
    async publishRequest() {
      const res = await recordApi.publish.$post({ param, json: { updatedAt: version.current } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async onSaved(next) {
      accept(next, sent.current)
      await refresh()
    },
    async onPublished(next) {
      accept(next, sent.current)
      await refresh()
    },
    savedNotice: {
      tone: 'success',
      text: 'Черновик сохранён. На сайт он попадёт после публикации',
    },
    publishedNotice: (_, next) => ({
      tone: 'success',
      text:
        pageGapsOf(next.pageGaps).length > 0
          ? 'Опубликовано. Своя страница записи пока не откроется'
          : 'Опубликовано. Сайт обновляется',
    }),
    onFailure(error, action) {
      if (isDraftChanged(error)) return draftChangedNotice(error)
      // Отказать могли из-за вложенного поля, которое убрали из типа, пока запись открыта (такое
      // сервер молча не пропускает). Экран перечитывает тип: набранное в убранном поле уходит в
      // предупреждение, а не остаётся ошибкой, с которой запись не сохранить
      if (error instanceof ApiRequestError && error.issues.length > 0) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.recordTypes(siteId) })
      }
      showErrors(error instanceof ApiRequestError ? recordErrors(error.issues) : { ...noErrors })
      const text = messageOf(error)
      return {
        conflict: false,
        notice: {
          tone: 'danger',
          text: action === 'publish' ? `Не опубликовано: ${text}` : `Не сохранено: ${text}`,
        },
      }
    },
  })

  async function fetchRecord() {
    const res = await recordApi.$get({ param })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  }

  async function reload() {
    setReloading(true)
    try {
      const next = await fetchRecord()
      accept(next, null)
      setSlug(next.slug)
      setFound(noErrors)
      draft.clear()
      draft.notify(freshLoadedNotice)
      await refresh()
    } catch (error) {
      draft.notify({ tone: 'danger', text: `Не удалось загрузить: ${messageOf(error)}` })
    } finally {
      setReloading(false)
    }
  }

  const unpublish = useMutation({
    mutationFn: async () => {
      const res = await recordApi.unpublish.$post({ param, json: { updatedAt: version.current } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

  const busy = moving || reloading || draft.pending || unpublish.isPending

  async function askUnpublish() {
    if (busy) return
    const yes = await confirm({
      title: `Снять «${recordName(server.title)}» с сайта?`,
      description:
        'Запись уйдёт из списков, а её страница закроется. Черновик останется: опубликовать можно снова.',
      confirmLabel: 'Снять с сайта',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    draft.clear()
    try {
      // Правки формы снятие не трогает: отвечает тот же черновик с новой версией
      const base = saved
      accept(await unpublish.mutateAsync(), base)
      draft.notify({ tone: 'success', text: 'Запись снята с сайта' })
      heading.current?.focus()
      await refresh()
    } catch (error) {
      if (isDraftChanged(error)) return draft.report(draftChangedNotice(error))
      draft.notify({ tone: 'danger', text: `Не удалось снять: ${messageOf(error)}` })
    }
  }

  const widgets = useMemo<Widgets>(
    () => ({
      image: (props) => <ImageField {...props} siteId={siteId} />,
      relation: (props) => <RelationField {...props} siteId={siteId} recordId={record.id} />,
    }),
    [siteId, record.id],
  )
  const photoWidgets = useMemo<Widgets>(
    () => ({
      image: (props: FieldProps) => <ImageField {...props} siteId={siteId} preview="tile" />,
    }),
    [siteId],
  )
  const fieldsForm = (fields: typeof rest, own: Widgets = widgets) =>
    fields.length > 0 && (
      <SchemaForm
        look="record"
        schema={pickSchemaFields(schema, fields)}
        value={form.values}
        errors={errors}
        onChange={(values) => change({ values })}
        widgets={own}
      />
    )

  const { label, tone } = recordStatus(draft, server)
  const pill = <StatusPill tone={tone}>{label}</StatusPill>
  const url = recordLiveUrl(siteUrl, server)
  const live = server.publishedAt !== null
  const publishable = canPublish(access)
  const slugNote = slugChanged && (
    <p className={mutedClassName}>Новый адрес ещё не применён: нажмите «Сменить адрес».</p>
  )
  const actionProps = {
    draft: { ...draft, pending: busy },
    showPublish: publishable,
    note: slugNote,
    ...(!busy || reloading ? { onLoadFresh: reload } : {}),
    loadingFresh: reloading,
  }
  const gaps = pageGapsOf(server.pageGaps)
  const about = (
    <>
      <p className={mutedClassName}>{liveText(server, unsaved)}</p>
      {gaps.length > 0 && (
        <RecordGaps gaps={gaps} type={type} template={canDefineRecordTypes(access)} />
      )}
    </>
  )
  const withdraw = live && publishable && (
    <Button
      variant="quiet"
      aria-disabled={busy || undefined}
      loading={unpublish.isPending}
      onClick={() => void askUnpublish()}
    >
      Снять с сайта
    </Button>
  )

  return (
    <>
      <div className={styles.body}>
        <PageHeader
          breadcrumbs={
            <Breadcrumbs
              items={[
                {
                  label: type.title,
                  link: (props) => (
                    // exact: адрес записи начинается с адреса списка, и без него ссылка на список
                    // тоже звалась бы текущей страницей
                    <Link
                      to="/records/$type"
                      params={{ type: type.key }}
                      activeOptions={{ exact: true }}
                      {...props}
                    />
                  ),
                },
                { label: recordName(server.title) },
              ]}
            />
          }
          title={recordName(server.title)}
          titleRef={heading}
        />
        <div className={styles.columns} ref={formRef}>
          <div className={styles.main}>
            {lost.map(({ label, text }) => (
              <InlineAlert key={label} tone="warning">
                Поле «{label}» убрали из типа, пока запись была открыта: ваша правка в нём не
                сохранится.{text !== undefined && ` Скопируйте её, если нужна: ${text}`}
              </InlineAlert>
            ))}
            <FormLock locked={reloading}>
              <section className={cardClassName()} aria-label="Запись">
                <div className={styles.fields}>
                  <div className={styles.head}>
                    {photo && (
                      <div className={styles.photo}>{fieldsForm([photo], photoWidgets)}</div>
                    )}
                    <div className={styles.headFields}>
                      <TextInput
                        label="Название"
                        name="title"
                        value={form.title}
                        error={found.title}
                        onChange={(event) => change({ title: event.target.value })}
                      />
                      {fieldsForm(head)}
                    </div>
                  </div>
                  {fieldsForm(rest)}
                </div>
              </section>
            </FormLock>
          </div>
          <div className={styles.side}>
            {!narrow && (
              <section className={cardClassName()} aria-label="Публикация">
                <div className={styles.status}>
                  <div>{pill}</div>
                  {about}
                  <DraftActionBar {...actionProps} layout="stack" saveLabel="Сохранить черновик">
                    {url && (
                      <ExternalLink href={url} button={{ variant: 'quiet' }}>
                        Посмотреть на сайте
                      </ExternalLink>
                    )}
                    {withdraw}
                  </DraftActionBar>
                </div>
              </section>
            )}
            {type.ownPages && type.section && (
              <FormLock locked={reloading}>
                <RecordAddress
                  siteId={siteId}
                  type={type}
                  record={server}
                  slug={slug}
                  onSlugChange={setSlug}
                  canMove={canMovePages(access)}
                  busy={busy}
                  onMoving={setMoving}
                  version={() => version.current}
                  onMoved={(next) => {
                    accept(next, saved)
                    setSlug(next.slug)
                  }}
                  onConflict={(error) => draft.report(draftChangedNotice(error))}
                />
              </FormLock>
            )}
            {type.ownPages && (
              <FormLock locked={reloading}>
                <RecordSeo
                  siteId={siteId}
                  fields={type.fields}
                  title={form.title}
                  values={form.values}
                  seo={form.seo}
                  errors={found.seo}
                  onChange={(seo) => change({ seo })}
                />
              </FormLock>
            )}
            {narrow && (
              <Section title="На сайте" panel>
                {about}
                {withdraw}
              </Section>
            )}
          </div>
        </div>
      </div>
      {narrow && (
        <div ref={bar} className={styles.bar}>
          <div className={styles.barStatus}>
            {pill}
            {url && (
              <ExternalLink href={url} icon={false} className={styles.barLink}>
                Посмотреть на сайте
              </ExternalLink>
            )}
          </div>
          <DraftActionBar {...actionProps} layout="bar" saveLabel="В черновик" />
        </div>
      )}
    </>
  )
}

/** Почему своя страница записи пока не открывается и где это поправить */
function RecordGaps({
  gaps,
  type,
  template,
}: {
  gaps: readonly ('section' | 'template')[]
  type: RecordTypeView
  /** Шаблон правит владелец: остальным — только объяснение */
  template: boolean
}) {
  return (
    <div className={styles.gaps}>
      <p>Своя страница записи не откроется, пока не опубликованы:</p>
      <ul>
        {gaps.includes('section') && (
          <li>
            {type.section ? (
              <Link
                to="/pages/$slug"
                params={{ slug: pageSlugParam(type.section.slug) }}
                className={textLinkClassName()}
              >
                страница раздела «{type.section.title}»
              </Link>
            ) : (
              'страница раздела: её у типа пока нет'
            )}
          </li>
        )}
        {gaps.includes('template') && (
          <li>
            {template ? (
              <Link
                to="/pages/$slug"
                params={{ slug: pageSlugParam(type.template.slug) }}
                className={textLinkClassName()}
              >
                шаблон страницы записи
              </Link>
            ) : (
              'шаблон страницы записи: это делает владелец'
            )}
          </li>
        )}
      </ul>
    </div>
  )
}
