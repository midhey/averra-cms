import { Section } from '../ui/Section'
import styles from './note.module.css'

/**
 * Предпросмотр блока, который на сайте не вывелся бы: причина на его месте. Без неё пустой блок в
 * редакторе не найти и не выбрать щелчком. На сайте его нет
 */
export const BlockNote = ({ id, children }: { id: string; children: string }) => (
  <Section id={id}>
    <p className={styles.note}>{children}</p>
  </Section>
)
