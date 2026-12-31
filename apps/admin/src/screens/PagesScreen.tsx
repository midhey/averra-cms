import {
  isStandalonePageSlug,
  joinPageSlug,
  MAIN_PAGE_SLUG,
  NewPage,
  type PageMove,
  PageSegment,
  type PageTemplate,
  pageSlugParam,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { api } from '../api'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { firstInvalidField, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { focusField, useFormErrors } from '../forms/use-form-errors'
import { PageAddressDialog } from '../pages/PageAddressDialog'
import { PageRemoveDialog } from '../pages/PageRemoveDialog'
import { type PageRow, PagesTable } from '../pages/PagesTable'
import { pageRemovalQuery, refreshAfterMove } from '../pages/page-moves'
import { canHoldPages, movedSlug, sectionOptions, usePageTree } from '../pages/page-tree'
import { pagePath, pagesCount } from '../pages-format'
import { canManagePages, canMovePages } from '../permissions'
import { pagesQuery, queryKeys, recordTypesQuery, siteQuery } from '../queries'
import { Button, buttonClassName, IconButton } from '../ui/Button'
import { cardClassName } from '../ui/Card'
import { cx } from '../ui/cx'
import { EmptyState } from '../ui/EmptyState'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { mutedClassName, Screen, Section } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './PagesScreen.module.scss'

/** Якорь формы «Новая страница»: на него ведёт кнопка с обзора */
const NEW_PAGE_ANCHOR = 'new-page'

type Notice = { kind: 'done' | 'error'; text: string }

export function PagesScreen() {
  return <SitePages siteId={useSiteId()} />
}

function SitePages({ siteId }: { siteId: string }) {
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: pages } = useSuspenseQuery(pagesQuery(siteId))
  // Второстепенное: без типов у разделов нет «5 записей», а список страниц на месте
  const { data: recordTypes } = useQuery(recordTypesQuery(siteId))
  const queryClient = useQueryClient()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const newPageRef = useRef<HTMLFormElement>(null)
  const phone = useMediaQuery(PHONE_SCREEN)
  const tree = usePageTree()
  // Раздел новой страницы. Живёт здесь, а не в форме: его ставит «+» в строке таблицы
  const [section, setSection] = useState<string | null>(null)
  // Открытое окно строки: адрес или удаление
  const [dialog, setDialog] = useState<{ kind: 'address' | 'remove'; page: PageRow }>()
  // Новый адрес только что перенесённой страницы: к её строке вернётся фокус
  const [movedTo, setMovedTo] = useState<string>()
  const [notice, setNotice] = useState<Notice>()
  const [search, setSearch] = useState('')
  usePageTitle('Страницы', site.name)
  // Создавать и удалять страницы сейчас могут все роли (auth/access.ts); проверка остаётся на
  // случай, если таблицу сузят: решает API, экран только не предлагает лишнего
  const managePages = canManagePages(site.access)
  const movePages = canMovePages(site.access)
  const query = search.trim()

  const remove = useMutation({
    mutationFn: async ({
      id,
      slug,
      planVersion,
    }: PageRow & { planVersion: string; moves: readonly PageMove[] }) => {
      const res = await api.sites[':siteId'].pages[':slug'].$delete({
        param: { siteId, slug: pageSlugParam(slug) },
        query: { page: id, planVersion },
      })
      if (res.status !== 204) throw await apiRequestError(res)
    },
    onSuccess: async (_, { slug, title, moves }) => {
      setDialog(undefined)
      followMoves(moves)
      queryClient.removeQueries({ queryKey: queryKeys.page(siteId, slug) })
      // Вложенные страницы поднялись на уровень выше, и ссылки на них сменились в шапке, подвале и
      // настройках; опубликованная ушла с сайта, и он пересобирается: сбрасываем всё про сайт
      await queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) })
      setNotice({ kind: 'done', text: `Страница «${title}» удалена` })
      // Кнопка «Удалить» пропала вместе со строкой: фокус ушёл бы в никуда, и человеку
      // с клавиатуры пришлось бы идти с начала страницы. Ставим его на заголовок списка
      headingRef.current?.focus()
    },
    onError: async (error, { title }) => {
      if (
        error instanceof ApiRequestError &&
        error.issues.some((issue) => issue.path === 'planVersion')
      ) {
        // Окно покажет новый список адресов, а таблица под ним — страницы, из-за которых он сменился
        await Promise.all([
          removal.refetch(),
          queryClient.invalidateQueries({ queryKey: queryKeys.pages(siteId) }),
        ])
        return
      }
      setDialog(undefined)
      setNotice({ kind: 'error', text: `Не удалось удалить «${title}»: ${messageOf(error)}` })
      // Отказать могли потому, что страницы поменяли в другом месте: показываем нынешние
      await queryClient.invalidateQueries({ queryKey: queryKeys.pages(siteId) })
    },
  })
  const removal = useQuery({
    ...pageRemovalQuery(siteId, dialog?.page.slug ?? ''),
    enabled: dialog?.kind === 'remove',
  })

  function addInside(page: PageRow) {
    setSection(page.slug)
    const form = newPageRef.current
    focusField(form, 'title')
    // Фокус прокрутил бы только до поля, а раздел и адрес остались бы под краем экрана
    form?.scrollIntoView?.({ block: 'nearest' })
  }

  /** Свёрнутые разделы и раздел новой страницы идут за сменившимися адресами */
  function followMoves(moves: readonly PageMove[]) {
    tree.follow(moves)
    setSection((current) => (current === null ? null : movedSlug(current, moves)))
  }

  async function moved(page: PageRow, moves: readonly PageMove[]) {
    const slug = movedSlug(page.slug, moves)
    await refreshAfterMove(queryClient, siteId, moves)
    followMoves(moves)
    setDialog(undefined)
    setNotice({
      kind: 'done',
      text: `Адрес страницы «${page.title}» теперь ${pagePath(slug)}${
        moves.length > 1 ? ', адреса вложенных сменились вместе с ним' : ''
      }`,
    })
    setMovedTo(slug)
  }

  // Строка со старым адресом уходит вместе с кнопкой, открывшей окно: фокус — на ту же кнопку
  // строки с новым, а если её скрыл поиск — на заголовок списка. Ждём, пока новый список нарисован
  useEffect(() => {
    if (movedTo === undefined || !pages.some(({ slug }) => slug === movedTo)) return
    setMovedTo(undefined)
    focusAfterRemoval([
      () => document.querySelector<HTMLElement>(`[data-page-address="${movedTo}"]`),
      () => headingRef.current,
    ])
  }, [movedTo, pages])

  const iconSize = phone ? 'medium' : 'small'
  const rowActions = (page: PageRow) => {
    if (page.slug === MAIN_PAGE_SLUG) return <span className={mutedClassName}>Главная</span>
    return (
      <span className={styles.rowActions}>
        {canHoldPages(page.slug) && (
          <IconButton
            label={`Добавить страницу внутрь «${page.title}»`}
            icon="plus"
            size={iconSize}
            onClick={() => addInside(page)}
          />
        )}
        {movePages && !isStandalonePageSlug(page.slug) && (
          <IconButton
            label={`Раздел и адрес «${page.title}»`}
            icon="edit"
            size={iconSize}
            data-page-address={page.slug}
            onClick={() => setDialog({ kind: 'address', page })}
          />
        )}
        <IconButton
          label={`Удалить «${page.title}»`}
          icon="trash"
          variant="danger"
          size={iconSize}
          loading={remove.isPending && remove.variables?.slug === page.slug}
          aria-disabled={remove.isPending || undefined}
          onClick={() => {
            remove.reset()
            setDialog({ kind: 'remove', page })
          }}
        />
      </span>
    )
  }

  return (
    <Screen layout="wide">
      <PageHeader eyebrow={site.name} title="Страницы" meta={pagesCount(pages)} />

      <Section
        title="Все страницы"
        headingRef={headingRef}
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
          // Клиенту действия недоступны: пустая колонка только сбивала бы с толку
          actions={managePages ? rowActions : undefined}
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
                    <Link to="/pages" hash={NEW_PAGE_ANCHOR} className={buttonClassName()}>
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
        {notice?.kind === 'done' && (
          <InlineAlert tone="success" live>
            {notice.text}
          </InlineAlert>
        )}
        {notice?.kind === 'error' && <InlineAlert tone="danger">{notice.text}</InlineAlert>}
      </Section>

      {managePages ? (
        <NewPageForm
          siteId={siteId}
          pages={pages}
          section={section}
          onSectionChange={setSection}
          formRef={newPageRef}
        />
      ) : (
        <InlineAlert tone="info">
          Вы можете править черновики страниц. Создавать страницы вашей роли нельзя: попросите об
          этом владельца установки.
        </InlineAlert>
      )}

      {dialog?.kind === 'address' && (
        <PageAddressDialog
          siteId={siteId}
          page={dialog.page}
          pages={pages}
          onClose={() => setDialog(undefined)}
          onMoved={(moves) => moved(dialog.page, moves)}
        />
      )}
      {dialog?.kind === 'remove' && (
        <PageRemoveDialog
          page={dialog.page}
          pages={pages}
          recordType={recordTypes?.find(({ section }) => section?.slug === dialog.page.slug)}
          checked={removal.error ? { problem: messageOf(removal.error) } : removal.data}
          pending={remove.isPending}
          warning={remove.isError ? messageOf(remove.error) : undefined}
          onClose={() => {
            if (remove.isPending) return
            remove.reset()
            setDialog(undefined)
          }}
          onRemove={() => {
            if (!removal.data || remove.isPending) return
            setNotice(undefined)
            remove.mutate({ ...dialog.page, ...removal.data })
          }}
        />
      )}
    </Screen>
  )
}

const templates: readonly { value: PageTemplate; label: string }[] = [
  { value: 'hero', label: 'С первым экраном' },
  { value: 'empty', label: 'Пустая' },
]

const fieldOrder = ['title', 'slug']

type NewPageFormProps = {
  siteId: string
  pages: readonly PageRow[]
  section: string | null
  onSectionChange: (section: string | null) => void
  formRef: RefObject<HTMLFormElement | null>
}

function NewPageForm({ siteId, pages, section, onSectionChange, formRef }: NewPageFormProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const headingId = useId()
  const [title, setTitle] = useState('')
  const [segment, setSegment] = useState('')
  const [template, setTemplate] = useState<PageTemplate>('hero')
  const [formError, setFormError] = useState<string>()

  // «Новая страница» с обзора ведёт сюда с #new-page: сразу в первое поле формы
  useEffect(() => {
    if (hash === NEW_PAGE_ANCHOR) focusField(formRef.current, 'title')
  }, [hash, formRef])

  const sections = sectionOptions(pages)
  // Выбранный раздел могли удалить, пока форма открыта: тогда страница — без раздела
  const parent = sections.some(({ value }) => value === section) ? section : null
  const parsed = NewPage.safeParse({ title, slug: joinPageSlug(parent, segment), template })
  // Своя часть проверяется отдельно: иначе «vakansii/plitka» прошло бы как вложенный адрес, а
  // ошибка пустого поля говорила бы обо всём адресе с разделом
  const segmentError = PageSegment.safeParse(segment).error?.issues[0]?.message
  const schemaErrors = {
    ...zodFieldErrors(parsed.error),
    ...(segmentError !== undefined && { slug: segmentError }),
  }
  const form = useFormErrors(schemaErrors)

  const create = useMutation({
    mutationFn: async (body: NewPage) => {
      const res = await api.sites[':siteId'].pages.$post({ param: { siteId }, json: body })
      if (res.status !== 201) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: async (page) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.pages(siteId), exact: true })
      await navigate({ to: '/pages/$slug', params: { slug: page.slug } })
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.issues.length > 0) {
        const errors = issueFieldErrors(error.issues)
        form.showServerErrors(errors)
        focusField(formRef.current, firstInvalidField(fieldOrder, errors))
      } else {
        setFormError(messageOf(error))
      }
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    form.attempt()
    setFormError(undefined)
    if (!parsed.success || segmentError !== undefined) {
      focusField(formRef.current, firstInvalidField(fieldOrder, schemaErrors))
      return
    }
    create.mutate(parsed.data)
  }

  return (
    <section
      id={NEW_PAGE_ANCHOR}
      aria-labelledby={headingId}
      className={cx(cardClassName(), styles.newPage)}
    >
      <h2 id={headingId} className={styles.formTitle}>
        Новая страница
      </h2>
      <form
        ref={formRef}
        aria-labelledby={headingId}
        className={styles.form}
        onSubmit={submit}
        noValidate
      >
        <div className={styles.fields}>
          <TextInput
            label="Заголовок"
            name="title"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              form.clearServerError('title')
            }}
            error={form.errors.title}
            hint="Его видно во вкладке браузера и в поиске"
          />
          <Select
            label="Раздел"
            name="section"
            value={parent ?? ''}
            onChange={(event) => {
              onSectionChange(event.target.value === '' ? null : event.target.value)
              form.clearServerError('slug')
            }}
            hint="Внутри какой страницы. Можно оставить без раздела"
          >
            {sections.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <TextInput
            label="Адрес"
            name="slug"
            prefix={parent === null ? '/' : `${pagePath(parent)}/`}
            mono
            value={segment}
            onChange={(event) => {
              setSegment(event.target.value)
              form.clearServerError('slug')
            }}
            error={form.errors.slug}
            hint="Латиница, цифры и дефис"
          />
        </div>
        <SegmentedControl
          legend="Содержимое"
          name="template"
          options={templates}
          value={template}
          onChange={setTemplate}
        />
        {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
        <div>
          <Button type="submit" variant="primary" icon="plus" loading={create.isPending}>
            Создать страницу
          </Button>
        </div>
      </form>
    </section>
  )
}
