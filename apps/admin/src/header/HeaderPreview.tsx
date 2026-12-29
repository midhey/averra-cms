import {
  type CustomBlockDraft,
  demoPage,
  type Footer,
  type FooterContacts,
  type Header,
  type HeaderTargetPage,
  type LearnMenuLinks,
  MAIN_PAGE_SLUG,
  PageContent,
} from '@averra/schema'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useCustomBlockMap } from '../custom-blocks/use-custom-block-map'
import {
  type Device,
  DeviceSwitch,
  initialDevice,
  Preview,
  PreviewSkeleton,
} from '../editor/Preview'
import { SandboxPreview } from '../editor/SandboxPreview'
import { useLearnPreview } from '../learn/use-learn-preview'
import { mediaMapOf } from '../media/media-format'
import { mediaQuery, pageQuery, siteQuery } from '../queries'
import { useRecordPreview } from '../records/use-record-preview'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { Switch } from '../ui/Switch'
import styles from './HeaderPreview.module.scss'
import { siteChrome } from './site-chrome'

type HeaderPreviewProps = {
  siteId: string
  siteName: string
  theme: Parameters<typeof Preview>[0]['theme']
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
export function HeaderPreview(props: HeaderPreviewProps) {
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
