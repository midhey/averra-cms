import {
  LearnLevel,
  LearnPlacementSkill,
  learnPlacementPartLength,
  learnPlacementSkillLabels,
} from '@averra/schema'
import { type Column, DataTable } from '../ui/DataTable'
import { InlineAlert } from '../ui/InlineAlert'

type Row = {
  skill: (typeof LearnPlacementSkill.options)[number]
  total: number
  counts: Map<string, number>
}

const columns: Column<Row>[] = [
  { key: 'skill', header: 'Часть', cell: ({ skill }) => learnPlacementSkillLabels[skill] },
  ...LearnLevel.options.map((level) => ({
    key: level,
    header: level,
    cell: ({ counts }: Row) => counts.get(level) ?? 0,
    align: 'end' as const,
  })),
  { key: 'total', header: 'Всего', cell: ({ total }) => total, align: 'end' },
]

export function PlacementBankSummary({
  questions,
}: {
  questions: readonly Record<string, unknown>[]
}) {
  const rows: Row[] = LearnPlacementSkill.options.flatMap((skill) => {
    const part = questions.filter((question) => question.skill === skill)
    if (part.length === 0) return []
    const counts = new Map<string, number>()
    for (const { level } of part) {
      if (typeof level === 'string') counts.set(level, (counts.get(level) ?? 0) + 1)
    }
    return [{ skill, total: part.length, counts }]
  })
  if (rows.length === 0) return null

  return (
    <>
      <DataTable
        caption="Вопросы по частям и уровням"
        columns={columns}
        rows={rows}
        rowKey={({ skill }) => skill}
        showCaption
        compact
      />
      {rows.map(({ skill, total, counts }) => {
        const short = total < learnPlacementPartLength.min
        const noEasy = !counts.has('A1') && !counts.has('A2')
        if (!short && !noEasy) return null
        return (
          <InlineAlert key={skill} tone="warning" title={learnPlacementSkillLabels[skill]}>
            {short && `В части меньше ${learnPlacementPartLength.min} вопросов. `}
            {noEasy && 'Добавьте вопросы A1 или A2 для лёгкого начала.'}
          </InlineAlert>
        )
      })}
    </>
  )
}
