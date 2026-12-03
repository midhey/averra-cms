import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import styles from './learn.module.scss'
import placement from './placement.module.scss'
import page from './student.module.scss'

export type LearnPendingView = 'course' | 'lesson' | 'placement' | 'certificate'

function PendingUnits() {
  return (
    <div className={styles.unitList} aria-hidden="true">
      {['first', 'second'].map((card) => (
        <div key={card} className={styles.unit}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar />
          <SkeletonBar shape="control" />
          <SkeletonBar shape="control" />
          <SkeletonBar width="medium" />
        </div>
      ))}
    </div>
  )
}

export function CatalogSkeleton() {
  return (
    <Skeleton className={styles.home} label="Загружаем список курсов">
      <div className={page.head}>
        <SkeletonBar width="short" />
        <SkeletonBar shape="heading" width="medium" />
      </div>
      <div className={styles.resume} aria-hidden="true">
        <div className={styles.resumeMain}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar />
          <SkeletonBar width="medium" />
          <SkeletonBar shape="control" width="short" />
        </div>
        <div className={styles.resumeLessons}>
          <SkeletonBar shape="control" />
          <SkeletonBar shape="control" />
          <SkeletonBar shape="control" />
        </div>
      </div>
      <div className={page.section} aria-hidden="true">
        <SkeletonBar shape="heading" width="short" />
        <div className={styles.courseGrid}>
          {['first', 'second', 'third'].map((card) => (
            <div key={card} className={styles.courseCard}>
              <div className={styles.courseCover}>
                <div className={styles.courseLevel}>
                  <SkeletonBar shape="heading" width="short" />
                </div>
              </div>
              <div className={styles.courseBody}>
                <SkeletonBar shape="heading" width="medium" />
                <SkeletonBar />
                <SkeletonBar shape="control" width="short" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Skeleton>
  )
}

const pendingLabels = {
  course: 'Загружаем программу курса',
  lesson: 'Загружаем урок',
  placement: 'Загружаем тест уровня',
  certificate: 'Загружаем данные сертификата',
} satisfies Record<LearnPendingView, string>

export function LearnSkeleton({ view }: { view: LearnPendingView }) {
  if (view === 'course')
    return (
      <Skeleton className={styles.stack} label={pendingLabels.course}>
        <div className={styles.crumb}>
          <SkeletonBar shape="control" width="short" />
        </div>
        <div className={styles.resume} aria-hidden="true">
          <div className={styles.resumeMain}>
            <SkeletonBar width="short" />
            <SkeletonBar shape="heading" width="medium" />
            <SkeletonBar width="medium" />
            <SkeletonBar shape="control" width="short" />
          </div>
          <div className={styles.resumeLessons}>
            <SkeletonBar shape="control" />
            <SkeletonBar shape="control" />
          </div>
        </div>
        <div className={styles.row}>
          <SkeletonBar shape="control" width="short" />
          <SkeletonBar shape="control" width="short" />
        </div>
        <div className={styles.levelCard}>
          <SkeletonBar shape="control" width="short" />
          <div className={styles.levelInfo}>
            <SkeletonBar shape="heading" width="medium" />
            <SkeletonBar width="medium" />
            <SkeletonBar width="medium" />
          </div>
        </div>
        <PendingUnits />
      </Skeleton>
    )
  if (view === 'lesson')
    return (
      <Skeleton className={styles.stack} label={pendingLabels.lesson}>
        <div className={styles.hero}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar width="medium" />
        </div>
        <div className={styles.panel}>
          <SkeletonBar shape="heading" width="short" />
          <SkeletonBar />
          <SkeletonBar width="medium" />
          <SkeletonBar shape="card" />
        </div>
      </Skeleton>
    )
  if (view === 'placement')
    return (
      <Skeleton className={placement.intro} label={pendingLabels.placement}>
        <div className={placement.introLead}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar />
          <SkeletonBar width="medium" />
          <SkeletonBar shape="control" width="short" />
        </div>
        <div className={page.card}>
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar />
          <SkeletonBar />
          <SkeletonBar />
        </div>
      </Skeleton>
    )
  return (
    <Skeleton className={`${styles.hero} ${styles.certificatePending}`} label={pendingLabels[view]}>
      <SkeletonBar shape="heading" width="medium" />
      <SkeletonBar width="short" />
      <SkeletonBar width="medium" />
      <SkeletonBar />
      <SkeletonBar shape="control" width="short" />
    </Skeleton>
  )
}

export function StudentDataSkeleton({ view }: { view: 'progress' | 'vocab' }) {
  const progress = view === 'progress'
  return (
    <Skeleton
      className={styles.stack}
      label={progress ? 'Загружаем прогресс' : 'Загружаем словарь'}
    >
      <div className={styles.hero}>
        <SkeletonBar shape="heading" width="medium" />
        {!progress && <SkeletonBar width="medium" />}
        <div className={styles.stats}>
          {(progress ? ['total', 'passed', 'current', 'best'] : ['all', 'due', 'learned']).map(
            (stat) => (
              <div className={styles.field} key={stat}>
                <SkeletonBar width="short" />
                <SkeletonBar width="short" />
              </div>
            ),
          )}
        </div>
        {!progress && <SkeletonBar shape="control" width="short" />}
      </div>
      <div className={styles.panel}>
        <SkeletonBar shape="heading" width="medium" />
        {progress ? (
          <SkeletonBar width="medium" />
        ) : (
          <div className={styles.fields}>
            <SkeletonBar shape="control" />
            <SkeletonBar shape="control" />
          </div>
        )}
        <SkeletonBar shape="control" width="short" />
      </div>
    </Skeleton>
  )
}
