import {
  CustomBlockDraft,
  canonicalPath,
  demoPage,
  emptyFooterContacts,
  type Footer,
  type FooterContacts,
  HEADER_LABEL_MAX,
  Header,
  HeaderBrand,
  HeaderButtonHover,
  HeaderButtonShape,
  HeaderLayout,
  HeaderLinkHover,
  type HeaderLook,
  HeaderMobileAlign,
  HeaderMobileButton,
  HeaderMobileMenu,
  type HeaderTargetPage,
  headerBrandTitles,
  headerButtonHoverTitles,
  headerButtonShapeTitles,
  headerLayoutHints,
  headerLayoutTitles,
  headerLinkHoverTitles,
  headerLinkIssues,
  headerMobileAlignTitles,
  headerMobileButtonTitles,
  headerMobileMenuTitles,
  headerUsesImage,
  type LearnMenuLinks,
  LOGO_MARK_MAX,
  LOGO_TEXT_MAX,
  MAIN_PAGE_SLUG,
  PageContent,
  sameHeader,
  siteLinkHref,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { type FormEvent, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useCustomBlockMap } from '../custom-blocks/use-custom-block-map'
import { DraftActionBar } from '../editor/DraftActionBar'
import { keepEditedDuringSave } from '../editor/draft-state'
import {
  type Device,
  DeviceSwitch,
  initialDevice,
  Preview,
  PreviewSkeleton,
} from '../editor/Preview'
import { SandboxPreview } from '../editor/SandboxPreview'
import { SiteHistory, useRestoringRevision } from '../editor/SiteHistory'
import {
  draftChangedNotice,
  freshLoadedNotice,
  isDraftChanged,
  useDraftActions,
} from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { FooterFields } from '../footer/FooterFields'
import { footerHiddenOnText, footerStatus } from '../footer/footer-format'
import { useFooterEditor } from '../footer/use-footer-editor'
import { type FieldErrors, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import type { FieldProps, Widgets } from '../forms/SchemaForm'
import { useFormErrors } from '../forms/use-form-errors'
import { CustomPlaceFields } from '../header/CustomPlaceFields'
import { HeaderLayoutSketch, LinkTarget, MenuEditor } from '../header/HeaderParts'
import {
  headerStatus,
  hiddenOnText,
  newHeaderButton,
  overlayHint,
  withTarget,
} from '../header/header-format'
import {
  adoptHeaderLook,
  isLookConflict,
  LOOK_CHANGED_NOTICE,
  onlyHeaderLookChanged,
} from '../header/look-conflict'
import { siteChrome } from '../header/site-chrome'
import { useLearnPreview } from '../learn/use-learn-preview'
import { ImageField } from '../media/ImageField'
import { MediaPickField } from '../media/MediaPickField'
import { mediaMapOf } from '../media/media-format'
import { canDefineBlocks, canEditHeader, canEditHeaderLook, canEditSeo } from '../permissions'
import {
  customBlocksQuery,
  footerQuery,
  headerQuery,
  mediaQuery,
  pageQuery,
  queryKeys,
  siteQuery,
} from '../queries'
import { useRecordPreview } from '../records/use-record-preview'
import { UnsavedChangesGuard, useReportUnsaved } from '../seo/unsaved'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Dialog } from '../ui/Dialog'
import { TextArea, TextInput } from '../ui/Field'
import { FormLock } from '../ui/FormLock'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { PageHeader } from '../ui/PageHeader'
import { formClassName, Screen, Section } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Switch } from '../ui/Switch'
import { Tabs } from '../ui/Tabs'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './HeaderScreen.module.scss'

type Tab = 'header' | 'menu' | 'footer'

const tabs = [
  { id: 'header', label: 'Шапка' },
  { id: 'menu', label: 'Меню' },
  { id: 'footer', label: 'Подвал' },
] as const

/** Поле формы по пути ошибки: у цели пункта одно поле выбора на страницу и блок */
const fieldName = (path: string) => path.replace(/\.(page|block|learn)$/, '.target')

/**
 * «Шапка и подвал» по концепту: вкладки «Шапка» (раскладка, поведение, кнопка, логотип), «Меню»
 * (пункты с перетаскиванием) и «Подвал» (вид, фон, колонки, форма); справа — предпросмотр на
 * главной теми же компонентами, что собирают сайт. «Сохранить» — черновик, «Опубликовать» — на
 * сайт (пересборка). У шапки с меню и у подвала публикации свои: кнопки внизу — той вкладки,
 * что открыта
 */
export function HeaderScreen() {
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: view } = useSuspenseQuery(headerQuery(siteId))
  const { data: footer } = useSuspenseQuery(footerQuery(siteId))
  usePageTitle('Шапка и подвал', site.name)
  return (
    <Screen layout="wide">
      <PageHeader
        eyebrow={site.name}
        title="Шапка и подвал"
        meta="Одни на весь сайт; на отдельной странице шапку и подвал можно скрыть"
      />
      <UnsavedChangesGuard>
        <HeaderEditor
          siteId={siteId}
          siteName={site.name}
          theme={site.theme}
          draft={view.draft}
          version={view.version}
          onSite={view.published !== null}
          customHeaderOnSite={Boolean(view.published?.custom)}
          publishedMenu={view.published?.menu ?? null}
          unpublished={view.unpublished}
          pages={view.targets}
          learnMenu={view.learnMenu ?? null}
          contacts={view.contacts}
          readOnly={!canEditHeader(site.access)}
          lookReadOnly={!canEditHeaderLook(site.access)}
          seoLinks={canEditSeo(site.access)}
          canDefine={canDefineBlocks(site.access)}
          footer={footer}
        />
      </UnsavedChangesGuard>
    </Screen>
  )
}

type EditorProps = {
  siteId: string
  siteName: string
  theme: Parameters<typeof Preview>[0]['theme']
  draft: Header
  /** Версия черновика шапки с сервера (draft-version.ts) */
  version: string
  onSite: boolean
  customHeaderOnSite: boolean
  /** Меню опубликованной шапки (null — её нет на сайте): из него разделы подвала на сайте */
  publishedMenu: Header['menu'] | null
  unpublished: boolean
  pages: HeaderTargetPage[]
  learnMenu: LearnMenuLinks | null
  /**
   * Телефон и адрес из «SEO → Организация». null — главная не опубликована: на сайте их ещё нет
   * (как и разметки организации), поэтому API их не отдаёт
   */
  contacts: { phone: string; address: string } | null
  readOnly: boolean
  /**
   * Вид шапки и подвала (раскладка, поведение, раздел «Вид», фон подвала) меняет только владелец
   * (header.look): администратор сайта видит его только для чтения
   */
  lookReadOnly: boolean
  /** Экраны «SEO» («Организация», «Cookie и согласие») — владельцу: ссылки на них только ему */
  seoLinks: boolean
  /** Владелец: делает свои блоки, в том числе свои виды шапки и подвала */
  canDefine: boolean
  /** Подвал с сервера: черновик, что на сайте, политика, «Настройки cookie», контакты */
  footer: {
    draft: Footer
    version: string
    published: Footer | null
    unpublished: boolean
    policy: { slug: string; published: boolean }
    consent: { slug: string; published: boolean }
    cookieSettings: boolean
    contacts: FooterContacts | null
  }
}

/** Меню по смыслу, без порядка ключей: пункты из формы и с сервера сравниваются честно */
const menuKey = (menu: Header['menu']) =>
  JSON.stringify(menu.map((item) => [item.label, item.page, item.block ?? '', item.learn]))

function HeaderEditor(props: EditorProps) {
  const { siteId, draft, onSite, unpublished, pages, contacts, readOnly } = props
  // Вид — только владельцу; у того, кто и тексты не меняет, вид тем более только для чтения
  const lookReadOnly = readOnly || props.lookReadOnly
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const [form, setForm] = useState<Header>(draft)
  const [tab, setTab] = useState<Tab>('header')
  const narrow = useMediaQuery(NARROW_SCREEN)
  const [previewOpen, setPreviewOpen] = useState(false)
  if (!narrow && previewOpen) setPreviewOpen(false)
  // Свои виды шапки и подвала — свои блоки с местом. Владелец видит и черновики (выбрать можно до
  // публикации определения, опубликовать шапку — нет), остальные — опубликованные
  const custom = useQuery(customBlocksQuery(siteId))
  const places = useMemo(() => placeDefinitions(custom.data?.blocks ?? []), [custom.data])
  const widgets = useMemo<Widgets>(
    () => ({ image: (field: FieldProps) => <ImageField {...field} siteId={siteId} /> }),
    [siteId],
  )
  const footer = useFooterEditor({
    siteId,
    draft: props.footer.draft,
    version: props.footer.version,
    unpublished: props.footer.unpublished,
    onFieldError: (name) => {
      setTab('footer')
      focusLater(name)
    },
  })
  // Черновик сменился на сервере (сохранили в другой вкладке): форма без правок берёт новый,
  // правки человека не трогаем — как на экране «Тема». seen — черновик, на котором стоят правки
  // формы, и его версия: её сверяют сохранение и публикация
  const seen = useRef({ version: props.version, draft })
  const [base, setBase] = useState(draft)
  if (!sameHeader(base, draft)) {
    setBase(draft)
    const current = Header.safeParse(form)
    if (current.success && sameHeader(current.data, base)) {
      setForm(draft)
      seen.current = { version: props.version, draft }
    }
  }
  const parsed = Header.safeParse(form)
  const errors = useFormErrors(zodFieldErrors(parsed.error))
  const unsaved = !parsed.success || !sameHeader(parsed.data, draft)
  useReportUnsaved(unsaved)
  // Пока подпись недописана, предпросмотр показывает последнюю целую шапку
  const shown = useRef(draft)
  if (parsed.success) shown.current = parsed.data
  // Что помешает публикации: пункт ведёт на неопубликованную страницу или пропавший блок
  const publishIssues = headerLinkIssues(shown.current, pages, 'published')
  const warningAt = (prefix: string) =>
    publishIssues.find((issue) => issue.path.startsWith(`${prefix}.`))?.message
  const menuWarnings = new Map(
    form.menu.flatMap((_, index) => {
      const warning = warningAt(`menu.${index}`)
      return warning ? [[index, warning] as const] : []
    }),
  )

  const setLook = (look: Partial<HeaderLook>) =>
    change({ ...form, look: { ...form.look, ...look } })
  const change = (next: Header, field?: string) => {
    setForm(next)
    actions.clear()
    if (field) errors.clearServerError(field)
  }

  const confirm = useConfirm()
  const takeDown = useMutation({
    mutationFn: async () => {
      const res = await api.sites[':siteId'].header.$delete({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

  /** Фокус на поле по имени — после того, как его вкладка отрисуется */
  function focusLater(name: string) {
    requestAnimationFrame(() => {
      const field = formRef.current?.elements.namedItem(name)
      // Группа радиокнопок (вид подвала) — RadioNodeList: фокус на выбранную
      const target =
        field instanceof RadioNodeList
          ? ([...field].find((node) => node instanceof HTMLInputElement && node.checked) ??
            field[0])
          : field
      if (target instanceof HTMLElement) target.focus()
    })
  }

  /** Ошибка у поля: открыть его вкладку и перевести фокус на него */
  function focusError(fieldErrors: FieldErrors) {
    const path = Object.keys(fieldErrors)[0]
    if (!path) return
    setTab(path.startsWith('menu') ? 'menu' : 'header')
    focusLater(fieldName(path))
  }

  /** Ошибки у полей из ответа API: поля подсвечены, фокус на первом */
  const showIssues = (error: unknown) => {
    if (error instanceof ApiRequestError && error.issues.length > 0) {
      const fieldErrors = Object.fromEntries(
        Object.entries(issueFieldErrors(error.issues)).map(([path, message]) => [
          path.replace(/\.(page|block)$/, '.page'),
          message,
        ]),
      )
      errors.showServerErrors(fieldErrors)
      focusError(fieldErrors)
    }
  }

  // Форма, которую отправили: поля, набранные во время запроса, ответ не перезапишет
  const sent = useRef(form)
  const adopt = (next: Header) =>
    setForm((current) => keepEditedDuringSave(sent.current, current, next))

  const actions = useDraftActions({
    unsaved,
    unpublished,
    prepare() {
      sent.current = form
      if (parsed.success) return { ok: true, body: parsed.data }
      errors.attempt()
      return {
        ok: false,
        notice: { tone: 'danger', text: 'Шапку не сохранить: поправьте отмеченные поля' },
        focus: () => focusError(zodFieldErrors(parsed.error)),
      }
    },
    async saveRequest(body) {
      const res = await api.sites[':siteId'].header.$put({
        param: { siteId },
        query: { version: seen.current.version },
        json: body,
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    savedBody: (saved) => saved.draft,
    // Публикуется черновик той версии, что видел человек: меню, которое за это время сохранил
    // агент, на сайт без просмотра не уйдёт
    async publishRequest() {
      const res = await api.sites[':siteId'].header.publish.$post({
        param: { siteId },
        query: { version: seen.current.version },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async fresh() {
      const next = await queryClient.fetchQuery({ ...headerQuery(siteId), staleTime: 0 })
      return {
        body: next.draft,
        adoptVersion: () => {
          seen.current = { version: next.version, draft: next.draft }
        },
      }
    },
    onSaved(saved) {
      seen.current = { version: saved.version, draft: saved.draft }
      queryClient.setQueryData(queryKeys.header(siteId), (current) =>
        current ? { ...current, ...saved } : current,
      )
      adopt(saved.draft)
      errors.reset()
    },
    async onPublished(published) {
      seen.current = { version: published.version, draft: published.draft }
      await queryClient.invalidateQueries({ queryKey: queryKeys.siteRevisions(siteId, 'header') })
      queryClient.setQueryData(queryKeys.header(siteId), (current) =>
        current ? { ...current, ...published } : current,
      )
      adopt(published.draft)
      await queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) })
    },
    savedNotice: {
      tone: 'success',
      text: 'Шапка сохранена. На сайте она появится после публикации',
    },
    publishedNotice: () => ({
      tone: 'success',
      text: 'Шапка опубликована. Сайт пересобирается — через минуту она будет на всех страницах',
    }),
    async onFailure(error, action) {
      if (isDraftChanged(error)) return draftChangedNotice(error)
      // Владелец поменял вид, пока экран был открыт: берём новый вид, тексты остаются. Черновик с
      // новым видом человек видит на экране — правки дальше идут от его версии. У публикации тот же
      // код значит другое (новый вид публикует владелец) — там показываем причину из ответа
      if (action === 'save' && isLookConflict(error)) {
        try {
          const fresh = await queryClient.fetchQuery({ ...headerQuery(siteId), staleTime: 0 })
          if (!onlyHeaderLookChanged(seen.current.draft, fresh.draft)) {
            return draftChangedNotice({
              message: 'Черновик шапки изменили в другом месте, пока он был открыт',
            })
          }
          setForm((current) => adoptHeaderLook(current, fresh.draft))
          seen.current = { version: fresh.version, draft: fresh.draft }
          return { conflict: true, notice: { tone: 'danger', text: LOOK_CHANGED_NOTICE } }
        } catch (reload) {
          return {
            conflict: false,
            notice: { tone: 'danger', text: `Не удалось обновить экран: ${messageOf(reload)}` },
          }
        }
      }
      showIssues(error)
      return undefined
    },
  })
  // Черновик шапки с сервера вместо формы: после возврата из истории и по «Загрузить свежую
  // версию». true — загружен; сбой — итог под кнопками
  const [reloading, setReloading] = useState(false)
  async function reload() {
    setReloading(true)
    try {
      const next = await queryClient.fetchQuery({ ...headerQuery(siteId), staleTime: 0 })
      setForm(next.draft)
      seen.current = { version: next.version, draft: next.draft }
      errors.reset()
      actions.clear()
      return true
    } catch (error) {
      actions.notify({ tone: 'danger', text: `Не удалось загрузить: ${messageOf(error)}` })
      return false
    } finally {
      setReloading(false)
    }
  }
  const pending = actions.pending || takeDown.isPending || reloading
  // Возврат версии и загрузка свежего черновика заменяют форму целиком: поля на это время закрыты
  const locked = useRestoringRevision(siteId, 'header') || reloading

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Enter в поле вкладки «Подвал» сохраняет подвал: у него своя кнопка и своя публикация
    if (tab === 'footer') {
      await footer.save()
      return
    }
    await actions.save()
  }

  /** Убрать шапку с сайта: настройки остаются черновиком, их можно опубликовать снова */
  async function onTakeDown() {
    const yes = await confirm({
      title: 'Убрать шапку со всех страниц сайта?',
      description: 'Настройки останутся черновиком.',
      confirmLabel: 'Убрать шапку',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    actions.clear()
    try {
      const state = await takeDown.mutateAsync()
      await queryClient.invalidateQueries({ queryKey: queryKeys.siteRevisions(siteId, 'header') })
      queryClient.setQueryData(queryKeys.header(siteId), (current) =>
        current ? { ...current, ...state } : current,
      )
      actions.notify({ tone: 'success', text: 'Шапку убрали с сайта. Сайт пересобирается' })
      await queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) })
    } catch (error) {
      showIssues(error)
      actions.notify({ tone: 'danger', text: `Не удалось убрать шапку: ${messageOf(error)}` })
    }
  }

  const status = headerStatus({ unsaved, unpublished, onSite })
  const footerState = footerStatus({
    unsaved: footer.unsaved,
    unpublished: props.footer.unpublished,
    onSite: props.footer.published !== null,
  })
  const errorOf = (path: string) => errors.errors[path]
  const hidden = hiddenOnText(pages)
  const preview = (
    <HeaderPreview
      siteId={siteId}
      siteName={props.siteName}
      theme={props.theme}
      header={shown.current}
      footer={footer.shown}
      pages={pages}
      learnMenu={props.learnMenu}
      contacts={contacts ?? { phone: '', address: '' }}
      organization={props.footer.contacts ?? emptyFooterContacts}
      legal={{
        // Политика — ссылкой, только если опубликована: как на сайте
        policyHref: props.footer.policy.published ? canonicalPath(props.footer.policy.slug) : null,
        consentHref: props.footer.consent.published
          ? siteLinkHref({ page: props.footer.consent.slug })
          : null,
        cookieSettings: props.footer.cookieSettings,
      }}
      places={[...places.header, ...places.footer]}
      focus={tab === 'footer' ? 'footer' : 'header'}
    />
  )

  return (
    <div className={styles.layout}>
      <form
        ref={formRef}
        aria-label="Шапка и подвал"
        className={`${formClassName} ${styles.settings}`}
        onSubmit={onSubmit}
        noValidate
      >
        {readOnly && (
          <InlineAlert tone="info" title="Только просмотр">
            Шапку, меню и подвал меняют владелец и администратор сайта: их публикация пересобирает
            весь сайт.
          </InlineAlert>
        )}
        <Tabs
          label="Что настраиваем"
          items={tabs}
          value={tab}
          onChange={setTab}
          panelFocusable={false}
          wrap={narrow}
          actions={
            narrow && (
              <Button
                icon="eye"
                size="small"
                aria-haspopup="dialog"
                onClick={() => setPreviewOpen(true)}
              >
                Предпросмотр
              </Button>
            )
          }
        >
          <FormLock locked={tab === 'footer' ? footer.locked : locked}>
            {tab === 'header' && (
              <div className={styles.panel}>
                <CustomPlaceFields
                  place="header"
                  value={form.custom}
                  definitions={places.header}
                  errors={errors.errors}
                  widgets={widgets}
                  readOnly={readOnly}
                  lookReadOnly={lookReadOnly}
                  canDefine={props.canDefine}
                  onChange={(next) => change({ ...form, custom: next }, 'custom.key')}
                />
                {!form.custom && (
                  <Section title="Раскладка" card>
                    <SegmentedControl
                      legend="Раскладка"
                      hideLegend
                      appearance="cards"
                      columns={2}
                      name="layout"
                      disabled={lookReadOnly}
                      options={HeaderLayout.options.map((layout) => ({
                        value: layout,
                        label: headerLayoutTitles[layout],
                        thumbnail: <HeaderLayoutSketch layout={layout} />,
                      }))}
                      value={form.layout}
                      onChange={(layout) => change({ ...form, layout })}
                    />
                    <Note>{headerLayoutHints[form.layout]}.</Note>
                    {lookReadOnly && !readOnly && (
                      <InlineAlert tone="info">
                        Раскладку, поведение и вид шапки и подвала меняет владелец установки: это
                        фирменный стиль сайта. Тексты, ссылки, кнопку, логотип и меню вы меняете
                        сами.
                      </InlineAlert>
                    )}
                  </Section>
                )}

                <Section title="Поведение" card>
                  <div className={styles.toggles}>
                    <Switch
                      label="Липкая шапка"
                      hint="Остаётся сверху, пока листают страницу"
                      checked={form.sticky}
                      disabled={lookReadOnly}
                      onChange={(event) =>
                        change({
                          ...form,
                          sticky: event.target.checked,
                          // Собраться может только шапка, которая остаётся сверху
                          condense: event.target.checked && form.condense,
                        })
                      }
                    />
                    <Switch
                      label="Собирается при прокрутке"
                      name="condense"
                      hint={
                        form.sticky
                          ? 'Наверху — полная, ниже — компактная строка с телефоном. Без JavaScript шапка просто остаётся полной'
                          : 'Только у липкой шапки: включите «Липкая шапка»'
                      }
                      error={errorOf('condense')}
                      checked={form.condense}
                      disabled={lookReadOnly || !form.sticky}
                      onChange={(event) =>
                        change({ ...form, condense: event.target.checked }, 'condense')
                      }
                    />
                    {!form.custom && (
                      <Switch
                        label="Прозрачная на первом экране"
                        hint={overlayHint(pages)}
                        checked={form.overlay}
                        disabled={lookReadOnly}
                        onChange={(event) => change({ ...form, overlay: event.target.checked })}
                      />
                    )}
                    {!form.custom && (
                      <Switch
                        label="Телефон в шапке"
                        hint={
                          contacts === null
                            ? 'Телефон из «SEO → Организация» появится в шапке, когда главная страница будет опубликована'
                            : contacts.phone
                              ? `${contacts.phone} — из «SEO → Организация», ссылкой для звонка`
                              : 'В «SEO → Организация» телефона нет — в шапке его не будет, пока его не впишут там'
                        }
                        checked={form.phone}
                        disabled={readOnly}
                        onChange={(event) => change({ ...form, phone: event.target.checked })}
                      />
                    )}
                    {/* И у своего вида: лупу он получает пунктом меню, а страница /search своя */}
                    <Switch
                      label="Поиск по сайту"
                      name="search"
                      hint="Лупа в шапке и страница /search. Ищет по страницам и записям, кроме закрытых от поисковиков"
                      error={errorOf('search')}
                      checked={form.search}
                      disabled={readOnly}
                      onChange={(event) =>
                        change({ ...form, search: event.target.checked }, 'search')
                      }
                    />
                  </div>
                </Section>

                <Section title="Кнопка" card>
                  <Switch
                    label="Кнопка в шапке"
                    hint="Например «Рассчитать» — ведёт к форме заявки"
                    checked={form.button !== null}
                    disabled={readOnly}
                    onChange={(event) =>
                      change(
                        { ...form, button: event.target.checked ? newHeaderButton(pages) : null },
                        'button.label',
                      )
                    }
                  />
                  {form.button && (
                    <div className={styles.buttonFields}>
                      <TextInput
                        label="Текст кнопки"
                        name="button.label"
                        value={form.button.label}
                        maxChars={HEADER_LABEL_MAX}
                        error={errorOf('button.label')}
                        disabled={readOnly}
                        onChange={(event) => {
                          if (form.button) {
                            change(
                              { ...form, button: { ...form.button, label: event.target.value } },
                              'button.label',
                            )
                          }
                        }}
                      />
                      <TextInput
                        label="Текст на телефоне"
                        name="button.mobileLabel"
                        value={form.button.mobileLabel}
                        maxChars={HEADER_LABEL_MAX}
                        placeholder={form.button.label}
                        hint="Короче основного: на узком экране места меньше. Пусто — как основной"
                        error={errorOf('button.mobileLabel')}
                        disabled={readOnly}
                        onChange={(event) => {
                          if (form.button) {
                            change(
                              {
                                ...form,
                                button: { ...form.button, mobileLabel: event.target.value },
                              },
                              'button.mobileLabel',
                            )
                          }
                        }}
                      />
                      <LinkTarget
                        label="Куда ведёт"
                        path="button"
                        link={form.button}
                        pages={pages}
                        errors={errors.errors}
                        hint={warningAt('button')}
                        disabled={readOnly}
                        onChange={(link) => {
                          if (form.button) {
                            errors.clearServerError('button.url')
                            change(
                              { ...form, button: withTarget(form.button, link) },
                              'button.page',
                            )
                          }
                        }}
                      />
                    </div>
                  )}
                </Section>

                <Section title="Логотип" card>
                  <SegmentedControl
                    legend="Логотип в шапке"
                    name="brand"
                    wrap
                    disabled={readOnly}
                    options={HeaderBrand.options.map((brand) => ({
                      value: brand,
                      label: headerBrandTitles[brand],
                    }))}
                    value={form.brand}
                    onChange={(brand) => change({ ...form, brand })}
                  />
                  {headerUsesImage(form.brand) && (
                    <MediaPickField
                      siteId={siteId}
                      label="Картинка логотипа"
                      name="logo"
                      allowSvg
                      hint={
                        form.brand === 'image'
                          ? `Картинка или SVG из медиатеки. Без неё в шапке — название сайта «${props.siteName}»`
                          : 'Картинка или SVG из медиатеки, подпись — справа от неё'
                      }
                      value={form.logo}
                      error={errorOf('logo')}
                      disabled={readOnly}
                      onChange={(logo) => change({ ...form, logo }, 'logo')}
                    />
                  )}
                  {!headerUsesImage(form.brand) && form.logo !== null && (
                    // Скрытая картинка мешала бы удалить её из медиатеки.
                    <Note>
                      Картинка логотипа уберётся из шапки при сохранении. Вернуть — выбрать
                      «Картинку» до сохранения.
                    </Note>
                  )}
                  {form.brand === 'text' && (
                    <TextInput
                      label="Знак"
                      name="logoMark"
                      value={form.logoMark}
                      maxChars={LOGO_MARK_MAX}
                      hint="Одна-четыре буквы акцентным шрифтом темы перед подписью, например «Ve». Пусто — без знака"
                      error={errorOf('logoMark')}
                      disabled={readOnly}
                      onChange={(event) =>
                        change({ ...form, logoMark: event.target.value }, 'logoMark')
                      }
                    />
                  )}
                  {form.brand !== 'image' && (
                    <TextArea
                      label={form.brand === 'textFlourish' ? 'Текст логотипа' : 'Подпись'}
                      name="logoText"
                      rows={2}
                      value={form.logoText}
                      maxChars={LOGO_TEXT_MAX}
                      placeholder={props.siteName}
                      hint={
                        form.brand === 'textFlourish'
                          ? `Пусто — название сайта «${props.siteName}»`
                          : `До двух строк, перенос — Enter. Пусто — название сайта «${props.siteName}»`
                      }
                      error={errorOf('logoText')}
                      disabled={readOnly}
                      onChange={(event) =>
                        change({ ...form, logoText: event.target.value }, 'logoText')
                      }
                    />
                  )}
                  {form.brand === 'textFlourish' && (
                    <TextInput
                      label="Выделяемая часть"
                      name="logoHighlight"
                      value={form.logoHighlight}
                      maxChars={LOGO_TEXT_MAX}
                      hint="Введите фрагмент названия с учётом регистра. Он будет выделен цветом и курсивом."
                      error={errorOf('logoHighlight')}
                      disabled={readOnly}
                      onChange={(event) =>
                        change({ ...form, logoHighlight: event.target.value }, 'logoHighlight')
                      }
                    />
                  )}
                </Section>

                {!form.custom && (
                  <Section
                    title="Вид"
                    description="Только роли темы: контраст уже проверен темой"
                    card
                  >
                    <div className={styles.toggles}>
                      <Switch
                        label="Линия под шапкой"
                        hint="Без линии шапка сливается с фоном страницы"
                        checked={form.look.divider}
                        disabled={lookReadOnly}
                        onChange={(event) => setLook({ divider: event.target.checked })}
                      />
                      <SegmentedControl
                        legend="Форма кнопки"
                        wrap
                        disabled={lookReadOnly}
                        options={HeaderButtonShape.options.map((value) => ({
                          value,
                          label: headerButtonShapeTitles[value],
                        }))}
                        value={form.look.buttonShape}
                        onChange={(buttonShape) => setLook({ buttonShape })}
                      />
                      <SegmentedControl
                        legend="Кнопка при наведении"
                        wrap
                        disabled={lookReadOnly}
                        options={HeaderButtonHover.options.map((value) => ({
                          value,
                          label: headerButtonHoverTitles[value],
                        }))}
                        value={form.look.buttonHover}
                        onChange={(buttonHover) => setLook({ buttonHover })}
                      />
                      <SegmentedControl
                        legend="Пункты меню при наведении"
                        wrap
                        disabled={lookReadOnly}
                        options={HeaderLinkHover.options.map((value) => ({
                          value,
                          label: headerLinkHoverTitles[value],
                        }))}
                        value={form.look.linkHover}
                        onChange={(linkHover) => setLook({ linkHover })}
                      />
                    </div>
                  </Section>
                )}

                {!form.custom && (
                  <Section
                    title="На телефоне"
                    description="Меню на телефоне открывается и без JavaScript"
                    card
                  >
                    <div className={styles.toggles}>
                      <SegmentedControl
                        legend="Кнопка на телефоне"
                        wrap
                        disabled={lookReadOnly}
                        options={HeaderMobileButton.options.map((value) => ({
                          value,
                          label: headerMobileButtonTitles[value],
                        }))}
                        value={form.look.mobileButton}
                        onChange={(mobileButton) => setLook({ mobileButton })}
                      />
                      <Note>
                        {form.look.mobileButton === 'row'
                          ? 'Кнопка видна рядом с «Меню», не раскрывая его. Короткий «Текст на телефоне» держит строку на узком экране.'
                          : 'Кнопка — внизу раскрытого меню. Без меню она всегда в строке.'}
                      </Note>
                      <SegmentedControl
                        legend="Меню на телефоне"
                        wrap
                        disabled={lookReadOnly}
                        options={HeaderMobileMenu.options.map((value) => ({
                          value,
                          label: headerMobileMenuTitles[value],
                        }))}
                        value={form.look.mobileMenu}
                        onChange={(mobileMenu) => setLook({ mobileMenu })}
                      />
                      <SegmentedControl
                        legend="Пункты меню на телефоне"
                        wrap
                        disabled={lookReadOnly}
                        options={HeaderMobileAlign.options.map((value) => ({
                          value,
                          label: headerMobileAlignTitles[value],
                        }))}
                        value={form.look.mobileAlign}
                        onChange={(mobileAlign) => setLook({ mobileAlign })}
                      />
                    </div>
                  </Section>
                )}

                <InlineAlert tone="info">
                  {hidden ? `${hidden}. ` : ''}Скрыть шапку на отдельной странице (например, промо)
                  или сделать её короткой — логотип и «← На главную» для «Спасибо», документов и
                  своей 404 — в редакторе страницы: «SEO» → «Шапка сайта».
                </InlineAlert>
              </div>
            )}

            {tab === 'menu' && (
              <div className={styles.panel}>
                <Section
                  title="Меню"
                  description="Пункты — страницы сайта или блоки на них. Порядок — перетаскиванием за ручку или стрелками"
                  card
                >
                  {form.layout === 'minimal' && (
                    <InlineAlert tone="info">
                      В раскладке «Минимум» меню не показывается: в ней только логотип и кнопка.
                    </InlineAlert>
                  )}
                  <MenuEditor
                    items={form.menu}
                    pages={pages}
                    learnAvailable={props.learnMenu !== null}
                    errors={Object.fromEntries(
                      Object.entries(errors.errors).filter(([path]) => path.startsWith('menu.')),
                    )}
                    warnings={menuWarnings}
                    disabled={readOnly}
                    onChange={(menu) => {
                      change({ ...form, menu: [...menu] })
                      // Номера пунктов сдвинулись: прежние ошибки сервера встали бы не к тем
                      errors.showServerErrors({})
                    }}
                  />
                </Section>
              </div>
            )}

            {tab === 'footer' && (
              <FooterFields
                editor={footer}
                contacts={props.footer.contacts}
                policy={props.footer.policy}
                consent={props.footer.consent}
                menuOnSite={props.publishedMenu?.length ?? null}
                menuEdited={menuKey(shown.current.menu) !== menuKey(props.publishedMenu ?? [])}
                hiddenOn={footerHiddenOnText(pages)}
                seoLinks={props.seoLinks}
                readOnly={readOnly}
                lookReadOnly={lookReadOnly}
                placeDefinitions={places.footer}
                widgets={widgets}
                canDefine={props.canDefine}
              />
            )}
          </FormLock>
        </Tabs>

        {/* Кнопки и итог прилипают к низу колонки, как на экране «Тема» */}
        <div className={styles.actions}>
          {!readOnly && tab === 'footer' && (
            <DraftActionBar
              draft={footer}
              status={footerState}
              saveLabel="Сохранить подвал"
              publishLabel="Опубликовать подвал"
              loadingFresh={footer.reloading}
              onLoadFresh={footer.loadFresh}
            >
              {props.footer.published !== null && (
                <Button
                  variant="quiet"
                  loading={footer.takingDown}
                  aria-disabled={footer.pending ? true : undefined}
                  onClick={() => {
                    if (!footer.pending) void footer.takeDown()
                  }}
                >
                  {props.footer.published.custom
                    ? 'Убрать свой подвал с сайта'
                    : 'Убрать подвал с сайта'}
                </Button>
              )}
            </DraftActionBar>
          )}
          {!readOnly && tab !== 'footer' && (
            <DraftActionBar
              draft={actions}
              status={status}
              submitSave
              loadingFresh={reloading}
              onLoadFresh={async () => {
                if (await reload()) actions.notify(freshLoadedNotice)
              }}
            >
              {onSite && (
                <Button
                  variant="quiet"
                  loading={takeDown.isPending}
                  aria-disabled={pending ? true : undefined}
                  onClick={() => {
                    if (!pending) void onTakeDown()
                  }}
                >
                  {props.customHeaderOnSite ? 'Убрать свою шапку с сайта' : 'Убрать шапку с сайта'}
                </Button>
              )}
            </DraftActionBar>
          )}
        </div>
        <SiteHistory
          key={tab === 'footer' ? 'footer' : 'header'}
          siteId={siteId}
          entity={tab === 'footer' ? 'footer' : 'header'}
          canRestore={!readOnly}
          unsaved={tab === 'footer' ? footer.unsaved : unsaved}
          busy={pending || footer.pending}
          version={tab === 'footer' ? footer.version : () => seen.current.version}
          onRestored={tab === 'footer' ? footer.reload : reload}
          onLoadFresh={tab === 'footer' ? footer.reload : reload}
        />
      </form>
      {narrow ? (
        <Dialog
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          title={tab === 'footer' ? 'Предпросмотр подвала' : 'Предпросмотр шапки'}
          size="large"
          footer={<Button onClick={() => setPreviewOpen(false)}>К настройкам</Button>}
        >
          {previewOpen && preview}
        </Dialog>
      ) : (
        preview
      )}
    </div>
  )
}

type PreviewProps = {
  siteId: string
  siteName: string
  theme: EditorProps['theme']
  header: Header
  footer: Footer
  pages: readonly HeaderTargetPage[]
  learnMenu: LearnMenuLinks | null
  contacts: { phone: string; address: string }
  organization: FooterContacts
  legal: { policyHref: string | null; consentHref: string | null; cookieSettings: boolean }
  /** Свои виды шапки и подвала (у владельца — и черновики): их можно выбрать до публикации */
  places: readonly CustomBlockDraft[]
  /** Что сейчас настраивают: на вкладке «Подвал» предпросмотр прокручен к низу страницы */
  focus: 'header' | 'footer'
}

/**
 * Предпросмотр шапки и подвала на главной — с темой сайта и теми же компонентами, что на сайте
 * (стандартные или свой вид). Пустая главная — пример лендинга. Ссылки меню ведут и на
 * неопубликованное: так видно черновик целиком. Свой вид со скриптом — по флажку в изолированной
 * рамке, как на экране своего блока
 */
function HeaderPreview(props: PreviewProps) {
  const { siteId, siteName, theme, header, pages, focus } = props
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const [device, setDevice] = useState<Device>(initialDevice)
  const [runScripts, setRunScripts] = useState(false)
  const main = useQuery(pageQuery(siteId, MAIN_PAGE_SLUG))
  const library = useQuery(mediaQuery(siteId))
  const pending = main.isPending || library.isPending
  const media = useMemo(() => mediaMapOf(library.data?.items ?? []), [library.data])
  // Главная со своими блоками (le-english): без их определений на их месте было бы «блока нет»
  const published = useCustomBlockMap(siteId)
  const customBlocks = useMemo(
    () => ({ ...published, ...Object.fromEntries(props.places.map((one) => [one.key, one])) }),
    [published, props.places],
  )
  const draft = main.data?.draft
  const empty = draft?.blocks.length === 0
  const content = useMemo(
    // На главной шапка и подвал могут быть скрыты, но здесь смотрят именно их
    () =>
      draft && {
        ...(empty ? PageContent.parse(demoPage) : draft),
        hideHeader: false,
        hideFooter: false,
      },
    [draft, empty],
  )
  const { learn } = useLearnPreview(site, content?.blocks)
  const { records } = useRecordPreview({ siteId, blocks: content?.blocks })
  const chrome =
    content &&
    siteChrome({
      header,
      footer: props.footer,
      siteName,
      page: { slug: MAIN_PAGE_SLUG, content },
      pages,
      learnMenu: props.learnMenu,
      contacts: props.contacts,
      organization: props.organization,
      legal: props.legal,
      customBlocks,
      media,
    })
  const subject = focus === 'footer' ? 'подвал' : 'шапка'
  // На вкладке «Подвал» предпросмотр прокручивается вниз при смене подвала или устройства,
  // а не на каждую перерисовку
  const scrollKey = focus === 'footer' ? JSON.stringify([device, props.footer]) : undefined
  const title = focus === 'footer' ? 'Предпросмотр подвала' : 'Предпросмотр шапки'
  const scripted = runScripts && Boolean(chrome?.scripts.length)
  return (
    <section aria-label={title} className={styles.preview}>
      <div className={styles.previewBar}>
        <Note>
          {pending || !draft
            ? null
            : empty
              ? `Главная пока пустая — ${subject} показан${focus === 'footer' ? '' : 'а'} с примером лендинга. `
              : 'Предпросмотр на главной — с настоящей темой сайта. '}
          На сайт {subject} попадёт после публикации.
        </Note>
        <DeviceSwitch value={device} onChange={setDevice} />
      </div>
      {!pending && chrome && chrome.scripts.length > 0 && (
        <Switch
          label="Выполнять скрипты своих шапки и подвала"
          hint="В изолированной рамке: скриптам недоступны вход в админку и её данные, рамку на чужой адрес браузер не пускает. Скрипт в рамке может передать введённое в ней наружу (WebRTC, CSP это не закрывает): не вводите в предпросмотре пароли и личные данные, черновик от ИИ сначала прочитайте. Запускаются только скрипты определений; поведение шапки Averra (Esc, закрытие меню после выбора пункта, сжатие при прокрутке) видно только на сайте"
          checked={runScripts}
          onChange={(event) => setRunScripts(event.currentTarget.checked)}
        />
      )}
      <div className={styles.frame}>
        {pending ? (
          <PreviewSkeleton device={device} />
        ) : !content || !chrome ? (
          <InlineAlert tone="warning" title="Не удалось загрузить главную страницу" />
        ) : scripted ? (
          <SandboxPreview
            title={`${title} со скриптами`}
            content={content}
            learn={learn}
            records={records}
            theme={theme}
            media={media}
            device={device}
            customBlocks={customBlocks}
            scripts={chrome.scripts}
            before={chrome.before}
            extra={chrome.extra}
            placeKeys={chrome.placeKeys}
          />
        ) : (
          <Preview
            title={title}
            content={content}
            learn={learn}
            records={records}
            theme={theme}
            media={media}
            device={device}
            selectedId={null}
            customBlocks={customBlocks}
            before={chrome.before}
            extra={chrome.extra}
            placeKeys={chrome.placeKeys}
            scrollToEnd={scrollKey}
          />
        )}
      </div>
    </section>
  )
}

/**
 * Свои блоки с местом «шапка» и «подвал»: опубликованное определение, нет его — черновик (его
 * видит только владелец). По месту — для выбора в своей вкладке
 */
function placeDefinitions(blocks: readonly { draft: unknown; published: unknown }[]) {
  const definitions = blocks.flatMap((block) => {
    const parsed = CustomBlockDraft.safeParse(block.published ?? block.draft)
    return parsed.success ? [parsed.data] : []
  })
  return {
    header: definitions.filter((one) => one.placement === 'header'),
    footer: definitions.filter((one) => one.placement === 'footer'),
  }
}
