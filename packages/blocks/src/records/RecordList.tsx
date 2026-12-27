import { type RecordCard, type RecordListView, recordListView } from '@averra/schema'
import type { RecordBlockProps } from '../types'
import { Button } from '../ui/Button'
import { gridSizes } from '../ui/grid-sizes'
import { Picture } from '../ui/Picture'
import { Section } from '../ui/Section'
import { TextLink } from '../ui/TextLink'
import { filterCss, filterMark } from './filter-css'
import { BlockNote } from './note'
import styles from './RecordList.module.css'

// Сетка подбирает колонки сама (RecordList.module.css): карточка не уже 300 px, в списке «из поля
// записи» — 420. Здесь те же ширины экрана, с которых колонок становится больше
const SIZES = {
  below: gridSizes(1, [
    [41, 2],
    [61.25, 3],
  ]),
  heading: gridSizes(1, [[56, 2]]),
  rows: '(min-width: 40rem) 11rem, 6rem',
}

/**
 * Записи типа карточками или строками: услуги на главной, портфолио в его разделе, «Примеры таких
 * работ» на странице услуги. Карточка целиком — ссылка, если у записи есть своя страница. Фильтр —
 * радиокнопки и CSS (filter-css.ts), без JavaScript
 */
export function RecordList({
  id,
  data,
  headingLevel,
  media,
  preview,
  records,
  record,
}: RecordBlockProps<'record-list'>) {
  const view = records ? recordListView(data, records, record) : null
  const Heading = headingLevel === 1 ? 'h1' : 'h2'
  // Блоки страницы записи стоят плотнее обычных (Section)
  const density = record ? 'stacked' : 'normal'
  if (!view) {
    if (preview) return <BlockNote id={id}>{emptyReason(data)}</BlockNote>
    // Раздел, в котором ещё нет опубликованных записей: главный заголовок страницы остаётся
    return headingLevel === 1 && data.title ? (
      <Section id={id} density={density}>
        <Heading className={styles.title}>{data.title}</Heading>
      </Section>
    ) : null
  }
  const { title, filter, more, cards } = view
  const place = data.source === 'relation' ? 'heading' : 'below'
  // Карточке без заголовка списка над ней — следующий уровень после h1 страницы
  const CardHeading = title && headingLevel === 2 ? 'h3' : 'h2'
  const hasPhoto = ({ photo }: RecordCard) =>
    photo !== undefined && (media[photo.mediaId] !== undefined || preview === true)
  // Ни у одной записи нет фото — нет и пустых плашек
  const withPhotos = cards.some(hasPhoto)
  return (
    <Section id={id} density={density}>
      <div
        className={styles.list}
        data-level={headingLevel}
        data-place={place}
        {...(filter && { 'data-record-list': '' })}
      >
        {(title || more?.place === 'heading') && (
          <div className={styles.header}>
            {title && <Heading className={styles.title}>{title}</Heading>}
            {more?.place === 'heading' && <TextLink href={more.href}>{more.label}</TextLink>}
          </div>
        )}
        {filter && <Filter id={id} filter={filter} />}
        <ul
          // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
          role="list"
          className={view.view === 'rows' ? styles.rows : styles.grid}
          data-photos={withPhotos ? '' : undefined}
          // Поиск по сайту эти карточки не читает: записи находятся сами (search/visible-text.ts)
          data-own-pages={cards.some((card) => card.href) ? '' : undefined}
        >
          {cards.map((card) => (
            <li
              key={card.id}
              className={styles.item}
              data-record-filters={filter ? filterMarks(card, filter) : undefined}
            >
              {withPhotos &&
                (card.photo && hasPhoto(card) ? (
                  <Picture
                    image={card.photo}
                    media={media}
                    sizes={view.view === 'rows' ? SIZES.rows : SIZES[place]}
                    priority={false}
                    className={styles.photo}
                    preview={preview}
                  />
                ) : (
                  <span className={styles.placeholder} aria-hidden="true" />
                ))}
              <div className={styles.body}>
                <div className={styles.head}>
                  <CardHeading className={styles.name}>
                    {card.href ? (
                      <a className={styles.link} href={card.href}>
                        {card.title}
                      </a>
                    ) : (
                      card.title
                    )}
                  </CardHeading>
                  {card.meta && <p className={styles.muted}>{card.meta}</p>}
                </div>
                {card.text && <p className={styles.muted}>{card.text}</p>}
                {card.highlight && <p className={styles.highlight}>{card.highlight}</p>}
              </div>
            </li>
          ))}
        </ul>
        {more?.place === 'below' && (
          <div>
            <Button href={more.href} appearance="outline" className={styles.more}>
              {more.label}
            </Button>
          </div>
        )}
      </div>
    </Section>
  )
}

type FilterView = NonNullable<RecordListView['filter']>

const filterMarks = (card: RecordCard, { options }: FilterView) =>
  options
    .flatMap(({ value }, index) => (card.filters.includes(value) ? [filterMark(index)] : []))
    .join(' ')

/** Фильтр над списком: одна группа радиокнопок, стрелки клавиатуры переключают её сами */
function Filter({ id, filter }: { id: string; filter: FilterView }) {
  const option = (mark: string, label: string, checked: boolean) => (
    <label key={mark} className={styles.option}>
      <input
        className={styles.radio}
        type="radio"
        // Имя своё у каждого списка: группы двух списков на странице не связаны
        name={`${id}-filter`}
        value={mark}
        defaultChecked={checked}
      />
      <span className={styles.pill}>{label}</span>
    </label>
  )
  return (
    <fieldset className={styles.filter}>
      <legend className={styles.legend}>{filter.label}</legend>
      <style>{filterCss(filter.options.length)}</style>
      {option('all', filter.all, true)}
      {filter.options.map(({ label }, index) => option(filterMark(index), label, false))}
    </fieldset>
  )
}

function emptyReason({ source, relation, recordType }: RecordBlockProps<'record-list'>['data']) {
  if (source === 'relation') {
    return relation
      ? 'В этой записи не выбрано ни одной связанной: на сайте списка не будет'
      : 'Список записей: выберите поле записи, из которого его взять'
  }
  return recordType
    ? 'Записей пока нет: список появится на сайте, когда вы опубликуете первую'
    : 'Список записей: выберите, что показать'
}
