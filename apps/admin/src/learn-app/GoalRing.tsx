import { cx } from '../ui/cx'
import page from './student.module.scss'

export function GoalRing({
  done,
  goal,
  className,
}: {
  done: number
  goal: number
  className?: string
}) {
  const radius = 54
  const length = 2 * Math.PI * radius
  const share = Math.min(done / Math.max(1, goal), 1)
  return (
    <svg
      className={cx(page.ring, className)}
      viewBox="0 0 132 132"
      role="img"
      aria-label={`Опыт за сегодня: ${done} из ${goal} XP`}
    >
      <circle className={page.ringTrack} cx="66" cy="66" r={radius} />
      {done > 0 && (
        <circle
          className={page.ringValue}
          cx="66"
          cy="66"
          r={radius}
          strokeDasharray={`${share * length} ${length}`}
          transform="rotate(-90 66 66)"
        />
      )}
      <text x="66" y="68" textAnchor="middle" className={page.ringNumber}>
        {done}
      </text>
      <text x="66" y="90" textAnchor="middle" className={page.ringCaption}>
        из {goal} XP
      </text>
    </svg>
  )
}
