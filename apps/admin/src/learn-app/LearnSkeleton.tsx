import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import styles from './learn.module.scss'

export type LearnPendingView = 'course' | 'lesson' | 'placement' | 'certificate'

function PendingGrid({ kind }: { kind: 'course' | 'unit' }) {
  return (
    <div className={kind === 'unit' ? styles.unitGrid : styles.courseGrid} aria-hidden="true">
      {['first', 'second'].map((card) => (
        <div key={card} className={kind === 'unit' ? styles.unit : styles.courseCard}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar />
          {kind === 'unit' && <SkeletonBar shape="control" />}
          <SkeletonBar shape="control" />
          <SkeletonBar width="medium" />
          {kind === 'course' && <SkeletonBar shape="control" width="short" />}
        </div>
      ))}
    </div>
  )
}

export function CatalogSkeleton() {
  return (
    <Skeleton className={styles.home} label="Загружаем список курсов">
      <div className={styles.homeHero}>
        <div className={styles.heroCopy}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar width="medium" />
          <SkeletonBar shape="control" width="short" />
        </div>
        <SampleSkeleton />
      </div>
      <div className={styles.courseCards}>
        <SkeletonBar shape="heading" width="short" />
        <PendingGrid kind="course" />
      </div>
      <div className={styles.quickLinks}>
        <SkeletonBar shape="card" />
        <SkeletonBar shape="card" />
      </div>
    </Skeleton>
  )
}

export function SampleSkeleton() {
  return (
    <div className={styles.sample} aria-hidden="true">
      <SkeletonBar width="short" />
      <SkeletonBar shape="heading" />
      <SkeletonBar width="medium" />
    </div>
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
        <div className={styles.courseHero}>
          <div className={styles.heroCopy}>
            <SkeletonBar width="short" />
            <SkeletonBar shape="heading" width="medium" />
            <SkeletonBar width="medium" />
            <SkeletonBar width="medium" />
          </div>
          <SkeletonBar shape="control" width="short" />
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
        <PendingGrid kind="unit" />
      </Skeleton>
    )
  if (view === 'lesson')
    return (
      <Skeleton className={styles.lesson} label={pendingLabels.lesson}>
        <div className={styles.lessonTop}>
          <SkeletonBar shape="control" width="short" />
          <SkeletonBar width="medium" />
        </div>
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
  return (
    <Skeleton className={`${styles.hero} ${styles.placementFlow}`} label={pendingLabels[view]}>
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
