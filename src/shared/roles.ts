/**
 * User roles and what each may do. Shared by the desktop router, the web demo backend and the
 * screens, so a button is only enabled when the request behind it would be allowed.
 *
 * - read: open screens and run reports
 * - write: enter and post transactions in the ledgers and bank
 * - manage: settings, period locking, year end, restores and other company-wide changes
 * - admin: user management
 */
import { USER_ROLES } from './ipc-contract'

export type Role = (typeof USER_ROLES)[number]
export type Permission = 'read' | 'write' | 'manage' | 'admin'

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  ADMINISTRATOR: ['read', 'write', 'manage', 'admin'],
  ACCOUNTANT: ['read', 'write', 'manage'],
  BOOKKEEPER: ['read', 'write'],
  READ_ONLY: ['read']
}

export const ROLE_LABEL: Record<Role, string> = {
  ADMINISTRATOR: 'Administrator',
  ACCOUNTANT: 'Accountant',
  BOOKKEEPER: 'Bookkeeper',
  READ_ONLY: 'Read-only'
}

export const ROLE_SUMMARY: Record<Role, string> = {
  ADMINISTRATOR: 'Everything, including users and access rights.',
  ACCOUNTANT: 'Everything except managing users: ledgers, bank, settings, period locking, year end.',
  BOOKKEEPER: 'All ledgers and bank work (invoices, bills, payments, journals, reconciliation). No settings, period locking, year end or user management.',
  READ_ONLY: 'View screens and run reports only. Cannot enter or change anything.'
}

export function roleCan(role: Role | undefined | null, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].includes(permission)
}

export interface UserRecord {
  id: string
  username: string
  displayName: string
  role: Role
  active: boolean
}

export const PIN_PATTERN = /^\d{4,6}$/
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,29}$/

/**
 * Check a change to the user list before it is saved. Returns an error message, or null when the
 * change is allowed: usernames are unique, there is always an active Administrator, and you cannot
 * deactivate or demote yourself.
 */
export function checkUserChange(users: UserRecord[], next: UserRecord, currentUserId: string): string | null {
  if (!USERNAME_PATTERN.test(next.username)) return 'Username: 2–30 lower-case letters, digits, dots, dashes or underscores, e.g. sam.taylor'
  if (!next.displayName.trim()) return 'Enter the name to show for this user'
  if (!(USER_ROLES as readonly string[]).includes(next.role)) return 'Choose a role'
  if (users.some((u) => u.username === next.username && u.id !== next.id)) return `The username ${next.username} is already used`
  const before = users.find((u) => u.id === next.id)
  if (before && before.id === currentUserId) {
    if (!next.active) return 'You cannot deactivate the user you are signed in as. Switch to another Administrator first.'
    if (before.role === 'ADMINISTRATOR' && next.role !== 'ADMINISTRATOR') return 'You cannot remove your own Administrator role. Ask another Administrator to change it.'
  }
  const after = before ? users.map((u) => (u.id === next.id ? next : u)) : [...users, next]
  if (!after.some((u) => u.active && u.role === 'ADMINISTRATOR')) return 'There must always be at least one active Administrator'
  return null
}
