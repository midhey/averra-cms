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

export async function learnSiteBrand(db: Db, site: Site) {
  const settings = readStoredSettings(site.settings)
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
    brand: {
      logoUrl: logo ? `/api/learn/app/logo/${logo}` : null,
      text: (header && header.brand !== 'image' && header.logoText) || site.name,
      mark: header?.brand === 'text' ? header.logoMark : '',
      ...(header?.brand === 'textFlourish' && { flourish: { highlight: header.logoHighlight } }),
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
  const { settings, main, brand, header } = await learnSiteBrand(db, site)
  const cabinet = readLearnCabinetSettings(site.settings)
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
    contacts: main?.published
      ? { phone, email, address, socials: socialLinks([...new Set(socials)]) }
      : null,
    account: accountsEnabled ? { policyUrl: learnPolicyUrl(site, siteUrl) } : null,
    ...(salesEnabled && { salesEnabled: true as const }),
    ...(readLearnAudioSettings(site.settings).enabled && { voiceEnabled: true as const }),
  } satisfies LearnCabinetTheme
}
