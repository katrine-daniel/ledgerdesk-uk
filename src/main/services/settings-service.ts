import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { AppSettingsView, UserAdminView, UserSaveInput, UserView } from '@shared/ipc-contract'
import { checkUserChange, ROLE_LABEL, type UserRecord } from '@shared/roles'
import type { Db } from '../db/database'
import { AppError } from '../errors'
import type { ServiceContext } from './context'
import { writeAudit } from './audit-service'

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

// Training app: an optional PIN per user, kept as a salted SHA-256 hash in the settings table.
const pinKey = (userId: string) => `userPin:${userId}`

function hashPin(pin: string, salt = randomBytes(8).toString('hex')): string {
  return `${salt}:${createHash('sha256').update(`${salt}:${pin}`).digest('hex')}`
}

function pinMatches(stored: string, pin: string): boolean {
  const [salt] = stored.split(':')
  const a = Buffer.from(hashPin(pin, salt))
  const b = Buffer.from(stored)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function toAdminView(db: Db, u: { id: string; username: string; displayName: string; role: string; active: boolean }): Promise<UserAdminView> {
  return { ...toUserView(u), active: u.active, hasPin: !!(await getSetting(db, pinKey(u.id))) }
}

/** Active users, for the switch-user menu. */
export async function listUsers(db: Db): Promise<UserAdminView[]> {
  const users = await db.user.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } })
  return Promise.all(users.map((u) => toAdminView(db, u)))
}

/** Every user, active or not, for the Users screen (Administrators only). */
export async function listAllUsers(db: Db): Promise<UserAdminView[]> {
  const users = await db.user.findMany({ orderBy: { createdAt: 'asc' } })
  return Promise.all(users.map((u) => toAdminView(db, u)))
}

async function auditUsers(ctx: ServiceContext, action: string, summary: string, entityId: string): Promise<void> {
  await writeAudit(ctx.db, ctx, { companyId: await getSetting(ctx.db, 'activeCompanyId'), action, entityType: 'User', entityId, summary })
}

export async function saveUser(ctx: ServiceContext, input: UserSaveInput): Promise<UserAdminView> {
  const db = ctx.db
  const all = (await db.user.findMany()).map((u) => ({ ...toUserView(u), active: u.active }) as UserRecord)
  const existing = input.id ? all.find((u) => u.id === input.id) : undefined
  if (input.id && !existing) throw new AppError('NOT_FOUND', 'User not found')
  const next: UserRecord = { id: input.id ?? '__new__', username: input.username, displayName: input.displayName, role: input.role, active: existing?.active ?? true }
  const problem = checkUserChange(all, next, ctx.user.id)
  if (problem) throw new AppError('VALIDATION', problem)
  const row = existing
    ? await db.user.update({ where: { id: existing.id }, data: { username: next.username, displayName: next.displayName, role: next.role } })
    : await db.user.create({ data: { username: next.username, displayName: next.displayName, role: next.role } })
  if (input.pin) await setSetting(db, pinKey(row.id), hashPin(input.pin))
  else if (input.pin === null) await db.appSetting.deleteMany({ where: { key: pinKey(row.id) } })
  const changes = existing ? [existing.role !== next.role ? `role ${ROLE_LABEL[existing.role]} → ${ROLE_LABEL[next.role]}` : '', input.pin ? 'PIN set' : input.pin === null ? 'PIN removed' : ''].filter(Boolean).join(', ') : `${ROLE_LABEL[next.role]}${input.pin ? ', PIN set' : ''}`
  await auditUsers(ctx, existing ? 'UPDATE' : 'CREATE', `${existing ? 'Updated' : 'Added'} user ${next.displayName} (${next.username})${changes ? `: ${changes}` : ''}`, row.id)
  return toAdminView(db, row)
}

export async function setUserActive(ctx: ServiceContext, userId: string, active: boolean): Promise<UserAdminView> {
  const db = ctx.db
  const all = (await db.user.findMany()).map((u) => ({ ...toUserView(u), active: u.active }) as UserRecord)
  const user = all.find((u) => u.id === userId)
  if (!user) throw new AppError('NOT_FOUND', 'User not found')
  const problem = checkUserChange(all, { ...user, active }, ctx.user.id)
  if (problem) throw new AppError('VALIDATION', problem)
  const row = await db.user.update({ where: { id: userId }, data: { active } })
  await auditUsers(ctx, 'UPDATE', `${active ? 'Re-activated' : 'Deactivated'} user ${user.displayName}`, userId)
  return toAdminView(db, row)
}

export async function getCurrentUser(db: Db): Promise<UserView> {
  const id = await getSetting(db, 'currentUserId')
  const found = id ? await db.user.findUnique({ where: { id } }) : null
  // A deactivated user falls back to the first active Administrator.
  const user = (found?.active ? found : null) || (await db.user.findFirst({ where: { role: 'ADMINISTRATOR', active: true }, orderBy: { createdAt: 'asc' } })) || (await db.user.findUnique({ where: { username: 'admin' } }))
  if (!user) throw new AppError('INTERNAL', 'No users are set up')
  return toUserView(user)
}

export async function switchUser(db: Db, userId: string, pin?: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user || !user.active) throw new AppError('NOT_FOUND', 'User not found')
  const current = await getCurrentUser(db)
  const stored = await getSetting(db, pinKey(user.id))
  if (stored && current.id !== user.id) {
    if (!pin) throw new AppError('FORBIDDEN', `Enter the PIN for ${user.displayName}`)
    if (!pinMatches(stored, pin)) throw new AppError('FORBIDDEN', 'That PIN is not correct')
  }
  await setSetting(db, 'currentUserId', user.id)
  await writeAudit(db, { user: toUserView(user) }, { companyId: await getSetting(db, 'activeCompanyId'), action: 'SWITCH_USER', entityType: 'User', entityId: user.id, summary: `${current.displayName} switched user to ${user.displayName}` })
}

export async function getSettings(db: Db): Promise<AppSettingsView> {
  const beginner = await getSetting(db, 'beginnerMode')
  return {
    beginnerMode: beginner === null ? true : beginner === 'true',
    activeCompanyId: await getSetting(db, 'activeCompanyId'),
    currentUser: await getCurrentUser(db)
  }
}
