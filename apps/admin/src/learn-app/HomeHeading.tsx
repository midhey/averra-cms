import type { LearnCabinetHome, LearnCourseContent } from '@averra/schema'
import type { ReactNode } from 'react'
import { HandNote } from '../ui/HandNote'
import styles from './HomeHeading.module.scss'
import { isLevel } from './progress'

export function HomeMark({ notebook, children }: { notebook: boolean; children: ReactNode }) {
  return notebook ? <mark className={styles.marker}>{children}</mark> : children
}

function MarkedTitle({ title, notebook }: { title: string; notebook: boolean }) {
  const parts: ReactNode[] = []
  let offset = 0
  // Без (?<!…): Safari до 16.4 не разбирает его, и вместо кабинета пустой экран. Поэтому символ
  // перед звёздочкой — отдельной группой, а звёздочка после — без захвата
  for (const match of title.matchAll(/(^|[^*])\*([^*\n]+)\*(?!\*)/gu)) {
    const [marked, before = '', text] = match
    if (!text?.trim()) continue
    const start = match.index + before.length
    parts.push(
      title.slice(offset, start),
      <HomeMark notebook={notebook} key={start}>
        {text}
      </HomeMark>,
    )
    offset = match.index + marked.length
  }
  return [...parts, title.slice(offset)]
}

export function HomeHeading({
  home,
  course,
  siteName,
  heading: Heading = 'h1',
}: {
  home?: LearnCabinetHome | undefined
  course?: LearnCourseContent | undefined
  siteName?: string | undefined
  heading?: 'h1' | 'h3'
}) {
  const notebook = home?.style !== 'plain'
  const levels = [...new Set(course?.modules.filter(isLevel).map(({ level }) => level))]
  const from = levels[0]
  const to = levels.at(-1)
  const range =
    from && to && course && !(course.title.includes(from) && course.title.includes(to))
      ? from === to
        ? from
        : `${from}–${to}`
      : undefined
  const note = home?.note?.trim() || course?.cabinetIntro || (course && 'Учитесь в своём темпе')
  const title = home?.title?.trim()
  const subtitle =
    home?.subtitle?.trim() || course?.description.trim() || course?.modules[0]?.description.trim()

  return (
    <div className={styles.copy}>
      {notebook && note && (
        <HandNote size="large" tilt="left" className={styles.note}>
          {note} <span aria-hidden="true">✎</span>
        </HandNote>
      )}
      <Heading className={styles.title}>
        {title ? (
          <MarkedTitle title={title} notebook={notebook} />
        ) : range ? (
          <>
            {course?.title} <HomeMark notebook={notebook}>{range}</HomeMark>
          </>
        ) : (
          <HomeMark notebook={notebook && Boolean(course)}>
            {course?.title ?? siteName ?? 'Кабинет ученика'}
          </HomeMark>
        )}
      </Heading>
      <p className={styles.subtitle}>
        {subtitle ||
          (course ? 'Откройте программу курса и выберите урок.' : 'Курсы пока не опубликованы.')}
      </p>
    </div>
  )
}
