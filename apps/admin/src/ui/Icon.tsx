import type { ReactNode, SVGProps } from 'react'

/**
 * Один набор иконок админки: линии 1,4 px на сетке 18×18, цвет — от текста (`currentColor`).
 * Иконка всегда рядом с подписью или внутри кнопки с `aria-label`, поэтому сама скрыта от диктора
 */
const icons = {
  overview: (
    <>
      <rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1.2" />
      <rect x="10" y="2.5" width="5.5" height="5.5" rx="1.2" />
      <rect x="2.5" y="10" width="5.5" height="5.5" rx="1.2" />
      <rect x="10" y="10" width="5.5" height="5.5" rx="1.2" />
    </>
  ),
  pages: (
    <>
      <path d="M4 2.5h7l3 3v10H4z" />
      <path d="M6.5 9h5M6.5 12h5" />
    </>
  ),
  // Две строки списка: типы записей и сами записи
  records: <path d="M3 4.5h12v3.5H3zM3 10.5h12V14H3z" />,
  book: (
    <path d="M2.5 4C5 3 7 3.5 9 5c2-1.5 4-2 6.5-1v10c-2.5-1-4.5-.5-6.5 1-2-1.5-4-2-6.5-1zM9 5v10" />
  ),
  home: <path d="M2.5 8 9 2.5 15.5 8M4 7v8.5h3.5v-5h3v5H14V7" />,
  headphones: (
    <path d="M3 10V8a6 6 0 0 1 12 0v2M3 10h2.5v5H4a1 1 0 0 1-1-1zM15 10h-2.5v5H14a1 1 0 0 0 1-1z" />
  ),
  play: <path d="M6 3.5 14.5 9 6 14.5z" />,
  stop: <rect x="4.5" y="4.5" width="9" height="9" rx="1" />,
  lock: <path d="M5.5 8V6a3.5 3.5 0 0 1 7 0v2M4 8h10v7H4zM9 11v1" />,
  unlock: <path d="M5.5 8V6a3.5 3.5 0 0 1 6.7-1.4M4 8h10v7H4zM9 11v1" />,
  media: (
    <>
      <rect x="2.5" y="3.5" width="13" height="11" rx="1.5" />
      <path d="M2.5 12l3.5-3.5 3 3 2-2 4.5 4.5" />
      <circle cx="12" cy="7" r="1.2" />
    </>
  ),
  palette: (
    <>
      <path d="M9 2.5a6.5 6.5 0 1 0 0 13c.9 0 1.5-.6 1.5-1.4 0-.9-.8-1.3-.8-2.1 0-.8.6-1.4 1.5-1.4h1.8c1.5 0 2.5-1 2.5-2.6C15.5 5 12.6 2.5 9 2.5z" />
      <circle cx="5.8" cy="8.2" r="0.9" />
      <circle cx="8.3" cy="5.6" r="0.9" />
      <circle cx="11.6" cy="6.4" r="0.9" />
    </>
  ),
  // Окно страницы с полосой шапки сверху: раздел «Шапка и подвал»
  header: (
    <>
      <rect x="2.5" y="3" width="13" height="12" rx="1.5" />
      <path d="M2.5 6.5h13M5 4.75h3" />
    </>
  ),
  leads: (
    <>
      <path d="M4 3.5h10l1.5 6.5v4.5h-13V10z" />
      <path d="M2.5 10h3.5l1 2h4l1-2h3.5" />
    </>
  ),
  bell: (
    <>
      <path d="M4.5 12.5V8a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5H3z" />
      <path d="M7.5 15.5a1.5 1.5 0 0 0 3 0" />
    </>
  ),
  mail: (
    <>
      <rect x="2.5" y="3.5" width="13" height="11" rx="1.5" />
      <path d="M2.5 5.5l6.5 4.5 6.5-4.5" />
    </>
  ),
  phone: (
    <path d="M4 2.5h3l1.5 3.5-1.8 1.1a8 8 0 0 0 4.2 4.2L12 9.5l3.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5A12 12 0 0 1 2.5 4 1.5 1.5 0 0 1 4 2.5z" />
  ),
  send: <path d="M15.5 3 2.5 8.5l4.5 1.7L8.7 15l2.5-3 3.6 3zM7 10.2 15.5 3" />,
  settings: (
    <>
      <circle cx="9" cy="9" r="2.5" />
      <path d="M9 2v2M9 14v2M2 9h2M14 9h2M4 4l1.4 1.4M12.6 12.6L14 14M4 14l1.4-1.4M12.6 5.4L14 4" />
    </>
  ),
  status: <path d="M2 9h3l2-5 4 10 2-5h3" />,
  'chevron-down': <path d="M5 7l4 4 4-4" />,
  'chevron-left': <path d="M11 4L6 9l5 5" />,
  'chevron-right': <path d="M7 4l5 5-5 5" />,
  'arrow-right': <path d="M3.5 9h11M10 4.5L14.5 9 10 13.5" />,
  'log-in': <path d="M10 3.5h4.5v11H10M2.5 9h8m-3-3 3 3-3 3" />,
  'arrow-up': <path d="M9 14.5v-11M4.5 8L9 3.5 13.5 8" />,
  'arrow-down': <path d="M9 3.5v11M4.5 10L9 14.5 13.5 10" />,
  'expand-width': <path d="M2.5 4v10m13-10v10M5 9h8M7.5 6.5 5 9l2.5 2.5m3-5L13 9l-2.5 2.5" />,
  'collapse-width': <path d="M2.5 4v10m13-10v10M4 9h4m2 0h4M6 7l2 2-2 2m6-4-2 2 2 2" />,
  search: (
    <>
      <circle cx="8" cy="8" r="5" />
      <path d="M12 12l3.5 3.5" />
    </>
  ),
  drag: (
    <path d="M7 4.5h.01M11 4.5h.01M7 9h.01M11 9h.01M7 13.5h.01M11 13.5h.01" strokeWidth="2.2" />
  ),
  plus: <path d="M9 3.5v11M3.5 9h11" />,
  close: <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" />,
  menu: <path d="M3 5h12M3 9h12M3 13h12" />,
  more: <path d="M4 9h.01M9 9h.01M14 9h.01" strokeWidth="2.2" />,
  external: <path d="M10 3.5h4.5V8M14.5 3.5L8 10M12.5 10.5v4h-9v-9h4" />,
  check: <path d="M3.5 9.5l3.5 3.5 7.5-8" />,
  warning: (
    <>
      <path d="M9 2.5l7 12.5H2z" />
      <path d="M9 7v3.5M9 13h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="9" cy="9" r="6.5" />
      <path d="M9 8.5v4M9 5.5h.01" />
    </>
  ),
  // Угловые скобки кода: раздел «Свои блоки» — поля, шаблон и CSS
  blocks: <path d="M6.5 5L2.5 9l4 4M11.5 5l4 4-4 4M10 3.5l-2 11" />,
  script: (
    <path d="M4.5 2.5h6l3 3v10h-9zM10.5 2.5v3h3M7.5 9L6 10.5 7.5 12M10.5 9l1.5 1.5-1.5 1.5" />
  ),
  edit: <path d="M11.5 3.5l3 3L6 15H3v-3l8.5-8.5zM10 5l3 3" />,
  eye: (
    <>
      <path d="M1.5 9S4.2 4 9 4s7.5 5 7.5 5-2.7 5-7.5 5S1.5 9 1.5 9z" />
      <circle cx="9" cy="9" r="2.2" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M2 2l14 14" />
      <path d="M7.2 4.3A7.6 7.6 0 0 1 9 4c4.8 0 7.5 5 7.5 5a12 12 0 0 1-2.4 3M5 5.6C3 7 1.5 9 1.5 9S4.2 14 9 14c1 0 1.9-.2 2.7-.5" />
    </>
  ),
  trash: <path d="M3 5h12M7 5V3.5h4V5M4.5 5l.8 10h7.4l.8-10" />,
  download: <path d="M9 3v8.5M5.5 8l3.5 3.5L12.5 8M3.5 14.5h11" />,
  upload: <path d="M9 12V3.5M5.5 7L9 3.5 12.5 7M3.5 14.5h11" />,
  sync: <path d="M3 8a6 6 0 0 1 10.5-3M15 10a6 6 0 0 1-10.5 3M14 2.5V6h-3.5M4 15.5V12h3.5" />,
  history: (
    <>
      <path d="M3 9a6 6 0 1 0 1.8-4.3M3 3v3h3" />
      <path d="M9 6v3.5l2 1.5" />
    </>
  ),
  logout: <path d="M7 3.5H3.5v11H7M11 6l3 3-3 3M14 9H7" />,
  user: (
    <>
      <circle cx="9" cy="6.5" r="2.8" />
      <path d="M3.5 15.5c1-3 3-4.5 5.5-4.5s4.5 1.5 5.5 4.5" />
    </>
  ),
  // Ключ: раздел «Доступ для ИИ» (токены API)
  key: (
    <>
      <circle cx="6" cy="9" r="3.25" />
      <path d="M9.25 9h6.25M13 9v2.5M15.5 9v2" />
    </>
  ),
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof icons
export const iconNames = Object.keys(icons) as IconName[]

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  name: IconName
  /** Размер в пикселях; по умолчанию 18, как в концепте */
  size?: number
}

export function Icon({ name, size = 18, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {icons[name]}
    </svg>
  )
}
