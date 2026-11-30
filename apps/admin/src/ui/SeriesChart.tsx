import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { Button } from './Button'
import { Card } from './Card'
import { type Column, DataTable } from './DataTable'
import { InlineAlert } from './InlineAlert'
import styles from './SeriesChart.module.scss'

export const chartEmptyMessage = 'Пока нет данных — появятся после первых учеников'

export type ChartPoint = {
  label: string
  axisLabel?: string
  value: number
  detail?: string
  marker?: string
}

type ChartProps = {
  title: string
  description?: string
  category?: string
  valueLabel: string
  points?: readonly ChartPoint[]
  formatValue?: (value: number) => string
  formatTick?: (value: number) => string
  max?: number
  showValues?: boolean
  loading?: boolean
  error?: string
  onRetry?: () => void
  emptyMessage?: string
}

const width = 640
const height = 210
const left = 78
const right = 16
const top = 22
const bottom = 26
const innerWidth = width - left - right
const innerHeight = height - top - bottom
const pointInset = `${(top / height) * 100}% ${(right / width) * 100}% ${(bottom / height) * 100}% ${(left / width) * 100}%`
const formatNumber = new Intl.NumberFormat('ru-RU').format

function scale(points: readonly ChartPoint[], max?: number) {
  if (max !== undefined) return { low: 0, high: max, ticks: [0, max / 2, max] }
  const values = points.map(({ value }) => value)
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const span = Math.max(high - low, 1)
  const stepBase = 10 ** Math.floor(Math.log10(span / 3))
  const step = Math.max(1, stepBase * ([1, 2, 5, 10].find((n) => n * stepBase >= span / 3) ?? 10))
  const start = Math.floor(low / step)
  const end = Math.ceil((high || (low === 0 ? 1 : 0)) / step)
  return {
    low: start * step,
    high: end * step,
    ticks: Array.from({ length: end - start + 1 }, (_, index) => (start + index) * step),
  }
}

type PlotProps = Pick<ChartProps, 'formatTick' | 'max' | 'showValues'> & {
  points: readonly ChartPoint[]
  kind: 'bar' | 'line'
  format: (value: number) => string
}

function Plot({ points, kind, format, formatTick = format, max, showValues }: PlotProps) {
  const [focused, setFocused] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [tabStop, setTabStop] = useState(0)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const tooltipId = useId()
  const index = hovered ?? focused
  const active = index === null ? undefined : points[index]
  const { low, high, ticks } = scale(points, max)
  const slot = innerWidth / points.length
  const x = (index: number) => left + (index + 0.5) * slot
  const y = (value: number) => top + ((high - value) / (high - low)) * innerHeight
  const baseline = y(0)
  const barWidth = Math.min(slot * 0.68, 48)
  const stride = Math.ceil(points.length / 7)
  const line = points.map(({ value }, index) => `${x(index)},${y(value)}`).join(' ')

  function move(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    const last = points.length - 1
    switch (event.key) {
      case 'ArrowLeft':
        buttons.current[Math.max(0, from - 1)]?.focus()
        break
      case 'ArrowRight':
        buttons.current[Math.min(last, from + 1)]?.focus()
        break
      case 'Home':
        buttons.current[0]?.focus()
        break
      case 'End':
        buttons.current[last]?.focus()
        break
      case 'Escape':
        setFocused(null)
        break
      default:
        return
    }
    setHovered(null)
    event.preventDefault()
  }

  return (
    <>
      <div className={styles.scroller}>
        <div className={styles.plot}>
          <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  className={tick === 0 ? styles.axis : styles.grid}
                  x1={left}
                  x2={width - right}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text className={styles.tick} x={left - 8} y={y(tick) + 4} textAnchor="end">
                  {formatTick(tick)}
                </text>
              </g>
            ))}
            {kind === 'line' && <polyline className={styles.line} points={line} />}
            {points.map((point, i) => {
              const position = x(i)
              const level = y(point.value)
              const label =
                i === points.length - 1 || (i % stride === 0 && i <= points.length - stride)
              return (
                <g key={point.label} data-active={i === index || undefined}>
                  {point.marker && (
                    <line
                      className={styles.marker}
                      x1={position}
                      x2={position}
                      y1={top}
                      y2={height - bottom}
                    />
                  )}
                  {kind === 'bar' ? (
                    <rect
                      className={styles.bar}
                      x={position - barWidth / 2}
                      y={Math.min(level, baseline)}
                      width={barWidth}
                      height={Math.max(Math.abs(level - baseline), 1)}
                      rx={2}
                    />
                  ) : (
                    <circle
                      className={styles.point}
                      cx={position}
                      cy={level}
                      r={i === index ? 5 : 3}
                    />
                  )}
                  {showValues && (
                    <text className={styles.value} x={position} y={level - 7} textAnchor="middle">
                      {format(point.value)}
                    </text>
                  )}
                  {label && (
                    <text className={styles.tick} x={position} y={height - 7} textAnchor="middle">
                      {point.axisLabel ?? point.label}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
          <div className={styles.slots} style={{ inset: pointInset }}>
            {points.map((point, i) => (
              <button
                key={point.label}
                ref={(button) => {
                  buttons.current[i] = button
                }}
                type="button"
                className={styles.slot}
                aria-label={[point.label, format(point.value), point.detail, point.marker]
                  .filter(Boolean)
                  .join('. ')}
                aria-describedby={i === index ? tooltipId : undefined}
                tabIndex={i === Math.min(tabStop, points.length - 1) ? 0 : -1}
                onPointerEnter={() => setHovered(i)}
                onPointerLeave={() => setHovered(null)}
                onFocus={() => {
                  setFocused(i)
                  setTabStop(i)
                }}
                onBlur={() => setFocused(null)}
                onClick={() => setFocused(i)}
                onKeyDown={(event) => move(event, i)}
              />
            ))}
          </div>
        </div>
      </div>
      <div className={styles.annotation}>
        {active && (
          <div id={tooltipId} className={styles.tooltip} role="tooltip">
            <strong>{active.label}</strong>
            <span>
              {[format(active.value), active.detail, active.marker].filter(Boolean).join(' · ')}
            </span>
          </div>
        )}
      </div>
    </>
  )
}

function SeriesChart({
  title,
  description,
  category = 'Период',
  valueLabel,
  points = [],
  formatValue = formatNumber,
  loading,
  error,
  onRetry,
  emptyMessage = chartEmptyMessage,
  kind,
  ...plot
}: ChartProps & { kind: PlotProps['kind'] }) {
  const id = useId()
  const [table, setTable] = useState(false)
  const ready = !loading && !error && points.length > 0
  const columns: Column<ChartPoint>[] = [
    { key: 'label', header: category, cell: ({ label }) => label },
    { key: 'value', header: valueLabel, align: 'end', cell: ({ value }) => formatValue(value) },
  ]
  if (points.some(({ detail, marker }) => detail || marker)) {
    columns.push({
      key: 'detail',
      header: 'Подробности',
      cell: (point) => [point.detail, point.marker].filter(Boolean).join(' · '),
    })
  }
  const marked = points.find(({ marker }) => marker)
  return (
    <Card as="section" aria-labelledby={id} className={styles.card}>
      <header className={styles.header}>
        <div>
          <h2 id={id}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {ready && (
          <Button
            size="small"
            variant="ghost"
            aria-pressed={table}
            onClick={() => setTable(!table)}
          >
            Таблицей
          </Button>
        )}
      </header>
      {loading ? (
        <p className={styles.empty} role="status">
          Загружаем данные…
        </p>
      ) : error ? (
        <InlineAlert
          tone="danger"
          title="Не удалось загрузить данные"
          action={
            onRetry && (
              <Button size="small" onClick={onRetry}>
                Повторить
              </Button>
            )
          }
        >
          {error}
        </InlineAlert>
      ) : !ready ? (
        <p className={styles.empty}>{emptyMessage}</p>
      ) : table ? (
        <DataTable
          caption={title}
          columns={columns}
          rows={points}
          rowKey={(point) => point.label}
          compact
          minWidth="17rem"
        />
      ) : (
        <>
          <Plot kind={kind} points={points} format={formatValue} {...plot} />
          {marked && (
            <p className={styles.legend}>
              {marked.marker} · {marked.label}
            </p>
          )}
        </>
      )}
    </Card>
  )
}

export const BarChart = (props: ChartProps) => <SeriesChart kind="bar" {...props} />
export const LineChart = (props: ChartProps) => <SeriesChart kind="line" {...props} />
