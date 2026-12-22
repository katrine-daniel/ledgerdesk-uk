import { companyInputSchema, type CompanyDetail, type CompanyInput, type CompanySummary, type FinancialYearView, type PeriodView } from '@shared/ipc-contract'
import { financialYearFor, parseIso, toIso, todayIso, type FinancialYearPlan } from '@shared/dates'
import { normalisePostcode, normaliseVatNumber } from '@shared/uk-validation'
import type { Company } from '../generated/prisma/client'
import { AppError } from '../errors'
import { writeAudit } from './audit-service'
import type { ServiceContext } from './context'
import { setSetting } from './settings-service'

type Tx = Parameters<Parameters<ServiceContext['db']['$transaction']>[0]>[0]

export function toCompanyDetail(c: Company): CompanyDetail {
  return {
    id: c.id,
    name: c.name,
    tradingName: c.tradingName,
    companyNumber: c.companyNumber,
    addressLine1: c.addressLine1,
    addressLine2: c.addressLine2,
    town: c.town,
    county: c.county,
    postcode: c.postcode,
    country: c.country,
    phone: c.phone,
    email: c.email,
    website: c.website,
    vatRegistered: c.vatRegistered,
    vatNumber: c.vatNumber,
    vatScheme: c.vatScheme as CompanyDetail['vatScheme'],
    vatReturnFrequency: c.vatReturnFrequency as CompanyDetail['vatReturnFrequency'],
    flatRatePercent: c.flatRateBasisPoints === null ? null : c.flatRateBasisPoints / 100,
    baseCurrency: c.baseCurrency,
    financialYearStartMonth: c.financialYearStartMonth,
    booksStartDate: c.booksStartDate,
    isTraining: c.isTraining,
    archived: c.archivedAt !== null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString()
  }
}

/** Convert validated input into database columns (normalised UK formats, rate in basis points). */
function toColumns(input: CompanyInput) {
  const c = companyInputSchema.parse(input)
  return {
    name: c.name,
    tradingName: c.tradingName ?? null,
    companyNumber: c.companyNumber?.toUpperCase() ?? null,
    addressLine1: c.addressLine1,
    addressLine2: c.addressLine2 ?? null,
    town: c.town,
    county: c.county ?? null,
    postcode: normalisePostcode(c.postcode),
    country: c.country,
    phone: c.phone ?? null,
    email: c.email ?? null,
    website: c.website ?? null,
    vatRegistered: c.vatRegistered,
    vatNumber: c.vatRegistered && c.vatNumber ? normaliseVatNumber(c.vatNumber) : null,
    vatScheme: c.vatScheme,
    vatReturnFrequency: c.vatReturnFrequency,
    flatRateBasisPoints: c.vatScheme === 'FLAT_RATE' && c.flatRatePercent !== undefined ? Math.round(c.flatRatePercent * 100) : null,
    financialYearStartMonth: c.financialYearStartMonth,
    booksStartDate: c.booksStartDate
  }
}

async function createFinancialYear(tx: Tx, companyId: string, plan: FinancialYearPlan) {
  return tx.financialYear.create({
    data: {
      companyId,
      label: plan.label,
      startDate: plan.startDate,
      endDate: plan.endDate,
      periods: {
        create: plan.periods.map((p) => ({ companyId, periodNumber: p.periodNumber, name: p.name, startDate: p.startDate, endDate: p.endDate }))
      }
    }
  })
}

async function requireCompany(ctx: ServiceContext, id: string): Promise<Company> {
  const company = await ctx.db.company.findUnique({ where: { id } })
  if (!company) throw new AppError('NOT_FOUND', 'Company not found')
  return company
}

export async function listCompanies(ctx: ServiceContext, includeArchived = false): Promise<CompanySummary[]> {
  const today = todayIso()
  const companies = await ctx.db.company.findMany({
    where: includeArchived ? {} : { archivedAt: null },
    orderBy: { name: 'asc' },
    include: { financialYears: { where: { startDate: { lte: today }, endDate: { gte: today } }, take: 1 } }
  })
  return companies.map((c) => ({
    id: c.id,
    name: c.name,
    tradingName: c.tradingName,
    postcode: c.postcode,
    vatRegistered: c.vatRegistered,
    isTraining: c.isTraining,
    archived: c.archivedAt !== null,
    currentFinancialYear: c.financialYears[0]?.label ?? null
  }))
}

export async function getCompany(ctx: ServiceContext, id: string): Promise<CompanyDetail> {
  return toCompanyDetail(await requireCompany(ctx, id))
}

export async function createCompany(ctx: ServiceContext, input: CompanyInput, opts: { isTraining?: boolean } = {}): Promise<CompanyDetail> {
  const data = toColumns(input)
  const duplicate = await ctx.db.company.findFirst({ where: { name: data.name, archivedAt: null } })
  if (duplicate) throw new AppError('CONFLICT', `A company called "${data.name}" already exists`)
  const plan = financialYearFor(data.booksStartDate, data.financialYearStartMonth)
  const company = await ctx.db.$transaction(async (tx) => {
    const created = await tx.company.create({ data: { ...data, isTraining: opts.isTraining ?? false } })
    await createFinancialYear(tx, created.id, plan)
    await writeAudit(tx, ctx, {
      companyId: created.id,
      action: 'CREATE',
      entityType: 'Company',
      entityId: created.id,
      summary: `Created company ${created.name} with financial year ${plan.label}`,
      details: data
    })
    return created
  })
  return toCompanyDetail(company)
}

export async function updateCompany(ctx: ServiceContext, id: string, input: CompanyInput): Promise<CompanyDetail> {
  const before = await requireCompany(ctx, id)
  const data = toColumns(input)
  // Changing the financial year structure once years exist would silently move transactions
  // between periods, so it is not allowed here (a year-end tool will handle it later).
  if (data.financialYearStartMonth !== before.financialYearStartMonth || data.booksStartDate !== before.booksStartDate) {
    throw new AppError('VALIDATION', 'The financial year start and books start date cannot be changed after the company is created.', [
      { path: 'financialYearStartMonth', message: 'Fixed once the company exists' }
    ])
  }
  const changed = Object.fromEntries(
    Object.entries(data).filter(([k, v]) => (before as Record<string, unknown>)[k] !== v)
  )
  const updated = await ctx.db.$transaction(async (tx) => {
    const row = await tx.company.update({ where: { id }, data })
    if (Object.keys(changed).length) {
      await writeAudit(tx, ctx, {
        companyId: id,
        action: 'UPDATE',
        entityType: 'Company',
        entityId: id,
        summary: `Updated company details: ${Object.keys(changed).join(', ')}`,
        details: { before: Object.fromEntries(Object.keys(changed).map((k) => [k, (before as Record<string, unknown>)[k]])), after: changed }
      })
    }
    return row
  })
  return toCompanyDetail(updated)
}

export async function archiveCompany(ctx: ServiceContext, id: string, archived: boolean): Promise<CompanyDetail> {
  const company = await requireCompany(ctx, id)
  const updated = await ctx.db.$transaction(async (tx) => {
    const row = await tx.company.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } })
    await writeAudit(tx, ctx, {
      companyId: id,
      action: archived ? 'ARCHIVE' : 'RESTORE',
      entityType: 'Company',
      entityId: id,
      summary: `${archived ? 'Archived' : 'Restored'} company ${company.name}`
    })
    return row
  })
  return toCompanyDetail(updated)
}

export async function switchCompany(ctx: ServiceContext, id: string): Promise<void> {
  const company = await requireCompany(ctx, id)
  if (company.archivedAt) throw new AppError('VALIDATION', 'Restore this company before opening it')
  await setSetting(ctx.db, 'activeCompanyId', id)
}

export async function listFinancialYears(ctx: ServiceContext, companyId: string): Promise<FinancialYearView[]> {
  await requireCompany(ctx, companyId)
  const years = await ctx.db.financialYear.findMany({
    where: { companyId },
    orderBy: { startDate: 'asc' },
    include: { periods: { orderBy: { periodNumber: 'asc' } } }
  })
  return years.map((y) => ({
    id: y.id,
    label: y.label,
    startDate: y.startDate,
    endDate: y.endDate,
    status: y.status as FinancialYearView['status'],
    periods: y.periods.map(toPeriodView)
  }))
}

function toPeriodView(p: { id: string; periodNumber: number; name: string; startDate: string; endDate: string; status: string; lockedAt: Date | null; lockedBy: string | null }): PeriodView {
  return {
    id: p.id,
    periodNumber: p.periodNumber,
    name: p.name,
    startDate: p.startDate,
    endDate: p.endDate,
    status: p.status as PeriodView['status'],
    lockedAt: p.lockedAt?.toISOString() ?? null,
    lockedBy: p.lockedBy
  }
}

/** Create the financial year that follows the latest existing one. */
export async function addFinancialYear(ctx: ServiceContext, companyId: string): Promise<FinancialYearView[]> {
  const company = await requireCompany(ctx, companyId)
  const last = await ctx.db.financialYear.findFirst({ where: { companyId }, orderBy: { startDate: 'desc' } })
  if (!last) throw new AppError('INTERNAL', 'Company has no financial year')
  const { year, month, day } = parseIso(last.endDate)
  const next = new Date(Date.UTC(year, month - 1, day + 1))
  const plan = financialYearFor(toIso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()), company.financialYearStartMonth)
  await ctx.db.$transaction(async (tx) => {
    await createFinancialYear(tx, companyId, plan)
    await writeAudit(tx, ctx, { companyId, action: 'CREATE', entityType: 'FinancialYear', summary: `Added financial year ${plan.label}` })
  })
  return listFinancialYears(ctx, companyId)
}

export async function setPeriodLock(ctx: ServiceContext, periodId: string, locked: boolean): Promise<PeriodView> {
  const period = await ctx.db.accountingPeriod.findUnique({ where: { id: periodId } })
  if (!period) throw new AppError('NOT_FOUND', 'Accounting period not found')
  if ((period.status === 'LOCKED') === locked) return toPeriodView(period)
  if (locked) {
    // Periods must be locked in order: an earlier open period cannot sit before a locked one.
    const earlierOpen = await ctx.db.accountingPeriod.findFirst({
      where: { companyId: period.companyId, status: 'OPEN', startDate: { lt: period.startDate } },
      orderBy: { startDate: 'asc' }
    })
    if (earlierOpen) throw new AppError('VALIDATION', `Lock ${earlierOpen.name} first — periods are locked in date order.`)
  } else {
    const laterLocked = await ctx.db.accountingPeriod.findFirst({
      where: { companyId: period.companyId, status: 'LOCKED', startDate: { gt: period.startDate } },
      orderBy: { startDate: 'desc' }
    })
    if (laterLocked) throw new AppError('VALIDATION', `Unlock ${laterLocked.name} first — periods are unlocked from the latest backwards.`)
  }
  const updated = await ctx.db.$transaction(async (tx) => {
    const row = await tx.accountingPeriod.update({
      where: { id: periodId },
      data: locked ? { status: 'LOCKED', lockedAt: new Date(), lockedBy: ctx.user.displayName } : { status: 'OPEN', lockedAt: null, lockedBy: null }
    })
    await writeAudit(tx, ctx, {
      companyId: period.companyId,
      action: locked ? 'LOCK_PERIOD' : 'UNLOCK_PERIOD',
      entityType: 'AccountingPeriod',
      entityId: periodId,
      summary: `${locked ? 'Locked' : 'Unlocked'} period ${period.name}`
    })
    return row
  })
  return toPeriodView(updated)
}

/** Returns the period containing `date`, throwing PERIOD_LOCKED if it is locked. Used by posting services from v0.2.0. */
export async function assertDateOpen(ctx: ServiceContext, companyId: string, date: string): Promise<void> {
  const period = await ctx.db.accountingPeriod.findFirst({ where: { companyId, startDate: { lte: date }, endDate: { gte: date } } })
  if (!period) throw new AppError('VALIDATION', `No accounting period covers ${date}. Add the financial year first.`)
  if (period.status === 'LOCKED') throw new AppError('PERIOD_LOCKED', `${period.name} is locked. Transactions dated ${date} cannot be posted.`)
}
