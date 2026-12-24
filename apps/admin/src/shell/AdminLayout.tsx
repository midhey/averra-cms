import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { messageOf } from '../errors'
import { currentSiteQuery, mailQuery, meQuery, queryKeys, siteQuery, statusQuery } from '../queries'
import {
  AppShell,
  NavGroup,
  NavGroups,
  NavLinkContent,
  NavList,
  NavStack,
  navLinkClassName,
  SidebarSection,
  SidebarUser,
} from '../ui/AppShell'
import { IconButton } from '../ui/Button'
import { StatusPill } from '../ui/StatusPill'
import styles from './Shell.module.scss'
import { SiteHeader } from './SiteHeader'
import {
  type DevSectionId,
  devSections,
  roleName,
  type SiteSectionId,
  sectionAt,
  seesInstallation,
  siteSectionGroups,
} from './sidebar-model'
import { useLogout } from './use-logout'

/**
 * Оболочка закрытых экранов (кроме редактора): боковая панель по концепту и экран справа.
 * Данные панели грузит загрузчик макета (router.tsx) и маршрут экрана — здесь они уже в кеше
 */
export function AdminLayout() {
  return (
    <AppShell sidebar={<AdminSidebar />}>
      <Outlet />
    </AppShell>
  )
}

const siteLinks = {
  overview: { to: '/', exact: true },
  pages: { to: '/pages', exact: false },
  theme: { to: '/theme', exact: false },
  header: { to: '/header', exact: false },
  media: { to: '/media', exact: false },
  leads: { to: '/leads', exact: false },
  cabinet: { to: '/cabinet', exact: true },
  'learn-overview': { to: '/learn/overview', exact: true },
  courses: { to: '/courses', exact: false },
  'learn-achievements': { to: '/learn/achievements', exact: true },
  'learn-audio': { to: '/learn/audio', exact: true },
  students: { to: '/students', exact: false },
  products: { to: '/products', exact: false },
  sales: { to: '/sales', exact: false },
  notifications: { to: '/notifications', exact: false },
  seo: { to: '/seo', exact: false },
  settings: { to: '/settings', exact: false },
} as const satisfies Record<SiteSectionId, { to: string; exact: boolean }>

const devLinks = {
  blocks: { to: '/blocks', exact: false },
  script: { to: '/script', exact: false },
  tokens: { to: '/tokens', exact: false },
} as const satisfies Record<DevSectionId, { to: string; exact: boolean }>

const installationLinks = {
  mail: { to: '/mail', exact: false },
  status: { to: '/status', exact: false },
} as const

/**
 * Одна установка — один сайт: сверху его название и домен, под ними разделы сайта, ниже —
 * «Разработка» для разработчика сайта. Сайт не загрузился (у участника нет к нему доступа) —
 * панель без него: экран сам скажет почему
 */
/**
 * Права участника приходят с сайтом: владелец сменил роль — меню должно поменяться при следующем
 * переходе (так обещает «Участники»). Панель при переходе не перемонтируется, и запрос сайта сам
 * не повторился бы — только при возврате фокуса в окно. Поэтому на смену адреса перечитываем сайт в
 * фоне: экран не ждёт ответа, меню обновится, когда он придёт
 */
function useRoleRefreshOnNavigation(siteId: string | undefined) {
  const queryClient = useQueryClient()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const last = useRef(pathname)
  useEffect(() => {
    // Перечитываем только при смене адреса: загрузка сайта и первая отрисовка — не переход
    if (last.current === pathname) return
    last.current = pathname
    if (siteId)
      void queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId), exact: true })
  }, [pathname, siteId, queryClient])
}

function AdminSidebar() {
  const { data: me } = useQuery(meQuery())
  const { data: installation } = useQuery({ ...currentSiteQuery(), retryOnMount: false })
  const site = useQuery({
    ...siteQuery(installation?.id ?? ''),
    enabled: installation !== undefined,
    retryOnMount: false,
  })
  useRoleRefreshOnNavigation(installation?.id)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  if (!me) return null
  const current = installation && site.data
  const dev = devSections(current || undefined, me.role)

  return (
    <>
      {installation && <SiteHeader name={installation.name} url={installation.url} />}
      <NavStack>
        {current && (
          <NavGroups label="Разделы сайта">
            {siteSectionGroups(current).map((group) => (
              <NavGroup
                key={group.title}
                title={group.title}
                current={sectionAt(pathname, group.sections, siteLinks)}
                badge={leadsBadge(group.sections.find(({ id }) => id === 'leads')?.badge)}
              >
                {group.sections.map((section) => (
                  <li key={section.id}>
                    <Link
                      to={siteLinks[section.id].to}
                      activeOptions={{ exact: siteLinks[section.id].exact }}
                      className={navLinkClassName}
                    >
                      <NavLinkContent
                        icon={section.icon}
                        label={section.label}
                        badge={leadsBadge(section.badge)}
                      />
                    </Link>
                  </li>
                ))}
              </NavGroup>
            ))}
          </NavGroups>
        )}

        {dev.length > 0 && (
          <NavGroups label="Разработка">
            <NavGroup title="Разработка" current={sectionAt(pathname, dev, devLinks)}>
              {dev.map((section) => (
                <li key={section.id}>
                  <Link to={devLinks[section.id].to} className={navLinkClassName}>
                    <NavLinkContent icon={section.icon} label={section.label} />
                  </Link>
                </li>
              ))}
            </NavGroup>
          </NavGroups>
        )}
      </NavStack>

      <SidebarSection bottom>
        {seesInstallation(me.role) && <InstallationLinks pathname={pathname} />}
        <NavList label="Вы">
          <li>
            <Link to="/profile" className={navLinkClassName}>
              <NavLinkContent icon="user" label="Профиль" />
            </Link>
          </li>
        </NavList>
        <UserBlock
          name={me.name}
          roleName={roleName(me.role, current ? current.access : undefined)}
        />
      </SidebarSection>
    </>
  )
}

const leadsBadge = (value: number | undefined) =>
  value === undefined ? undefined : { value, label: `новых: ${value}` }

/**
 * Почта и состояние установки: только у владельца, данные почты и состояния — загрузчик макета
 * (allSettled). Доступ для ИИ — в «Разработке»
 */
function InstallationLinks({ pathname }: { pathname: string }) {
  const mail = useQuery({ ...mailQuery(), retryOnMount: false })
  const status = useQuery({ ...statusQuery(), retryOnMount: false })
  const mailState = mail.data?.status.enabled
  return (
    <NavGroups label="Установка">
      <NavGroup
        title="Установка"
        current={sectionAt(pathname, [{ id: 'mail' }, { id: 'status' }], installationLinks)}
        attention={mailState === false || (status.data?.problems.length ?? 0) > 0}
      >
        <li>
          <Link to="/mail" className={navLinkClassName}>
            <NavLinkContent
              icon="mail"
              label="Почта"
              aside={
                mailState === undefined ? undefined : (
                  <StatusPill tone={mailState ? 'success' : 'danger'} appearance="dot">
                    {mailState ? 'работает' : 'выключена'}
                  </StatusPill>
                )
              }
            />
          </Link>
        </li>
        <li>
          <Link to="/status" className={navLinkClassName}>
            <NavLinkContent
              icon="status"
              label="Состояние"
              aside={status.data ? <VersionAside status={status.data} /> : undefined}
            />
          </Link>
        </li>
      </NavGroup>
    </NavGroups>
  )
}

/** Версия установки; если что-то требует внимания — точкой «внимание» и словами для диктора */
function VersionAside({ status }: { status: { version: string; problems: readonly unknown[] } }) {
  const version = <span className={styles.version}>{status.version}</span>
  if (status.problems.length === 0) return version
  return (
    <StatusPill tone="warning" appearance="dot">
      {version}
      <span className="visually-hidden">, требует внимания</span>
    </StatusPill>
  )
}

function UserBlock({ name, roleName }: { name: string; roleName: string }) {
  const logout = useLogout()
  return (
    <>
      <SidebarUser
        name={name}
        roleName={roleName}
        action={
          <IconButton
            label="Выйти"
            icon="logout"
            size="small"
            loading={logout.isPending}
            onClick={() => logout.mutate()}
          />
        }
      />
      {logout.isError && (
        <p role="alert" className={styles.sidebarError}>
          Не вышло выйти: {messageOf(logout.error)}
        </p>
      )}
    </>
  )
}
