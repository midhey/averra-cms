import { LearnAchievementIcon, learnAchievementIcons } from '@averra/schema'
import { AchievementIcon } from './AchievementIcon'
import { SegmentedControl } from './SegmentedControl'

const options = LearnAchievementIcon.options.map((value) => ({
  value,
  label: learnAchievementIcons[value].label,
  thumbnail: <AchievementIcon name={value} />,
}))

type Props = {
  legend: string
  value: LearnAchievementIcon | undefined
  onChange: (value: LearnAchievementIcon) => void
  hideLegend?: boolean
  disabled?: boolean
  'aria-describedby'?: string
}

export function AchievementIconPicker(props: Props) {
  return <SegmentedControl {...props} appearance="icons" options={options} />
}
