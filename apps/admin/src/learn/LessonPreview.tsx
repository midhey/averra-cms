import { LessonPlayer, type LessonPlayerProps } from '@averra/blocks/learn-player'
import type { Theme } from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { learnThemeCss } from '../theme/learn-theme'
import styles from './Authoring.module.scss'

export function LessonPreview({
  lesson,
  theme = defaultTheme,
}: {
  lesson: LessonPlayerProps['lesson']
  theme?: Theme
}) {
  // Тема кабинета действует только внутри урока, включая кнопки и кольца фокуса плеера.
  const css = learnThemeCss(theme, `.${styles.preview}`)
  return (
    <div className={styles.preview}>
      <style>{css}</style>
      <LessonPlayer lesson={lesson} />
    </div>
  )
}
