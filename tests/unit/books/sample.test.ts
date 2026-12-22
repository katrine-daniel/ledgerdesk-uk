import { describe, expect, it } from 'vitest'
import { canLoadSample, loadSampleData } from '../../../src/renderer/src/books/sample'
import { agedReport, profitAndLoss, trialBalance } from '../../../src/renderer/src/books/reports'
import { stockPosition } from '../../../src/renderer/src/books/stock'
import { assertAllBalanced, books, freshCtx, state } from './harness'

describe('sample data', () => {
  it('posts a balanced, realistic set of books through the normal engine', async () => {
    const ctx = freshCtx()
    const posted = await loadSampleData(ctx, '2026-09-30')
    const d = books(ctx)
    expect(posted).toBeGreaterThan(40)
    expect(d.contacts).toHaveLength(8)
    expect(d.products).toHaveLength(4)
    expect(d.txns.every((t) => t.date <= '2026-09-30' && t.date >= '2026-04-01')).toBe(true)
    assertAllBalanced(d)
    const tb = trialBalance(d, '2026-09-30')
    expect(tb.debit).toBe(tb.credit)
    expect(agedReport(d, 'CUSTOMER', '2026-09-30').length).toBeGreaterThan(0)
    for (const p of d.products.filter((x) => x.type === 'STOCK')) expect(stockPosition(d, p.id).quantity).toBeGreaterThan(0)
    expect(profitAndLoss(d, '2026-04-01', '2026-09-30').netProfit).toBeGreaterThan(0)
    expect(state.audit.length).toBeGreaterThan(40)
    expect(canLoadSample(ctx)).toMatch(/empty books/)
    await expect(loadSampleData(ctx, '2026-09-30')).rejects.toThrow(/empty books/)
  })

  it('only loads into the training company', async () => {
    const ctx = freshCtx({ isTraining: false })
    expect(canLoadSample(ctx)).toMatch(/training company/)
  })
})
