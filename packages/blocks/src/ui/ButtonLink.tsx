import type { BlockData } from '../types'
import { Button } from './Button'

type ButtonLinkProps = BlockData<'cta'>['button'] & {
  appearance?: 'filled' | 'outline'
  /** Кнопка на всю ширину карточки (тарифы) */
  wide?: boolean
}

/** Кнопка-ссылка из данных блока (подпись, адрес, «открывать в окне») — обёртка над Button */
export function ButtonLink({ label, href, window, appearance, wide }: ButtonLinkProps) {
  return (
    <Button
      href={href}
      appearance={appearance}
      wide={wide}
      // «Открывать в окне»: скрипт поведений откроет страницу по ссылке окном, если она — окно
      data-av-window={window ? '' : undefined}
    >
      {label}
    </Button>
  )
}
