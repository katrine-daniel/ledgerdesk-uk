import type { AppSettingsView, UserView } from '@shared/ipc-contract'
import type { Db } from '../db/database'
import { AppError } from '../errors'

export const DEMO_USERS: Omit<UserView, 'id'>[] = [
  { username: 'admin', displayName: 'Alex Morgan (Administrator)', role: 'ADMINISTRATOR' },
  { username: 'accountant', displayName: 'Priya Shah (Accountant)', role: 'ACCOUNTANT' },
  { username: 'bookkeeper', displayName: 'Sam Taylor (Bookkeeper)', role: 'BOOKKEEPER' },
  { username: 'readonly', displayName: 'Jordan Lee (Read-only)', role: 'READ_ONLY' }
]

export async function getSetting(db: Db, key: string): Promise<string | null> {
  return (await db.appSetting.findUnique({ where: { key } }))?.value ?? null
}

export async function setSetting(db: Db, key: string, value: string): Promise<void> {
  await db.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } })
}

export async function ensureDemoUsers(db: Db): Promise<void> {
  for (const u of DEMO_USERS) {
    await db.user.upsert({ where: { username: u.username }, create: u, update: {} })
  }
}

function toUserView(u: { id: string; username: string; displayName: string; role: string }): UserView {
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role as UserView['role'] }
}

export async function listUsers(db: Db): Promise<UserView[]> {
  const users = await db.user.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } })
  return users.map(toUserView)
}

export async function getCurrentUser(db: Db): Promise<UserView> {
  const id = await getSetting(db, 'currentUserId')
  const user =
    (id && (await db.user.findUnique({ where: { id } }))) || (await db.user.findUnique({ where: { username: 'admin' } }))
  if (!user) throw new AppError('INTERNAL', 'No users are set up')
  return toUserView(user)
}

export async function switchUser(db: Db, userId: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user || !user.active) throw new AppError('NOT_FOUND', 'User not found')
  await setSetting(db, 'currentUserId', user.id)
}

export async function getSettings(db: Db): Promise<AppSettingsView> {
  const beginner = await getSetting(db, 'beginnerMode')
  return {
    beginnerMode: beginner === null ? true : beginner === 'true',
    activeCompanyId: await getSetting(db, 'activeCompanyId'),
    currentUser: await getCurrentUser(db)
  }
}
