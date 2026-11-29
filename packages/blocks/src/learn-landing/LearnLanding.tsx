import type { LearnCourseOutline, LearnUnitOutline } from '@averra/schema'
import { Cta } from '../cta/Cta'
import type { BlockComponentProps } from '../types'
import { ButtonLink } from '../ui/ButtonLink'
import { Section } from '../ui/Section'
import styles from './LearnLanding.module.css'

type Props = { id: string; course: LearnCourseOutline; appUrl: string }

export function CourseProgramme({ id, course, appUrl }: Props) {
  const courseUrl = new URL(`courses/${course.slug}/`, appUrl)
  const groups = course.modules.flatMap((module) => {
    const units = course.units.filter(({ moduleId }) => moduleId === module.id)
    return units.length ? [{ module, units }] : []
  })
  const otherUnits = course.units.filter(
    ({ moduleId }) => !course.modules.some((module) => module.id === moduleId),
  )
  const first = [...groups.flatMap(({ units }) => units), ...otherUnits]
    .flatMap(({ lessons }) => lessons)
    .find(({ access }) => access === 'free')

  return (
    <Section id={id}>
      <div className={styles.programme}>
        <div>
          <h2>Программа курса</h2>
          <p className={styles.course}>{course.title}</p>
        </div>
        {(first || course.hasPlacement) && (
          <div className={styles.actions}>
            {first && (
              <ButtonLink
                label="Начать бесплатно"
                href={new URL(`lessons/${first.id}`, courseUrl).href}
              />
            )}
            {course.hasPlacement && (
              <ButtonLink
                label="Пройти тест уровня"
                href={new URL('test', courseUrl).href}
                appearance={first ? 'outline' : 'filled'}
              />
            )}
          </div>
        )}
        {groups.map(({ module, units }, index) => (
          <details key={module.id} className={styles.module} open={index === 0}>
            <summary>{module.title}</summary>
            <Units units={units} courseUrl={courseUrl} />
          </details>
        ))}
        {otherUnits.length > 0 && <Units units={otherUnits} courseUrl={courseUrl} />}
      </div>
    </Section>
  )
}

function Units({ units, courseUrl }: { units: LearnUnitOutline[]; courseUrl: URL }) {
  return (
    <ol className={styles.units}>
      {units.map((unit) => (
        <li key={unit.id}>
          <h3>
            {unit.title}
            {unit.lessons.length > 0 && unit.lessons.every(({ access }) => access === 'locked') && (
              <Locked />
            )}
          </h3>
          {unit.lessons.length > 0 && (
            <ol className={styles.lessons}>
              {unit.lessons.map(({ id, title, access }) => (
                <li key={id}>
                  {access === 'free' ? (
                    <a href={new URL(`lessons/${id}`, courseUrl).href}>{title}</a>
                  ) : (
                    <>
                      {title}
                      <Locked />
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ol>
  )
}

function Locked() {
  return (
    <>
      {' '}
      <span className={styles.locked}>
        <span aria-hidden="true">🔒</span> Закрыт
      </span>
    </>
  )
}

export function LevelTest({
  course,
  appUrl,
  data,
  ...props
}: Omit<Props, 'id'> & BlockComponentProps<'level-test'>) {
  return (
    <Cta
      {...props}
      data={{
        title: 'Тест уровня',
        text: data.text,
        button: {
          label: 'Пройти тест уровня',
          href: new URL(`courses/${course.slug}/test`, appUrl).href,
        },
      }}
    />
  )
}
