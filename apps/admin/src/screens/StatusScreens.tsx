import { NO_SITE_ACCESS_CODE } from '@averra/schema'
import { type ErrorComponentProps, Link, useRouterState } from '@tanstack/react-router'
import { isSectionForbidden } from '../caught-error'
import { ApiRequestError, messageOf, screenErrorOf } from '../errors'
import { useLogout } from '../shell/use-logout'
import { Button, buttonClassName, Spinner } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { Skeleton, SkeletonBar, SkeletonLines } from '../ui/Skeleton'
import { usePageTitle } from '../ui/use-page-title'
import styles from './StatusScreens.module.scss'

/** Пока маршрут грузит данные: спокойная строка со спиннером (без движения при reduced-motion) */
export function PendingScreen() {
  return (
    <p className={styles.pending} role="status">
      <Spinner />
      Загружаю…
    </p>
  )
}

export function EditorPendingScreen() {
  return (
    <Screen layout="wide">
      <Skeleton className={styles.skeleton} label="Загружаем редактор и предпросмотр">
        <SkeletonBar shape="heading" width="medium" />
        <div className={styles.editorSkeleton}>
          <SkeletonBar shape="card" />
          <SkeletonBar shape="card" />
        </div>
      </Skeleton>
    </Screen>
  )
}

export function LearnPendingScreen() {
  return (
    <Screen layout="wide">
      <SkeletonLines label="Загружаем раздел обучения" />
    </Screen>
  )
}

const backHome = (
  <Link to="/" className={buttonClassName()}>
    К обзору сайта
  </Link>
)

/**
 * Нет доступа к сайту установки (участник другого сайта старой базы): обзор ответил бы той же
 * ошибкой, поэтому вместо «К обзору сайта» — выйти и войти под другим пользователем
 */
const isNoSiteAccess = (error: unknown) =>
  error instanceof ApiRequestError && error.code === NO_SITE_ACCESS_CODE

/**
 * Раздел закрыт для роли (403 «forbidden»): это не сбой, а ответ «вам сюда нельзя». Нет доступа к
 * сайту целиком (NO_SITE_ACCESS_CODE) — другой случай: там выход, а не возврат к обзору
 */
const isForbidden = isSectionForbidden

/**
 * Разделы по адресу: заголовок отказа называет раздел, куда не пустили. `who` — кому раздел
 * доступен, когда ответ API про другое (уведомления закрыты тем же правом, что и заявки)
 */
const sections: { prefix: string; title: string; who?: string }[] = [
  {
    prefix: '/notifications',
    title: 'Уведомления',
    who: 'Уведомления настраивают владелец и администратор сайта',
  },
  // Раньше /seo: у Cookie свой раздел и свои слова, а не «SEO и аналитика»
  {
    prefix: '/seo/cookies',
    title: 'Cookie и согласие',
    who: 'Cookie и согласие настраивают владелец и администратор сайта',
  },
  { prefix: '/seo', title: 'SEO и аналитика' },
  { prefix: '/settings', title: 'Настройки' },
  { prefix: '/mail', title: 'Почта' },
  { prefix: '/status', title: 'Состояние' },
  { prefix: '/tokens', title: 'Доступ для ИИ' },
  // Список блоков виден всем ролям, закрыт экран одного блока: человек его только открыл, а не
  // менял, и ответ API («черновики меняет владелец») говорил бы про другое
  {
    prefix: '/blocks',
    title: 'Свой блок',
    who: 'Экран своего блока открывает владелец установки: поля, шаблон и CSS блока пишет студия',
  },
  {
    prefix: '/script',
    title: 'Скрипт сайта',
    who: 'Скрипт сайта пишет и публикует владелец установки: это код на каждой странице',
  },
  { prefix: '/record-types', title: 'Типы записей' },
  { prefix: '/theme', title: 'Тема' },
  { prefix: '/header', title: 'Шапка и подвал' },
  { prefix: '/leads', title: 'Заявки' },
]

const sectionOf = (pathname: string) =>
  sections.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`))

/** Не загрузился сайт или страница (или экран сломался): что случилось и куда вернуться */
export function ErrorScreen({ error }: Pick<ErrorComponentProps, 'error'>) {
  const forbidden = isForbidden(error)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const section = forbidden ? sectionOf(pathname) : undefined
  usePageTitle(forbidden ? 'Нет доступа' : 'Ошибка')
  return (
    <Screen layout="column">
      <PageHeader
        title={
          forbidden
            ? section
              ? `Нет доступа к разделу «${section.title}»`
              : 'Нет доступа к разделу'
            : 'Не получилось открыть'
        }
      />
      {/* Текст отказа — ответ API: он называет, кому раздел доступен. Тон спокойный, не «ошибка» */}
      {forbidden ? (
        // role="alert": диктор прочитает отказ сразу, как у ошибки, но вид — спокойный, не красный
        <div role="alert">
          <InlineAlert tone="warning">{section?.who ?? screenErrorOf(error)}</InlineAlert>
        </div>
      ) : (
        <InlineAlert tone="danger">{screenErrorOf(error)}</InlineAlert>
      )}
      {isNoSiteAccess(error) ? <LogoutAction /> : <div>{backHome}</div>}
    </Screen>
  )
}

function LogoutAction() {
  const logout = useLogout()
  return (
    <>
      {logout.isError && (
        <InlineAlert tone="danger">Не вышло выйти: {messageOf(logout.error)}</InlineAlert>
      )}
      <div>
        <Button loading={logout.isPending} onClick={() => logout.mutate()}>
          Выйти
        </Button>
      </div>
    </>
  )
}

/**
 * Нет такого адреса в админке — или адрес есть, но страницы или заявки с таким адресом нет.
 * Что именно не нашлось, маршрут передаёт в notFound({ data })
 */
export function NotFoundScreen({ data }: { data?: unknown }) {
  const heading = typeof data === 'string' ? data : 'Такой страницы в админке нет'
  usePageTitle(heading)
  return (
    <main className={styles.notFound}>
      <EmptyState title={heading} icon="search" headingLevel={1} action={backHome}>
        Проверьте адрес или вернитесь к обзору сайта.
      </EmptyState>
    </main>
  )
}
