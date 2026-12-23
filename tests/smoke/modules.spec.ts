import { expect, test, type Page } from '@playwright/test'

/**
 * Opens every module in the sidebar, and every section tab inside it, with sample data loaded, as an
 * Administrator and as a Read-only user. Fails on any console error or warning (including React key
 * warnings), uncaught exception or unhandled promise rejection, failed request or HTTP error.
 */

function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`)
  })
  page.on('pageerror', (e) => problems.push(`uncaught: ${e.message}`))
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`))
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`)
  })
  return problems
}

async function freshDemo(page: Page): Promise<void> {
  // Report unhandled promise rejections as console errors, from the very first script.
  await page.addInitScript(() => window.addEventListener('unhandledrejection', (e) => console.error(`unhandled rejection: ${String(e.reason)}`)))
  await page.goto('')
  await expect(page.getByText('Welcome to LedgerDesk UK')).toBeVisible()
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('ledgerdesk-')) localStorage.removeItem(k)
  })
  await page.reload()
  await expect(page.getByText('Welcome to LedgerDesk UK')).toBeVisible()
}

async function openModule(page: Page, label: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Modules' }).getByRole('button', { name: label, exact: true }).click()
  // Open tabs stay mounted but hidden, so look only at the visible screen.
  await expect(page.locator('main h1:visible').first()).toBeVisible()
}

/** Click through every section tab and report tab on the current screen. */
async function visitTabs(page: Page): Promise<number> {
  let visited = 0
  for (const list of await page.locator('main [role="tablist"][aria-label="Sections"]:visible, main [role="tablist"][aria-label="Reports"]:visible').all()) {
    const count = await list.getByRole('tab').count()
    for (let i = 0; i < count; i++) {
      await list.getByRole('tab').nth(i).click()
      await page.waitForTimeout(50)
      visited++
    }
  }
  return visited
}

async function moduleLabels(page: Page): Promise<string[]> {
  return page.getByRole('navigation', { name: 'Modules' }).getByRole('button').allInnerTexts().then((t) => t.map((x) => x.trim()).filter(Boolean))
}

test('every module opens without console errors, as Administrator and as Read-only', async ({ page }) => {
  const problems = watch(page)
  await freshDemo(page)
  // Load the sample data so screens have rows, totals and reports to render.
  await openModule(page, 'Settings')
  await page.getByRole('button', { name: 'Load sample data' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Load/ }).click()
  await expect(page.getByText(/sample data loaded/i).first()).toBeVisible({ timeout: 60000 })

  const adminModules = await moduleLabels(page)
  expect(adminModules).toContain('Users & Access')
  let tabs = 0
  for (const label of adminModules) {
    await openModule(page, label)
    tabs += await visitTabs(page)
  }
  expect(tabs).toBeGreaterThan(40)

  // Switch to the Read-only user: Users & Access disappears, everything else still opens.
  await page.getByRole('banner').getByRole('button', { name: /Alex Morgan/ }).click()
  await page.getByRole('button', { name: /Jordan Lee \(Read-only\)/ }).click()
  await expect(page.getByRole('banner')).toContainText('Jordan Lee (Read-only)')
  const readOnlyModules = await moduleLabels(page)
  expect(readOnlyModules).not.toContain('Users & Access')
  for (const label of readOnlyModules) {
    await openModule(page, label)
    await visitTabs(page)
  }
  await openModule(page, 'Customers')
  await expect(page.getByRole('button', { name: /New customer/ })).toBeDisabled()

  expect(problems, problems.join('\n')).toEqual([])
})
