import type { HTMLAttributes } from 'react'
import { cx } from './cx'
import styles from './Note.module.scss'

/**
 * Кегль пояснения: caption — пояснение на экране (под карточкой, у раздела), small — помельче,
 * внутри плотного списка (советы SEO, «Что заполнить»)
 */
export type NoteSize = 'caption' | 'small'

/** Вид пояснения для своего элемента (`<span>` внутри строки, `<li>`): `noteClassName()` */
export function noteClassName({ size = 'caption' }: { size?: NoteSize | undefined } = {}) {
  return cx(styles.note, size === 'small' && styles.small)
}

type NoteProps = HTMLAttributes<HTMLElement> & {
  size?: NoteSize | undefined
  /** Внутри строки текста или кнопки — span, иначе абзац */
  inline?: boolean | undefined
}

/**
 * Пояснение-подпись: приглушённый мелкий текст без отступов. Раньше его повторяли в каждом
 * модуле стилей (`.note`, `.hint`), и кегль на соседних экранах расходился. Отступ вокруг задаёт
 * раскладка экрана (gap), а не сама подпись
 */
export function Note({ size, inline = false, className, ...rest }: NoteProps) {
  const classes = cx(noteClassName({ size }), className)
  return inline ? <span {...rest} className={classes} /> : <p {...rest} className={classes} />
}
