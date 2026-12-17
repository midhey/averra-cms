import {
  type LearnCabinetNavItem,
  type LearnCabinetTheme,
  learnCabinetNav,
  learnCabinetNavLabel,
  learnSiteLinkLabel,
} from '@averra/schema'
import { useMatchRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Avatar } from '../ui/Avatar'
import { type BurgerItem, type BurgerLinkProps, BurgerMenu } from '../ui/BurgerMenu'
import { buttonClassName } from '../ui/Button'
import { cx } from '../ui/cx'
import { Icon } from '../ui/Icon'
import { LogoText } from '../ui/LogoText'
import { SkeletonBar } from '../ui/Skeleton'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import type { LearnRouter } from './router'

export function LearnBrand({
  site,
  small = false,
  inverse = false,
}: {
  site: LearnCabinetTheme
  small?: boolean
  inverse?: boolean
}) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const { brand } = site
  const text = brand?.text ?? site.name
  if (brand?.flourish && !brand.imageOnly) {
    return (
      <LogoText
        text={text}
        highlight={brand.flourish.highlight}
        tone={inverse ? 'inverse' : 'default'}
        size={small ? 'small' : 'medium'}
        link={(props) => <LearnLink to="/" {...props} />}
      />
    )
  }
  const url = brand?.imageOnly && inverse ? brand.inverseUrl : brand?.logoUrl
  const image = url && url !== failedUrl ? url : undefined
  return (
    <LearnLink to="/" className={styles.brand} aria-label={text}>
      {image && (
        <img
          className={cx(styles.brandImage, brand?.imageOnly && styles.brandImageOnly)}
          src={image}
          alt={brand?.imageOnly ? text : ''}
          onError={() => setFailedUrl(image)}
        />
      )}
      {(!brand?.imageOnly || !image) && <span className={styles.brandName}>{text}</span>}
    </LearnLink>
  )
}

/** Разделы, которые ведут внутрь кабинета (справочник — отдельная серверная страница) */
type CabinetPath = Exclude<LearnCabinetNavItem, { section: 'reference' }>['path']

type LearnHeaderProps = {
  site?: LearnCabinetTheme | undefined
  loading: boolean
  authPage: boolean
  studentName?: string | undefined
  hasVocabulary: boolean
  reference?: string | undefined
}

export function LearnHeader({
  site,
  loading,
  authPage,
  studentName,
  hasVocabulary,
  reference,
}: LearnHeaderProps) {
  const narrow = useMediaQuery(NARROW_SCREEN)
  const match = useMatchRoute<LearnRouter>()
  const catalog = match({ to: '/courses' })
  const course = match({ to: '/courses/$slug', fuzzy: true })
  // Пункты, порядок и подписи — общие со справочником (@averra/schema, learnCabinetNav)
  const sections = learnCabinetNav({ vocabulary: hasVocabulary, reference: Boolean(reference) })
  const current: Record<CabinetPath, BurgerLinkProps['aria-current']> = {
    '/': match({ to: '/' }) ? 'page' : undefined,
    '/courses': catalog ? 'page' : course ? 'location' : undefined,
    '/vocab': match({ to: '/vocab' }) ? 'page' : undefined,
    '/progress': match({ to: '/progress' }) ? 'page' : undefined,
  }
  const navLabel = learnCabinetNavLabel
  const menuItems: BurgerItem[] = sections.map((item) =>
    item.section === 'reference'
      ? { label: item.label, href: reference ?? item.path }
      : {
          label: item.label,
          current: current[item.path],
          link: (props) => <LearnLink to={item.path} activeOptions={{ exact: true }} {...props} />,
        },
  )
  const siteUrl = site?.siteUrl
  if (siteUrl)
    menuItems.push({
      label: learnSiteLinkLabel,
      link: ({ children, ...props }) => (
        <a href={siteUrl} {...props}>
          {/* Стрелка сразу за подписью, как на макете меню */}
          <span>
            {children} <span aria-hidden="true">↗</span>
          </span>
        </a>
      ),
    })

  const logo = site ? (
    <LearnBrand key={site.brand?.logoUrl ?? ''} site={site} small={narrow} />
  ) : (
    loading && <SkeletonBar shape="control" width="short" />
  )
  const account = studentName ? (
    <LearnLink
      to="/profile"
      className={cx(
        buttonClassName({ variant: narrow ? 'secondary' : 'quiet' }),
        styles.accountAction,
      )}
    >
      <Avatar name={studentName} tone="brand" /> <span title={studentName}>{studentName}</span>
    </LearnLink>
  ) : (
    site?.account && (
      <LearnLink to="/login" className={buttonClassName({ variant: 'secondary' })}>
        {narrow ? (
          <>
            <Icon name="log-in" /> Войти в кабинет
          </>
        ) : (
          'Войти'
        )}
      </LearnLink>
    )
  )
  const button = site?.siteButton

  return (
    <header className={styles.header} data-sticky={site?.stickyHeader !== false || undefined}>
      {narrow && !authPage ? (
        <BurgerMenu
          logo={logo}
          label={navLabel}
          items={menuItems}
          actions={
            account || button ? (
              <>
                {account}
                {button && (
                  <a
                    className={buttonClassName({ variant: 'primary' })}
                    href={button.href}
                    target={button.newTab ? '_blank' : undefined}
                    rel={button.newTab ? 'noopener noreferrer' : undefined}
                  >
                    {button.label} <Icon name="arrow-right" />
                  </a>
                )}
              </>
            ) : undefined
          }
        />
      ) : (
        <div className={styles.headerInner}>
          {logo}
          {!authPage && (
            <>
              <nav className={styles.nav} aria-label={navLabel}>
                {sections.map((item) =>
                  item.section === 'reference' ? (
                    <a
                      key={item.section}
                      href={reference ?? item.path}
                      className={buttonClassName({ variant: 'quiet', size: 'small' })}
                    >
                      {item.label}
                    </a>
                  ) : (
                    <LearnLink
                      key={item.section}
                      to={item.path}
                      activeOptions={{ exact: true }}
                      aria-current={current[item.path]}
                      className={buttonClassName({ variant: 'quiet', size: 'small' })}
                    >
                      {item.label}
                    </LearnLink>
                  ),
                )}
              </nav>
              {account}
            </>
          )}
        </div>
      )}
    </header>
  )
}
