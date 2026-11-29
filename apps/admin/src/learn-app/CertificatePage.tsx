import { useState } from 'react'
import { useCourse } from './CoursePage'
import { displayDate } from './dates'
import { downloadFile } from './download'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { courseProgress, isLevel, lessonsProgress } from './progress'
import { StudentName } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { Meter, NotFound, usePageTitle } from './View'

async function certificateImage(course: string, level: string, name: string, date: string) {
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
  ctx.fillText(`Сертификат уровня ${level}`, middle, 238, 1000)
  ctx.font = `46px ${value('--font-heading')}`
  ctx.fillText(name, middle, 355, 1000)
  ctx.fillStyle = value('--color-muted')
  ctx.font = `28px ${value('--font-body')}`
  ctx.fillText(`Завершены все уроки уровня ${level}`, middle, 424, 1000)
  ctx.fillText(date, middle, 520, 1000)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
}

export function CertificatePage({ moduleId }: { moduleId: string }) {
  const course = useCourse()
  const module = course.modules.find((module) => module.id === moduleId && isLevel(module))
  const level = module?.level
  usePageTitle(level ? `Сертификат ${level}` : 'Сертификат')
  const { state } = useStudent()
  const [status, setStatus] = useState('')
  if (!level) return <NotFound />
  const progress = courseProgress(state, course.slug)
  const earned = progress.certificates[moduleId]
  const toCourse = (
    <LearnLink
      className={styles.button}
      to="/courses/$slug"
      params={{ slug: course.slug }}
      hash={moduleId}
    >
      К оглавлению
    </LearnLink>
  )
  if (!earned) {
    const lessons = course.units
      .filter((unit) => unit.moduleId === moduleId)
      .flatMap((unit) => unit.lessons)
    const { done, total } = lessonsProgress(lessons, progress)
    return (
      <section className={styles.panel}>
        <h1>Сертификат {level} ещё впереди</h1>
        <p>Пройди все уроки уровня с результатом от 60%.</p>
        <Meter done={done} total={total} label={`Пройдено уроков ${level}`} />
        {toCourse}
      </section>
    )
  }
  const name = state.name.trim() || 'Ученик Averra Learn'
  const date = displayDate(earned)

  async function download() {
    if (!level) return
    try {
      const image = await certificateImage(course.title, level, name, date)
      if (!image) throw new Error('Изображение не создано')
      downloadFile(image, `${course.slug}-${moduleId}-certificate.png`)
      setStatus('Сертификат готов к сохранению.')
    } catch {
      setStatus('Не удалось создать изображение сертификата.')
    }
  }

  return (
    <div className={styles.stack}>
      <section className={styles.certificate}>
        <p>{course.title}</p>
        <h1>Сертификат уровня {level}</h1>
        <p className={styles.score}>{name}</p>
        <p>Завершены все уроки уровня {level}</p>
        <time dateTime={earned}>{date}</time>
      </section>
      <div className={styles.row}>
        <label className={styles.field}>
          Имя на сертификате{' '}
          <input
            value={state.name}
            maxLength={80}
            onChange={(event) => {
              const parsed = StudentName.safeParse(event.target.value)
              if (parsed.success) studentStore.update((state) => ({ ...state, name: parsed.data }))
            }}
          />
        </label>
        <button className={styles.primary} type="button" onClick={() => void download()}>
          Скачать PNG
        </button>
        {toCourse}
      </div>
      <p role="status">{status}</p>
    </div>
  )
}
