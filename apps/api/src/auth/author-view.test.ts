import { describe, expect, it } from 'vitest'
import type { Actor } from './access'
import { authorFor, authorNameFor, PERSON_FOR_TOKEN } from './author-view'

// Имена людей токену API не уходят: автор-человек для него — без имени, названия токенов — как есть

const person: Actor = {
  kind: 'user',
  user: { id: 'u1', name: 'Мария', email: 'maria@example.test', role: 'owner' },
}
const token = { kind: 'token', tokenId: 't1', siteId: 's1' } as Actor

describe('authorFor', () => {
  it('человеку — имя коллеги, токену — «Участник сайта»', () => {
    const author = { kind: 'user' as const, name: 'Иван Петров' }
    expect(authorFor(person, author)).toEqual(author)
    expect(authorFor(token, author)).toEqual({ kind: 'user', name: PERSON_FOR_TOKEN })
  })

  it('автор-токен и пустой автор не меняются', () => {
    const byToken = { kind: 'token' as const, name: 'mcp' }
    expect(authorFor(token, byToken)).toEqual(byToken)
    expect(authorFor(token, null)).toBeNull()
  })
})

describe('authorNameFor', () => {
  it('строка с именем человека — токену без имени, запись токена — как есть', () => {
    expect(authorNameFor(person, 'Иван Петров')).toBe('Иван Петров')
    expect(authorNameFor(token, 'Иван Петров', 'токен «')).toBe(PERSON_FOR_TOKEN)
    expect(authorNameFor(token, 'токен «mcp»', 'токен «')).toBe('токен «mcp»')
    expect(authorNameFor(token, null)).toBeNull()
    expect(authorNameFor(token, '')).toBe('')
  })
})
