import type { Actor } from './access'

// Автор версии, картинки или письма в ответе API. Человеку в админке показываем имя коллеги,
// а токену API (MCP, нейронка) — только то, что правил человек: имя сотрудника — персональные
// данные, а через токен они не уходят никогда (dev/security.md, «Доступ»). Названия токенов
// остаются: их даёт владелец, и это не имена людей

/** Как токен видит автора-человека */
export const PERSON_FOR_TOKEN = 'Участник сайта'

type Author = { kind: 'user' | 'token'; name: string } | null

/** Автор для того, кто спрашивает: токену — без имени человека */
export function authorFor<T extends Author>(actor: Actor, author: T): T {
  if (actor.kind !== 'token' || author === null || author.kind !== 'user') return author
  return { ...author, name: PERSON_FOR_TOKEN } as T
}

/**
 * То же для автора, записанного строкой (шаблоны писем хранят «кто правил» текстом). tokenPrefix —
 * так начинается запись, сделанная токеном: её оставляем как есть
 */
export function authorNameFor(
  actor: Actor,
  name: string | null,
  tokenPrefix?: string,
): string | null {
  if (actor.kind !== 'token' || name === null || name === '') return name
  if (tokenPrefix !== undefined && name.startsWith(tokenPrefix)) return name
  return PERSON_FOR_TOKEN
}
