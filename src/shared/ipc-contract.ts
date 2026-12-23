/**
 * The single source of truth for every IPC call between the renderer and the main process.
 * Each channel declares a Zod schema for its input; the main process validates every request
 * against it before any service code runs.
 */
import { z } from 'zod'
import { isValidIsoDate } from './dates'
import { IPC_CHANNEL_NAMES } from './ipc-channels'
import { isCompanyNumber, isUkPostcode, isUkVatNumber } from './uk-validation'

export const VAT_SCHEMES = ['STANDARD', 'CASH', 'FLAT_RATE', 'NOT_REGISTERED'] as const
export const VAT_FREQUENCIES = ['MONTHLY', 'QUARTERLY', 'ANNUAL'] as const
export const USER_ROLES = ['ADMINISTRATOR', 'ACCOUNTANT', 'BOOKKEEPER', 'READ_ONLY'] as const

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => (v ? v : undefined))

const id = z.string().min(1).max(64)

export const companyInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Company name is required').max(120),
    tradingName: optionalText,
    companyNumber: optionalText.refine((v) => !v || isCompanyNumber(v), 'Companies House numbers are 8 digits or 2 letters + 6 digits (e.g. 01234567 or SC123456)'),
    addressLine1: z.string().trim().min(1, 'Address line 1 is required').max(120),
    addressLine2: optionalText,
    town: z.string().trim().min(1, 'Town/City is required').max(80),
    county: optionalText,
    postcode: z.string().trim().refine(isUkPostcode, 'Enter a valid UK postcode, e.g. M1 1AE'),
    country: z.string().trim().min(1).max(60).default('United Kingdom'),
    phone: optionalText,
    email: optionalText.refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email address'),
    website: optionalText,
    vatRegistered: z.boolean(),
    vatNumber: optionalText,
    vatScheme: z.enum(VAT_SCHEMES),
    vatReturnFrequency: z.enum(VAT_FREQUENCIES),
    flatRatePercent: z.number().min(0).max(100).multipleOf(0.01).optional(),
    financialYearStartMonth: z.number().int().min(1).max(12),
    booksStartDate: z.string().refine(isValidIsoDate, 'Enter a valid date (YYYY-MM-DD)')
  })
  .superRefine((c, ctx) => {
    if (c.vatRegistered) {
      if (!c.vatNumber) ctx.addIssue({ code: 'custom', path: ['vatNumber'], message: 'VAT number is required when VAT registered' })
      else if (!isUkVatNumber(c.vatNumber)) ctx.addIssue({ code: 'custom', path: ['vatNumber'], message: 'This is not a valid UK VAT number (9 digits, checksum failed)' })
      if (c.vatScheme === 'NOT_REGISTERED') ctx.addIssue({ code: 'custom', path: ['vatScheme'], message: 'Choose the VAT scheme the business uses' })
      if (c.vatScheme === 'FLAT_RATE' && c.flatRatePercent === undefined)
        ctx.addIssue({ code: 'custom', path: ['flatRatePercent'], message: 'Enter the flat rate percentage for your trade sector' })
    } else if (c.vatScheme !== 'NOT_REGISTERED') {
      ctx.addIssue({ code: 'custom', path: ['vatScheme'], message: 'A business that is not VAT registered must use "Not registered"' })
    }
  })

export type CompanyInput = z.input<typeof companyInputSchema>

export interface CompanySummary {
  id: string
  name: string
  tradingName: string | null
  postcode: string
  vatRegistered: boolean
  isTraining: boolean
  archived: boolean
  currentFinancialYear: string | null
}

export interface CompanyDetail {
  id: string
  name: string
  tradingName: string | null
  companyNumber: string | null
  addressLine1: string
  addressLine2: string | null
  town: string
  county: string | null
  postcode: string
  country: string
  phone: string | null
  email: string | null
  website: string | null
  vatRegistered: boolean
  vatNumber: string | null
  vatScheme: (typeof VAT_SCHEMES)[number]
  vatReturnFrequency: (typeof VAT_FREQUENCIES)[number]
  flatRatePercent: number | null
  baseCurrency: string
  financialYearStartMonth: number
  booksStartDate: string
  isTraining: boolean
  archived: boolean
  createdAt: string
  updatedAt: string
}

export interface PeriodView {
  id: string
  periodNumber: number
  name: string
  startDate: string
  endDate: string
  status: 'OPEN' | 'LOCKED'
  lockedAt: string | null
  lockedBy: string | null
}

export interface FinancialYearView {
  id: string
  label: string
  startDate: string
  endDate: string
  status: 'OPEN' | 'CLOSED'
  periods: PeriodView[]
}

export interface AuditEntry {
  id: string
  userName: string
  action: string
  entityType: string
  entityId: string | null
  summary: string
  createdAt: string
}

export interface UserView {
  id: string
  username: string
  displayName: string
  role: (typeof USER_ROLES)[number]
}

/** A user as the Users screen and the switch-user menu see it (the PIN itself is never sent back). */
export interface UserAdminView extends UserView {
  active: boolean
  hasPin: boolean
}

export const userSaveSchema = z.object({
  id: id.optional(),
  username: z.string().trim().toLowerCase().min(1, 'Enter a username').max(30),
  displayName: z.string().trim().min(1, 'Enter the name to show').max(80),
  role: z.enum(USER_ROLES),
  /** A new 4–6 digit PIN; null removes the PIN; leave out to keep the current one. */
  pin: z.string().regex(/^\d{4,6}$/, 'The PIN must be 4 to 6 digits').nullable().optional()
})
export type UserSaveInput = z.infer<typeof userSaveSchema>

export interface AppSettingsView {
  beginnerMode: boolean
  activeCompanyId: string | null
  currentUser: UserView
}

export interface AppInfo {
  name: string
  version: string
  databasePath: string
  electron: string
  node: string
}

export const ipcContract = {
  'app:info': { input: z.void(), output: null as unknown as AppInfo },
  'settings:get': { input: z.void(), output: null as unknown as AppSettingsView },
  'settings:setBeginnerMode': { input: z.object({ enabled: z.boolean() }), output: null as unknown as AppSettingsView },
  'users:list': { input: z.void(), output: null as unknown as UserAdminView[] },
  'users:listAll': { input: z.void(), output: null as unknown as UserAdminView[] },
  'users:save': { input: userSaveSchema, output: null as unknown as UserAdminView },
  'users:setActive': { input: z.object({ userId: id, active: z.boolean() }), output: null as unknown as UserAdminView },
  'users:switch': { input: z.object({ userId: id, pin: z.string().max(6).optional() }), output: null as unknown as AppSettingsView },
  'company:list': { input: z.object({ includeArchived: z.boolean().default(false) }), output: null as unknown as CompanySummary[] },
  'company:get': { input: z.object({ id }), output: null as unknown as CompanyDetail },
  'company:create': { input: companyInputSchema, output: null as unknown as CompanyDetail },
  'company:update': { input: z.object({ id, data: companyInputSchema }), output: null as unknown as CompanyDetail },
  'company:switch': { input: z.object({ id }), output: null as unknown as AppSettingsView },
  'company:archive': { input: z.object({ id, archived: z.boolean() }), output: null as unknown as CompanyDetail },
  'company:financialYears': { input: z.object({ companyId: id }), output: null as unknown as FinancialYearView[] },
  'company:addFinancialYear': { input: z.object({ companyId: id }), output: null as unknown as FinancialYearView[] },
  'company:setPeriodLock': { input: z.object({ periodId: id, locked: z.boolean() }), output: null as unknown as PeriodView },
  'company:resetTrainingCompany': { input: z.void(), output: null as unknown as CompanyDetail },
  'audit:list': { input: z.object({ companyId: id.optional(), limit: z.number().int().min(1).max(500).default(100) }), output: null as unknown as AuditEntry[] },
  'audit:record': {
    input: z.object({
      companyId: id,
      action: z.string().trim().min(1).max(40),
      entityType: z.string().trim().min(1).max(60),
      entityId: z.string().max(64).optional(),
      summary: z.string().trim().min(1).max(500)
    }),
    output: null as unknown as null
  }
} as const satisfies Record<(typeof IPC_CHANNEL_NAMES)[number], unknown>

export type IpcChannel = keyof typeof ipcContract
// Compile-time check that the plain channel list and the contract agree.
const _channelsMatch: (typeof IPC_CHANNEL_NAMES)[number] extends IpcChannel ? (IpcChannel extends (typeof IPC_CHANNEL_NAMES)[number] ? true : never) : never = true
void _channelsMatch
export type IpcInput<C extends IpcChannel> = z.input<(typeof ipcContract)[C]['input']>
export type IpcOutput<C extends IpcChannel> = (typeof ipcContract)[C]['output']
export const IPC_CHANNELS: readonly IpcChannel[] = IPC_CHANNEL_NAMES

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; issues?: { path: string; message: string }[] } }

export interface LedgerDeskApi {
  invoke<C extends IpcChannel>(channel: C, ...args: IpcInput<C> extends void ? [] : [IpcInput<C>]): Promise<IpcResult<IpcOutput<C>>>
}
