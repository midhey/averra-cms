import { LearnLevel, type LearnPlacementBank } from '@averra/schema'
import { Icon, type IconName } from '../ui/Icon'
import { LevelRoad } from '../ui/LevelRoad'
import { levelAt } from '../ui/notebook'
import type { CourseOutline } from './api'
import { levelIndex } from './placement'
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

export function PlacementLevelScale({
  levels,
  level,
  compact = false,
}: {
  levels: readonly Level[]
  level: Level
  compact?: boolean
}) {
  return (
    <div className={compact ? page.levelBar : page.levelScale} aria-hidden={compact || undefined}>
      <LevelRoad
        label="Шкала уровней"
        items={levels.map((item) => ({ code: item, level: levelAt(levelIndex(item)) }))}
        current={levels.indexOf(level)}
        variant={compact ? 'compact' : 'scale'}
      />
    </div>
  )
}
