import type { ComponentPropsWithRef } from 'react'
import { cx } from './cx'
import { type StickerTone, type Tilt, tiltAttribute } from './notebook'
import styles from './Sticker.module.scss'

type StickerProps = ComponentPropsWithRef<'div'> & {
  /** Пастельный оттенок темы 1…5 */
  tone?: StickerTone | undefined
  /** hand — рукописный шрифт темы («Small steps, big opportunities ♡»), body — обычный */
  font?: 'hand' | 'body' | undefined
  /** Зубчатый низ — «оторван от блока» */
  torn?: boolean | undefined
  tilt?: Tilt | undefined
  as?: 'div' | 'aside' | undefined
}

/**
 * Стикер: пастельный листок с тенью и наклоном, зубчатый низ по желанию. Скотч — дочерний
 * `Tape`. Чисто украшающий стикер помечайте `aria-hidden`
 */
export function Sticker({
  tone = 1,
  font = 'hand',
  torn = false,
  tilt = 'left',
  as: Element = 'div',
  className,
  ...rest
}: StickerProps) {
  return (
    <Element
      {...rest}
      className={cx(styles.root, className)}
      data-tone={tone}
      data-font={font}
      data-torn={torn ? '' : undefined}
      data-tilt={tiltAttribute(tilt)}
    />
  )
}
