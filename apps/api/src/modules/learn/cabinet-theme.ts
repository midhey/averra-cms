import {
  cabinetAchievements,
  footerContacts,
  headerUsesImage,
  type LearnCabinetTheme,
  MAIN_PAGE_SLUG,
  opensNewTab,
  readLearnAudioSettings,
  resolveSiteLink,
  socialLinks,
} from '@averra/schema'
import type { Db } from '../../db/client'
import type { sites } from '../../db/schema'
import { publishedHeader } from '../header/read'
import { readStoredSettings } from '../settings/read'
import { effectiveSiteUrl } from '../settings/repo'
import { sitesRepo } from '../sites/repo'
import { publishedTheme } from '../theme/read'
import { readLearnCabinetSettings } from './settings'
import { learnPolicyUrl } from './student-routes'

type Site = typeof sites.$inferSelect

const logoPath = (mediaId: string) => `/api/learn/app/logo/${mediaId}`

export async function learnSiteBrand(db: Db, site: Site) {
  const settings = readStoredSettings(site.settings)
  const cabinet = readLearnCabinetSettings(site.settings)
  const main = await sitesRepo(db).findPage(site.id, MAIN_PAGE_SLUG)
  const header = publishedHeader(site)
  const logo =
    header && !headerUsesImage(header.brand)
      ? null
      : (header?.logo ?? (main?.published ? settings.organization.logo : null))
  return {
    settings,
    main,
    logo,
    header,
    cabinet,
    brand: cabinet.logo
      ? {
          logoUrl: logoPath(cabinet.logo.light),
          inverseUrl: cabinet.logo.dark ? logoPath(cabinet.logo.dark) : null,
          imageOnly: true,
          text: site.name,
          mark: '',
        }
      : {
          logoUrl: logo ? logoPath(logo) : null,
          text: (header && header.brand !== 'image' && header.logoText) || site.name,
          mark: header?.brand === 'text' ? header.logoMark : '',
          ...(header?.brand === 'textFlourish' && {
            flourish: { highlight: header.logoHighlight },
          }),
        },
  }
}

export async function publicLearnTheme(
  db: Db,
  site: Site,
  siteUrl?: string,
  accountsEnabled = false,
  salesEnabled = false,
) {
  const { settings, main, brand, header, cabinet } = await learnSiteBrand(db, site)
  const { phone, email, address, socials } = footerContacts(settings.organization)
  const url = effectiveSiteUrl(settings, siteUrl)
  const button = header?.button
  const target =
    button?.page && url
      ? button.page === MAIN_PAGE_SLUG
        ? main
        : await sitesRepo(db).findPage(site.id, button.page)
      : undefined
  const buttonHref =
    button &&
    resolveSiteLink(
      button,
      target?.published
        ? [
            {
              slug: target.slug,
              blockIds: target.published.blocks.filter(({ hidden }) => !hidden).map(({ id }) => id),
              hiddenBlockIds: target.published.blocks
                .filter(({ hidden }) => hidden)
                .map(({ id }) => id),
            },
          ]
        : [],
    ).href
  return {
    name: site.name,
    brand,
    theme: publishedTheme(site),
    siteUrl: url,
    ...(button &&
      buttonHref && {
        siteButton: {
          label: button.mobileLabel || button.label,
          href: new URL(buttonHref, url ?? undefined).href,
          newTab: opensNewTab(button),
        },
      }),
    stickyHeader: header?.sticky ?? true,
    achievementIcons: cabinet.achievementIcons,
    achievements: cabinetAchievements(cabinet),
    ...(cabinet.home && { home: cabinet.home }),
    ...(cabinet.tutor && { tutor: cabinet.tutor }),
    ...(cabinet.progressImport && { progressImport: cabinet.progressImport }),
    contacts: main?.published
      ? { phone, email, address, socials: socialLinks([...new Set(socials)]) }
      : null,
    account: accountsEnabled ? { policyUrl: await learnPolicyUrl(db, site, siteUrl) } : null,
    ...(salesEnabled && { salesEnabled: true as const }),
    ...(readLearnAudioSettings(site.settings).enabled && { voiceEnabled: true as const }),
  } satisfies LearnCabinetTheme
}
