import {
  customH1Types,
  isCustomBlock,
  type LearnLanding,
  learnLandingBlockAvailable,
  type MediaMap,
  mainHeadingBlock,
  type PageBlock,
  type PageContent,
  type PageCrumb,
  type RecordIndex,
  type SiteRecord,
  visibleBlocks,
} from '@averra/schema'
import { Breadcrumbs } from './breadcrumbs/Breadcrumbs'
import { Clients } from './clients/Clients'
import { Contacts } from './contacts/Contacts'
import { Cta } from './cta/Cta'
import { CustomBlock } from './custom/CustomBlock'
import type { CustomBlockMap } from './custom/render'
import { Faq } from './faq/Faq'
import { Features } from './features/Features'
import { Form } from './form/Form'
import { Gallery } from './gallery/Gallery'
import { CONTENT_ID } from './header/view'
import { Hero } from './hero/Hero'
import { CourseProgramme, LevelTest } from './learn-landing/LearnLanding'
import { Pricing } from './pricing/Pricing'
import { RecordFields } from './records/RecordFields'
import { RecordHero } from './records/RecordHero'
import { RecordList } from './records/RecordList'
import { Reviews } from './reviews/Reviews'
import { Stats } from './stats/Stats'
import { Steps } from './steps/Steps'
import { Team } from './team/Team'
import { Text } from './text/Text'
import { TextImage } from './text-image/TextImage'
import { Video } from './video/Video'

type PageProps = {
  content: PageContent
  learn?: LearnLanding | null | undefined
  /** Картинки, на которые ссылаются блоки. Без справочника блоки выводятся без картинок */
  media?: MediaMap
  /** Адрес приёма заявок формы по id блока. Без него (предпросмотр) формы не отправляются */
  formAction?: (blockId: string) => string
  /** Опубликованные свои блоки по ключу. Без них свои блоки страницы не выводятся */
  customBlocks?: CustomBlockMap
  /**
   * Свой блок не вывелся (данные не подходят под определение, шаблон упал): сборка пишет это в
   * журнал. Без него — молча, как на сайте
   */
  onCustomBlockError?: (blockId: string, message: string) => void
  /** Предпросмотр в админке: вместо невыведенного своего блока — причина на его месте */
  preview?: boolean
  /** Хлебные крошки над первым блоком (pageCrumbs). Пусто — крошек нет; в окне их не бывает */
  crumbs?: readonly PageCrumb[] | undefined
  /**
   * Записи сайта для блоков записей: recordIndex(снимок.records), один на сборку. Без него списки
   * записей не выводятся
   */
  records?: RecordIndex | undefined
  /** Запись, чья это страница: content — шаблон её типа. Нет — страница обычная */
  record?: SiteRecord | undefined
  /**
   * Содержимое окна сайта (SiteWindows): без обёртки — секции прямо в содержимом окна (на них
   * «> section» в CSS окон), без main с id «К содержимому», и h1 нет — он у страницы под окном
   */
  nested?: boolean
}

export function Page({
  content,
  learn,
  media = {},
  formAction,
  customBlocks = {},
  onCustomBlockError,
  preview = false,
  crumbs = [],
  records,
  record,
  nested = false,
}: PageProps) {
  const visible = visibleBlocks(content.blocks).filter((block) =>
    learnLandingBlockAvailable(block, learn),
  )
  // h1 на странице один: его получает первый блок «Первый экран» или свой блок, у которого h1
  // в шаблоне (тогда «Первый экран» после него — h2). Правило — в схеме: по нему же проверки SEO
  // в редакторе и MCP говорят, есть ли h1
  const mainHeroId = nested
    ? undefined
    : mainHeadingBlock(visible, customH1Types(Object.values(customBlocks)))?.id
  const pageIds = visible.map((block) => block.id)
  const recordHeroShown = visible.some((block) => block.type === 'record-hero')
  const blocks = visible.map((block, index) => (
    <Block
      key={block.id}
      block={block}
      learn={learn}
      headingLevel={block.id === mainHeroId ? 1 : 2}
      media={media}
      formAction={formAction}
      customBlocks={customBlocks}
      onCustomBlockError={onCustomBlockError}
      preview={preview}
      pageIds={pageIds}
      records={records}
      record={record}
      recordHeroShown={recordHeroShown}
      // Первый блок виден сразу при открытии: его картинку не откладываем (в окне — откладываем:
      // окно открывают не сразу)
      priority={index === 0 && !nested}
    />
  ))
  // Страница только из блоков «Текст» — документ: колонка текста встаёт по центру (Text.module.css)
  const textPage = visible.length > 0 && visible.every((block) => block.type === 'text')
  // Крошки — вровень с первым блоком: у колонки текста по центру они тоже по центру
  const first = visible[0]
  const centered =
    first?.type === 'text' &&
    (first.props.column === 'center' || ((first.props.column ?? 'auto') === 'auto' && textPage))
  // id — цель «К содержимому» в шапке сайта (SiteHeader)
  return nested ? (
    blocks
  ) : (
    <main id={CONTENT_ID} data-text-page={textPage || undefined}>
      {crumbs.length > 0 && <Breadcrumbs crumbs={crumbs} centered={centered} />}
      {blocks}
    </main>
  )
}

type BlockProps = {
  block: PageBlock
  learn: LearnLanding | null | undefined
  headingLevel: 1 | 2
  media: MediaMap
  priority: boolean
  formAction?: ((blockId: string) => string) | undefined
  customBlocks: CustomBlockMap
  onCustomBlockError?: ((blockId: string, message: string) => void) | undefined
  preview: boolean
  pageIds: readonly string[]
  records: RecordIndex | undefined
  record: SiteRecord | undefined
  recordHeroShown: boolean
}

function Block({
  block,
  learn,
  customBlocks,
  onCustomBlockError,
  preview,
  pageIds,
  records,
  record,
  recordHeroShown,
  ...common
}: BlockProps) {
  const blockProps = { ...common, preview }
  const recordProps = { ...blockProps, records, record }
  if (isCustomBlock(block)) {
    return (
      <CustomBlock
        block={block}
        definitions={customBlocks}
        media={common.media}
        priority={common.priority}
        onError={onCustomBlockError}
        preview={preview}
        pageIds={pageIds}
      />
    )
  }
  switch (block.type) {
    case 'hero':
      return <Hero id={block.id} data={block.props} {...blockProps} />
    case 'text-image':
      return <TextImage id={block.id} data={block.props} {...blockProps} />
    case 'features':
      return <Features id={block.id} data={block.props} {...blockProps} />
    case 'stats':
      return <Stats id={block.id} data={block.props} {...blockProps} />
    case 'steps':
      return <Steps id={block.id} data={block.props} {...blockProps} />
    case 'pricing':
      return <Pricing id={block.id} data={block.props} {...blockProps} />
    case 'course-programme': {
      const course = learn?.courses.find(({ slug }) => slug === block.props.courseSlug)
      return course && learn ? (
        <CourseProgramme id={block.id} course={course} appUrl={learn.appUrl} />
      ) : null
    }
    case 'level-test': {
      const course = learn?.courses.find(({ slug }) => slug === block.props.courseSlug)
      return course && learn ? (
        <LevelTest
          id={block.id}
          course={course}
          appUrl={learn.appUrl}
          data={block.props}
          {...blockProps}
        />
      ) : null
    }
    case 'gallery':
      return <Gallery id={block.id} data={block.props} {...blockProps} />
    case 'reviews':
      return <Reviews id={block.id} data={block.props} {...blockProps} />
    case 'clients':
      return <Clients id={block.id} data={block.props} {...blockProps} />
    case 'team':
      return <Team id={block.id} data={block.props} {...blockProps} />
    case 'faq':
      return <Faq id={block.id} data={block.props} {...blockProps} />
    case 'text':
      return <Text id={block.id} data={block.props} {...blockProps} />
    case 'video':
      return <Video id={block.id} data={block.props} {...blockProps} />
    case 'cta':
      return <Cta id={block.id} data={block.props} {...blockProps} />
    case 'form':
      return <Form id={block.id} pageIds={pageIds} data={block.props} {...blockProps} />
    case 'contacts':
      return <Contacts id={block.id} data={block.props} {...blockProps} />
    case 'record-list':
      return <RecordList id={block.id} data={block.props} {...recordProps} />
    case 'record-hero':
      return <RecordHero id={block.id} data={block.props} {...recordProps} />
    case 'record-fields':
      return (
        <RecordFields
          id={block.id}
          data={block.props}
          {...recordProps}
          heroShown={recordHeroShown}
        />
      )
    default: {
      // Появится в схеме блок без компонента — здесь будет ошибка компиляции
      const missing: never = block
      return missing
    }
  }
}
