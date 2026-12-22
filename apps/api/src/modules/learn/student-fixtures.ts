import type { Db } from '../../db/client'
import { learnStudents, siteUsers } from '../../db/schema'

type Fixture = Omit<typeof learnStudents.$inferInsert, 'userId' | 'legacyEmail' | 'legacyName'> & {
  email: string
  name: string
}

/** Ученики с аккаунтами сразу в базу — для тестов и сида e2e, минуя вход по коду */
export function insertStudents(db: Db, students: Fixture[]) {
  return db.transaction(async (tx) => {
    const rows = []
    for (const { email, name, ...student } of students) {
      const { siteId, createdAt } = student
      const [user] = await tx
        .insert(siteUsers)
        .values({ siteId, email, name, emailVerified: true, createdAt })
        .returning({ id: siteUsers.id })
      const [row] = await tx
        .insert(learnStudents)
        .values({ ...student, userId: user?.id })
        .returning()
      if (row) rows.push(row)
    }
    return rows
  })
}
