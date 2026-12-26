import type { AnchorHTMLAttributes, ReactNode } from 'react'
import styles from './TextLink.module.css'

type TextLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'className' | 'children'> & {
  href: string
  children: ReactNode
}

/** Отдельная ссылка сайта (не в строке текста): «Всё портфолио», ссылка в поле записи */
export const TextLink = ({ children, ...rest }: TextLinkProps) => (
  <a className={styles.link} {...rest}>
    {children}
  </a>
)
