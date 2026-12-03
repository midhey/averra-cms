/**
 * Значки достижений кабинета: линии на сетке 24×24, цвет от текста. Набор общий, чтобы потом
 * админка выбирала значок по имени, а не загружала картинки.
 */
export const achievementIcons = {
  target:
    'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M12 11.5v1',
  flag: 'M5 21V4M5 4h12l-2.5 4L17 12H5',
  books: 'M4 20V5h5v15zM9 20V4h5v16zM14.5 5.5l4-1 3 14.5-4 1z',
  flame: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14.5h.01M12 14.5h.01M16 14.5h.01M8 17.5h.01',
  star: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  book: 'M3 5h6a3 3 0 0 1 3 2 3 3 0 0 1 3-2h6v13h-6a3 3 0 0 0-3 2 3 3 0 0 0-3-2H3zM12 7v13',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  trophy: 'M8 21h8M12 16v5M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
} as const

export type AchievementIcon = keyof typeof achievementIcons

export function AchievementIconSvg({ name, size = 24 }: { name: AchievementIcon; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={achievementIcons[name]} />
    </svg>
  )
}
