import {
  CustomBlockDraft,
  canonicalPath,
  emptyFooterContacts,
  type Footer,
  type FooterContacts,
  type Header,
  type HeaderTargetPage,
  headerLinkIssues,
  type LearnMenuLinks,
  siteLinkHref,
} from '@averra/schema'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { type FormEvent, useMemo, useRef, useState } from 'react'
import { DraftActionBar } from '../editor/DraftActionBar'
import type { Preview } from '../editor/Preview'
import { SiteHistory } from '../editor/SiteHistory'
import { FooterFields } from '../footer/FooterFields'
import { footerHiddenOnText, footerStatus } from '../footer/footer-format'
import { useFooterEditor } from '../footer/use-footer-editor'
import type { FieldProps, Widgets } from '../forms/SchemaForm'
import { HeaderFields } from '../header/HeaderFields'
import { MenuEditor } from '../header/HeaderParts'
import { HeaderPreview } from '../header/HeaderPreview'
import { headerStatus, hiddenOnText, sameMenu } from '../header/header-format'
import { useHeaderEditor } from '../header/use-header-editor'
import { ImageField } from '../media/ImageField'
import { canDefineBlocks, canEditHeader, canEditHeaderLook, canEditSeo } from '../permissions'
import { customBlocksQuery, footerQuery, headerQuery, siteQuery } from '../queries'
import { UnsavedChangesGuard } from '../seo/unsaved'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { FormLock } from '../ui/FormLock'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { formClassName, Screen, Section } from '../ui/Screen'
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

function HeaderEditor(props: EditorProps) {
  const { siteId, onSite, unpublished, pages, contacts, readOnly } = props
  // Вид — только владельцу; у того, кто и тексты не меняет, вид тем более только для чтения
  const lookReadOnly = readOnly || props.lookReadOnly
  const formRef = useRef<HTMLFormElement>(null)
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
  const header = useHeaderEditor({
    siteId,
    draft: props.draft,
    version: props.version,
    unpublished,
    onFieldError: (path) => {
      setTab(path.startsWith('menu') ? 'menu' : 'header')
      focusLater(fieldName(path))
    },
  })
  // Что помешает публикации: пункт ведёт на неопубликованную страницу или пропавший блок
  const publishIssues = headerLinkIssues(header.shown, pages, 'published')
  const warningAt = (prefix: string) =>
    publishIssues.find((issue) => issue.path.startsWith(`${prefix}.`))?.message
  const menuWarnings = new Map(
    header.form.menu.flatMap((_, index) => {
      const warning = warningAt(`menu.${index}`)
      return warning ? [[index, warning] as const] : []
    }),
  )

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

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Enter в поле вкладки «Подвал» сохраняет подвал: у него своя кнопка и своя публикация
    if (tab === 'footer') {
      await footer.save()
      return
    }
    await header.save()
  }

  // Кнопки, история и предпросмотр — той формы, чья вкладка открыта
  const editor = tab === 'footer' ? footer : header
  const place = tab === 'footer' ? 'footer' : 'header'
  const status = headerStatus({ unsaved: header.unsaved, unpublished, onSite })
  const footerState = footerStatus({
    unsaved: footer.unsaved,
    unpublished: props.footer.unpublished,
    onSite: props.footer.published !== null,
  })
  const preview = (
    <HeaderPreview
      siteId={siteId}
      siteName={props.siteName}
      theme={props.theme}
      header={header.shown}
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
      focus={place}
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
          <FormLock locked={editor.locked}>
            {tab === 'header' && (
              <HeaderFields
                siteId={siteId}
                siteName={props.siteName}
                editor={header}
                pages={pages}
                contacts={contacts}
                buttonWarning={warningAt('button')}
                hiddenOn={hiddenOnText(pages)}
                readOnly={readOnly}
                lookReadOnly={lookReadOnly}
                placeDefinitions={places.header}
                widgets={widgets}
                canDefine={props.canDefine}
              />
            )}

            {tab === 'menu' && (
              <div className={styles.panel}>
                <Section
                  title="Меню"
                  description="Пункты — страницы сайта или блоки на них. Порядок — перетаскиванием за ручку или стрелками"
                  card
                >
                  {header.form.layout === 'minimal' && (
                    <InlineAlert tone="info">
                      В раскладке «Минимум» меню не показывается: в ней только логотип и кнопка.
                    </InlineAlert>
                  )}
                  <MenuEditor
                    items={header.form.menu}
                    pages={pages}
                    learnAvailable={props.learnMenu !== null}
                    errors={Object.fromEntries(
                      Object.entries(header.errors).filter(([path]) => path.startsWith('menu.')),
                    )}
                    warnings={menuWarnings}
                    disabled={readOnly}
                    onChange={(menu) => {
                      header.change({ ...header.form, menu: [...menu] })
                      header.clearErrors()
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
                menuEdited={!sameMenu(header.shown.menu, props.publishedMenu ?? [])}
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
              draft={header}
              status={status}
              submitSave
              loadingFresh={header.reloading}
              onLoadFresh={header.loadFresh}
            >
              {onSite && (
                <Button
                  variant="quiet"
                  loading={header.takingDown}
                  aria-disabled={header.pending ? true : undefined}
                  onClick={() => {
                    if (!header.pending) void header.takeDown()
                  }}
                >
                  {props.customHeaderOnSite ? 'Убрать свою шапку с сайта' : 'Убрать шапку с сайта'}
                </Button>
              )}
            </DraftActionBar>
          )}
        </div>
        <SiteHistory
          key={place}
          siteId={siteId}
          entity={place}
          canRestore={!readOnly}
          unsaved={editor.unsaved}
          busy={header.pending || footer.pending}
          version={editor.version}
          onRestored={editor.reload}
          onLoadFresh={editor.reload}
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
