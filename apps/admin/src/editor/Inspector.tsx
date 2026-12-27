import { isLearnLandingType, type LearnLanding } from '@averra/schema'
import { SchemaForm, type Widgets } from '../forms/SchemaForm'
import { RecordBlockFields, type RecordBlockSource } from '../records/RecordBlockFields'
import { isRecordBlock } from '../records/record-preview'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { InlineAlert } from '../ui/InlineAlert'
import { type CatalogEntry, catalog, findEntry } from './catalog'
import type { EditorBlock } from './draft'
import styles from './Inspector.module.scss'
import { LearnBlockCourse } from './LearnBlockCourse'

type InspectorProps = {
  block: EditorBlock | undefined
  errors: Readonly<Record<string, string>>
  onChange: (props: Record<string, unknown>) => void
  onHiddenChange: (hidden: boolean) => void
  /** Свои виджеты полей: выбор картинки из медиатеки сайта */
  widgets: Widgets
  /** Каталог со своими блоками сайта: из него форма своего блока */
  entries?: readonly CatalogEntry[]
  learn?: LearnLanding | null | undefined
  learnPending?: boolean | undefined
  learnFailed?: boolean | undefined
  /** Типы записей сайта: из них выбирают в блоках записей */
  recordSource?: RecordBlockSource | undefined
}

/** Поля выбранного блока. Форма строится по JSON Schema из каталога */
export function Inspector({
  block,
  errors,
  onChange,
  onHiddenChange,
  widgets,
  entries = catalog,
  learn,
  learnPending,
  learnFailed,
  recordSource,
}: InspectorProps) {
  if (!block) {
    return (
      <aside className={styles.panel} aria-label="Поля блока">
        <EmptyState title="Блок не выбран" icon="pages">
          Выберите блок в списке или в предпросмотре — здесь появятся его поля.
        </EmptyState>
      </aside>
    )
  }

  const entry = findEntry(block.type, entries)
  const learnBlock = isLearnLandingType(block.type)
  const { courseSlug, ...fields } = entry?.schema.properties ?? {}
  const chosen = typeof block.props.courseSlug === 'string' ? block.props.courseSlug : ''
  return (
    <aside className={styles.panel} aria-label="Поля блока">
      <div className={styles.header}>
        <span className={styles.kicker}>{entry?.custom ? 'Свой блок' : 'Блок'}</span>
        <h2 className={styles.heading}>{entry?.title ?? block.type}</h2>
        <p className={styles.anchor}>
          Якорь для ссылок: <code>#{block.id}</code>
        </p>
      </div>
      <Button onClick={() => onHiddenChange(!block.hidden)}>
        {block.hidden ? 'Показать' : 'Скрыть на сайте'}
      </Button>
      {block.hidden && (
        <InlineAlert tone="info" title="Скрыт на сайте">
          Содержимое сохранено. В предпросмотре блока нет; на сайте он исчезнет после публикации.
        </InlineAlert>
      )}
      {errors[''] && <InlineAlert tone="danger">{errors['']}</InlineAlert>}
      {learnBlock && (
        <LearnBlockCourse
          courseSlug={chosen}
          needsTest={block.type === 'level-test'}
          learn={learn}
          pending={learnPending}
          failed={learnFailed}
          error={errors.courseSlug}
          onChange={(slug) => {
            const props = { ...block.props }
            if (slug) props.courseSlug = slug
            else delete props.courseSlug
            onChange(props)
          }}
        />
      )}
      {entry && recordSource && isRecordBlock(block.type) ? (
        <RecordBlockFields
          key={block.id}
          type={block.type}
          props={block.props}
          errors={errors}
          onChange={onChange}
          source={recordSource}
          schema={entry.schema}
          widgets={widgets}
        />
      ) : entry ? (
        <SchemaForm
          key={block.id}
          schema={learnBlock && courseSlug ? { ...entry.schema, properties: fields } : entry.schema}
          value={block.props}
          errors={errors}
          onChange={onChange}
          widgets={widgets}
        />
      ) : (
        // Свой блок, определение которого сняли с публикации или удалили: полей нет, а сам блок
        // можно только убрать со страницы
        <InlineAlert tone="warning" title="Определения блока нет на сайте">
          Его удалили или ещё не опубликовали в разделе «Свои блоки». Уберите блок со страницы или
          попросите владельца опубликовать его.
        </InlineAlert>
      )}
    </aside>
  )
}
