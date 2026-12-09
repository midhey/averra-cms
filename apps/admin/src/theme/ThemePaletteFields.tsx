import { defaultThemePalette, LearnLevel, type ThemePalette } from '@averra/schema'
import type { FieldErrors } from '../forms/field-errors'
import { Button } from '../ui/Button'
import { Disclosure } from '../ui/Disclosure'
import { mutedClassName } from '../ui/Screen'
import { ColorRow } from './ThemeParts'

export function ThemePaletteFields({
  value,
  swatches = defaultThemePalette,
  errors,
  disabled,
  onChange,
}: {
  value: ThemePalette | undefined
  swatches: ThemePalette | undefined
  errors: FieldErrors
  disabled: boolean
  onChange: (value: ThemePalette | undefined, field?: string) => void
}) {
  const palette = value ?? defaultThemePalette
  return (
    <Disclosure summary="Палитра стикеров и уровней" variant="card">
      <p className={mutedClassName}>
        Стикеры и папки-счётчики, язычки уровней A1–C2 в кабинете. Скотч берёт цвет первого стикера.
      </p>
      {(['stickers', 'levels'] as const).flatMap((group) =>
        palette[group].map((color, index) => {
          const name = `palette.${group}.${index}`
          return (
            <ColorRow
              key={name}
              name={name}
              title={
                group === 'stickers'
                  ? `Стикер ${index + 1}`
                  : `Уровень ${LearnLevel.options[index]}`
              }
              value={color}
              swatch={swatches[group][index] ?? color}
              error={errors[name]}
              disabled={disabled}
              onChange={(value) => {
                const colors = palette[group].map((color, i) => (i === index ? value : color))
                onChange({ ...palette, [group]: colors }, name)
              }}
            />
          )
        }),
      )}
      <Button disabled={disabled || !value} onClick={() => onChange(undefined)}>
        Сбросить к умолчанию
      </Button>
    </Disclosure>
  )
}
