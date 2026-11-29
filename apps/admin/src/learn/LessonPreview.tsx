import fontUrls from 'virtual:averra/font-files'
import { LessonPlayer, type LessonPlayerProps } from '@averra/blocks/learn-player'
import type { Theme } from '@averra/schema'
import { defaultTheme, themeFontCss, themeToCss } from '@averra/tokens'
import styles from './Authoring.module.scss'

export function LessonPreview({
  lesson,
  theme = defaultTheme,
}: {
  lesson: LessonPlayerProps['lesson']
  theme?: Theme
}) {
  // Тема кабинета действует только внутри урока, включая кнопки и кольца фокуса плеера.
  const css =
    themeFontCss(theme, fontUrls) + themeToCss(theme).replace(':root', `.${styles.preview}`)
  return (
    <div className={styles.preview}>
      <style>{css}</style>
      <LessonPlayer lesson={lesson} />
    </div>
  )
}
