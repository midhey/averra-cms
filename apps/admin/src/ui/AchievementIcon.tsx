import { type LearnAchievementIcon, learnAchievementIcons } from '@averra/schema'

export function AchievementIcon({
  name,
  size = 24,
}: {
  name: LearnAchievementIcon
  size?: number
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={learnAchievementIcons[name].path} />
    </svg>
  )
}
