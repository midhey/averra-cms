import { useState } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { TextInput } from '../ui/Field'
import { useCourse } from './CoursePage'
import { displayDate } from './dates'
import { downloadFile } from './download'
import { LearnSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { courseProgress, isLevel, lessonsProgress, passScore } from './progress'
import { StudentName } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { Meter, NotFound, usePageTitle } from './View'

async function certificateImage(
  course: string,
  title: string,
  summary: string,
  name: string,
  date: string,
) {
  await document.fonts.ready
  const size = { width: 1200, height: 630 }
  const canvas = document.createElement('canvas')
  Object.assign(canvas, size)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const theme = getComputedStyle(document.documentElement)
  const value = (token: string) => theme.getPropertyValue(token).trim()
  ctx.fillStyle = value('--color-surface')
  ctx.fillRect(0, 0, size.width, size.height)
  ctx.strokeStyle = value('--color-accent')
  ctx.lineWidth = 4
  ctx.strokeRect(28, 28, 1144, 574)
  ctx.lineWidth = 1
  ctx.strokeRect(40, 40, 1120, 550)
  const middle = size.width / 2
  ctx.textAlign = 'center'
  ctx.fillStyle = value('--color-muted')
  ctx.font = `28px ${value('--font-body')}`
  ctx.fillText(course, middle, 132, 1000)
  ctx.fillStyle = value('--color-text')
  ctx.font = `${value('--font-heading-weight')} 52px ${value('--font-heading')}`
  ctx.fillText(title, middle, 238, 1000)
  ctx.font = `46px ${value('--font-heading')}`
  ctx.fillText(name, middle, 355, 1000)
  ctx.fillStyle = value('--color-muted')
  ctx.font = `28px ${value('--font-body')}`
  ctx.fillText(summary, middle, 424, 1000)
  ctx.fillText(date, middle, 520, 1000)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
}

export function CertificatePage({ moduleId }: { moduleId?: string }) {
  const course = useCourse()
  const module = course.modules.find((module) => module.id === moduleId && isLevel(module))
  const level = module?.level
  const title = level ? `Сертификат уровня ${level}` : 'Сертификат курса'
  const scope = level ? `уровня ${level}` : 'курса'
  const summary = `Завершены все уроки ${scope}`
  usePageTitle(level ? `Сертификат ${level}` : title)
  const { state, hasSnapshot } = useStudent()
  const profileLoading = useProfileLoading()
  const [status, setStatus] = useState('')
  if (moduleId && !level) return <NotFound />
  if (profileLoading && !hasSnapshot) return <LearnSkeleton view="certificate" />
  const progress = courseProgress(state, course.slug)
  const lessons = course.units
    .filter((unit) => !moduleId || unit.moduleId === moduleId)
    .flatMap((unit) => unit.lessons)
  const { done, total } = lessonsProgress(lessons, progress)
  // Сертификат курса читается и по старому прогрессу, где сохранены только сертификаты уровней.
  const earned = moduleId
    ? progress.certificates[moduleId]
    : total > 0 &&
      done === total &&
      lessons
        .map(({ id }) => progress.lessons[id]?.passedAt ?? progress.lessons[id]?.completedAt ?? '')
        .sort()
        .at(-1)
  const toCourse = (
    <LearnLink
      className={buttonClassName()}
      to="/courses/$slug"
      params={{ slug: course.slug }}
      hash={moduleId}
    >
      К оглавлению
    </LearnLink>
  )
  if (!earned) {
    return (
      <Card as="section">
        <h1>{level ? `Сертификат ${level}` : title} ещё впереди</h1>
        <p>
          Пройди все уроки {level ? 'уровня' : 'курса'} с результатом от {passScore * 100}%.
        </p>
        <Meter done={done} total={total} label={`Пройдено уроков ${level ?? 'курса'}`} />
        {toCourse}
      </Card>
    )
  }
  const name = state.name.trim() || 'Ученик'
  const date = displayDate(earned)

  async function download() {
    try {
      const image = await certificateImage(course.title, title, summary, name, date)
      if (!image) throw new Error('Изображение не создано')
      downloadFile(image, `${course.slug}${moduleId ? `-${moduleId}` : ''}-certificate.png`)
      setStatus('Сертификат готов к сохранению.')
    } catch {
      setStatus('Не удалось создать изображение сертификата.')
    }
  }

  return (
    <div className={styles.stack}>
      <section className={styles.certificate}>
        <p>{course.title}</p>
        <h1>{title}</h1>
        <p className={styles.score}>{name}</p>
        <p>{summary}</p>
        <time dateTime={earned}>{date}</time>
      </section>
      <div className={styles.row}>
        <TextInput
          className={styles.field}
          label="Имя на сертификате"
          value={state.name}
          maxLength={80}
          autoComplete="name"
          onChange={(event) => {
            const parsed = StudentName.safeParse(event.target.value)
            if (parsed.success) studentStore.update((state) => ({ ...state, name: parsed.data }))
          }}
        />
        <Button variant="primary" onClick={() => void download()}>
          Скачать PNG
        </Button>
        {toCourse}
      </div>
      <p role="status">{status}</p>
    </div>
  )
}
