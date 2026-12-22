import { openDatabase, type Db } from './db/database'
import { ensureDemoUsers, getCurrentUser } from './services/settings-service'
import { ensureTrainingCompany } from './seed/training-company'

/** Open the database, apply migrations and make sure the demo users and training company exist. */
export async function bootstrap(dbPath: string): Promise<Db> {
  const db = await openDatabase(dbPath)
  await ensureDemoUsers(db)
  await ensureTrainingCompany({ db, user: await getCurrentUser(db) })
  return db
}
