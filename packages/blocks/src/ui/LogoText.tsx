import type { ReactNode } from 'react'
import styles from './LogoText.module.css'

/** Что получает ссылка логотипа: готовый вид и содержимое */
export type LogoLinkProps = {
  /** Название целиком: выделение внутри слова не должно разбивать имя ссылки на части */
  'aria-label': string
  className: string
  children: ReactNode
  'data-size': string
  'data-tone': string
}

type LogoTextProps = {
  /** Название целиком: «ValLex English» */
  text: string
  /** Часть названия курсивом цветом пометок: «Lex». Нет в тексте — выделения нет */
  highlight?: string | undefined
  /** small — шапка телефона, medium — шапка, large — знак на витрине и в подвале крупно */
  size?: 'small' | 'medium' | 'large' | undefined
  /** inverse — на тёмной подложке (подвал) */
  tone?: 'default' | 'inverse' | undefined
  /** Карандаш за последней буквой — как на доске «Логотип», вариант 6 */
  pencil?: boolean | undefined
  /** Ссылка на главную — Link роутера или <a> */
  link?: ((props: LogoLinkProps) => ReactNode) | undefined
  href?: string | undefined
  className?: string | undefined
}

/** Название с выделенной частью: «Val» <em>Lex</em> « English» */
function splitHighlight(text: string, highlight: string | undefined): ReactNode {
  const at = highlight ? text.indexOf(highlight) : -1
  if (!highlight || at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <em>{highlight}</em>
      {text.slice(at + highlight.length)}
    </>
  )
}

/**
 * Логотип текстом с росчерком: шрифт заголовков темы, выделенная часть курсивом, SVG-росчерк под
 * словом. Текст остаётся текстом — для любого сайта, без картинки и перевода шрифта в кривые
 */
export function LogoText({
  text,
  highlight,
  size = 'medium',
  tone = 'default',
  pencil = false,
  link,
  href,
  className,
}: LogoTextProps) {
  const children = (
    <>
      <span className={styles.label}>{splitHighlight(text, highlight)}</span>
      <svg aria-hidden="true" data-part="flourish" viewBox="0 0 300 20" preserveAspectRatio="none">
        <path
          d="M4 12C60 4 140 18 200 8s70 4 92 0"
          strokeWidth={4}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {pencil && (
        <svg aria-hidden="true" data-part="pencil" viewBox="0 0 24 24" strokeWidth={1.4}>
          <path d="M4 20l3-1 11-11-2-2L5 17l-1 3z" />
          <path d="M14 6l2-2 2 2-2 2" />
        </svg>
      )}
    </>
  )
  const look = {
    className: [styles.root, className].filter(Boolean).join(' '),
    'data-size': size,
    'data-tone': tone,
  }
  if (link) return link({ ...look, 'aria-label': text, children })
  if (href)
    return (
      <a href={href} aria-label={text} {...look}>
        {children}
      </a>
    )
  return <span {...look}>{children}</span>
}
