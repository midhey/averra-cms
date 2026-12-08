import type { ReactNode } from 'react'

/** Наклон «как листок»: на телефоне вдвое спокойнее, при prefers-reduced-motion не анимируется */
export type Tilt = 'none' | 'left' | 'right'

/** Пастельный оттенок стикера или папки — из темы (--sticker-1…5) */
export type StickerTone = 1 | 2 | 3 | 4 | 5

/** Номер уровня 1…6: цвет --level-N из темы. A1…C2 — данные курса, интерфейс знает только номер */
export type LevelIndex = 1 | 2 | 3 | 4 | 5 | 6

/** Номер уровня по позиции в списке (с нуля): седьмой уровень снова берёт цвет первого */
export function levelAt(position: number): LevelIndex {
  return ((((position % 6) + 6) % 6) + 1) as LevelIndex
}

/** Что получает ссылка карточки: подпись. Ссылка растягивается на всю карточку стилем компонента */
export type CardLinkProps = { children: ReactNode }

/** Ссылка карточки — Link роутера или <a>: `(props) => <LearnLink to="/vocab" {...props} />` */
export type CardLink = (props: CardLinkProps) => ReactNode

/** data-tilt для разметки: без наклона атрибута нет */
export const tiltAttribute = (tilt: Tilt) => (tilt === 'none' ? undefined : tilt)
