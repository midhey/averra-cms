import { Link, type LinkComponentProps } from '@tanstack/react-router'
import type { LearnRouter } from './router'

// В этой сборке два роутера. Глобальная регистрация типов остаётся у админки.
export function LearnLink<const To extends string>(
  props: LinkComponentProps<'a', LearnRouter, string, To>,
) {
  return <Link<LearnRouter, string, To, string, '.'> {...props} />
}

export function tutorFormUrl(path?: string, siteUrl?: string | null) {
  return path && siteUrl ? new URL(path, siteUrl).href : undefined
}
