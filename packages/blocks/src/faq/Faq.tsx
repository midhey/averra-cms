import { splitParagraphs } from '@averra/schema'
import type { BlockComponentProps } from '../types'
import { Accordion } from '../ui/Accordion'
import { Section } from '../ui/Section'
import styles from './Faq.module.css'

/**
 * Вопросы и ответы на мастере Accordion (details и summary): раскрываются без JavaScript, с
 * клавиатуры и для диктора. Заголовка внутри summary нет: у роли «кнопка» он бы потерялся
 */
export function Faq({ id, data, headingLevel }: BlockComponentProps<'faq'>) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2'
  return (
    <Section id={id} tone="muted">
      <div className={styles.faq}>
        {data.title && <Heading className={styles.title}>{data.title}</Heading>}
        <div>
          {data.items.map((item, index) => (
            // У вопросов нет id. Ключ по индексу здесь безопасен: список рендерится статично
            <Accordion
              key={index}
              className={styles.item}
              summaryClassName={styles.question}
              summary={item.question}
              open={data.openFirst && index === 0}
              // Плавное раскрытие — скрипт поведений; без него обычный <details>
              data-av-details={data.smooth ? '' : undefined}
            >
              <div className={styles.answer}>
                {splitParagraphs(item.answer).map((paragraph, paragraphIndex) => (
                  <p key={paragraphIndex}>{paragraph}</p>
                ))}
              </div>
            </Accordion>
          ))}
        </div>
      </div>
    </Section>
  )
}
