import type { LearnCourseOutline, LearnUnitOutline } from '@averra/schema'
import { Cta } from '../cta/Cta'
import type { BlockComponentProps } from '../types'
import { Accordion } from '../ui/Accordion'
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
          <Accordion
            key={module.id}
            className={styles.module}
            summaryClassName={styles.moduleTitle}
            summary={module.title}
            open={index === 0}
          >
            <Units units={units} courseUrl={courseUrl} />
          </Accordion>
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

/**
 * «Закрыт» с замком. Замок — SVG цветом текста метки (currentColor), а не эмодзи: эмодзи рисуется
 * своими цветами шрифта мимо темы и по-разному в каждой системе. Смысл несёт слово, значок
 * диктору не читается
 */
function Locked() {
  return (
    <>
      {' '}
      <span className={styles.locked}>
        <svg
          className={styles.lockIcon}
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <rect x="2" y="5.25" width="8" height="5.75" rx="1" fill="currentColor" />
          <path
            d="M4 5.25V3.75a2 2 0 0 1 4 0v1.5"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </svg>{' '}
        Закрыт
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
