import { LearnLevel } from '@averra/schema'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { LevelTag } from '../ui/LevelTag'
import { levelAt } from '../ui/notebook'
import { PaperSheet } from '../ui/PaperSheet'
import { Stamp } from '../ui/Stamp'
import { StatusPill } from '../ui/StatusPill'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import styles from './HomePage.module.scss'

/** Иллюстрация учебного листа в приветствии. */
export function HomeCollage({
  level,
}: {
  level?: (typeof LearnLevel.options)[number] | undefined
}) {
  return (
    <figure className={styles.collage} aria-hidden="true">
      <HandNote arrow="wave" size="large" className={styles.collageWave} />
      <PaperSheet
        className={styles.collageSheet}
        title="Пример задания"
        titleAside={
          level && <LevelTag level={levelAt(LearnLevel.options.indexOf(level))}>{level}</LevelTag>
        }
        tilt="left"
      >
        <Tape />
        <p className={styles.collagePrompt}>
          Каждый шаг — к{' '}
          <span className={styles.collageGap}>
            <HandNote as="span" size="large">
              цели
            </HandNote>
            .
          </span>
        </p>
        <div className={styles.collageAnswers}>
          <StatusPill appearance="label" tone="success">
            цели <Icon name="check" size={16} />
          </StatusPill>
          <StatusPill appearance="label" tone="neutral">
            паузе
          </StatusPill>
          <StatusPill appearance="label" tone="neutral">
            отдыху
          </StatusPill>
        </div>
        <Stamp size="small" className={styles.collageStamp}>
          Верно
        </Stamp>
      </PaperSheet>
      <Sticker tone={2} torn tilt="right" className={styles.collageMood}>
        Шаг за шагом к цели ♡
      </Sticker>
      <Sticker className={styles.collageNote}>
        <Tape position="top-left" />
        Запишите то, что получилось
      </Sticker>
      <HandNote arrow="up-right" size="large" className={styles.collageArrow} />
    </figure>
  )
}
