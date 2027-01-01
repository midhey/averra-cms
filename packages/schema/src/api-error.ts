import { z } from 'zod'

/** Формат ошибок API. Его отдают обработчики API, его разбирают админка и MCP */
export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
})

/**
 * Код 403 участнику, у которого доступ только к другому сайту базы (старые базы разработки).
 * Его отдаёт API и по нему админка предлагает «Выйти», а не «К обзору сайта» — обзор ответил бы
 * той же ошибкой. Общий для обоих: переименуют в API — админка не вернётся молча к петле
 */
export const NO_SITE_ACCESS_CODE = 'no_site_access'

/**
 * Код 403 администратору сайта, который изменил вид шапки или подвала (их меняет владелец). По
 * нему админка узнаёт, что вид сменили, пока экран был открыт, и подтягивает новый, а не пишет это
 * про любой другой отказ (участника отключили). Общий для API и админки
 */
export const LOOK_LOCKED_CODE = 'look_locked'

/**
 * Код 403 на неверный свой пароль: при смене пароля и там, где действие подтверждают паролем. По
 * нему админка отличает его от закрытого доступа: права прежние, перечитывать их и прятать экран
 * незачем. Общий для API и админки
 */
export const INVALID_PASSWORD_CODE = 'invalid_password'

/**
 * Код 409: черновик поменяли (другая вкладка, коллега, токен MCP) после того, как редактор его
 * открыл, или страницу удалили. По нему админка предлагает загрузить свежую версию, а не пишет
 * это про любой другой конфликт (картинка из медиатеки, ссылка в шапке). Общий для API и админки
 */
export const DRAFT_CHANGED_CODE = 'draft_changed'

/**
 * Код 409: публикация забрала бы у покупателей оплаченные уроки. По нему админка спрашивает ещё
 * раз и повторяет запрос с подтверждением. Общий для API и админки
 */
export const PAID_ACCESS_CODE = 'paid_access'

/** Ошибка API человеческим языком: что не так и в каком поле */
export function describeApiError(status: number, body: unknown) {
  const parsed = ApiError.safeParse(body)
  if (!parsed.success) return `API ответил ${status}`
  const { message, issues = [] } = parsed.data.error
  const lines = issues.map((issue) => `- ${issue.path}: ${issue.message}`)
  return [`API ответил ${status}: ${message}`, ...lines].join('\n')
}
