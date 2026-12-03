import { LearnLevel, type LearnPlacementBank } from '@averra/schema'
import { Icon, type IconName } from '../ui/Icon'
import type { CourseOutline } from './api'
import page from './placement.module.scss'
import { isLevel } from './progress'

type Level = LearnPlacementBank[number]['level']
type Skill = LearnPlacementBank[number]['skill']

const icons: Partial<Record<Skill, IconName>> = {
  grammar: 'menu',
  vocabulary: 'book',
  reading: 'eye',
  listening: 'headphones',
}

export function placementCourseLevels(modules: CourseOutline['modules']) {
  return LearnLevel.options.filter((level) =>
    modules.some((module) => module.level === level && isLevel(module)),
  )
}

export function PlacementSkillIcon({ skill }: { skill: Skill }) {
  return <Icon className={page.skillIcon} name={icons[skill] ?? 'pages'} size={22} />
}

export function PlacementLevelScale({ levels, level }: { levels: readonly Level[]; level: Level }) {
  const current = levels.indexOf(level)
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка
    <ol className={page.levelScale} aria-label="Шкала уровней" role="list">
      {levels.map((step, index) => (
        <li
          key={step}
          data-reached={index <= current || undefined}
          aria-current={step === level ? 'true' : undefined}
        >
          {step}
        </li>
      ))}
    </ol>
  )
}

export function PlacementLevelBar({ levels, level }: { levels: readonly Level[]; level: Level }) {
  const share = (levels.indexOf(level) + 1) / levels.length
  return (
    <span className={page.levelBar} aria-hidden="true">
      <span style={{ inlineSize: `${share * 100}%` }} />
    </span>
  )
}
