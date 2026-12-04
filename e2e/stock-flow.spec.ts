import { expect, test, type Page } from '@playwright/test';

/** Run a stock operation from a cell page through its dialog. */
async function stockAction(
  page: Page,
  cell: string,
  op: 'Pick' | 'Move',
  fill: (d: ReturnType<Page['locator']>) => Promise<void>,
) {
  await page.goto(`/cells/MAIN/${cell}`);
  await page.getByRole('button', { name: `${op}: E2E-PARA in ${cell}` }).click();
  const dialog = page.locator('dialog[open]');
  await fill(dialog);
  await dialog.getByRole('button', { name: op, exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('receive → move → pick, recorded in the movement log', async ({ page }) => {
  // Signed out: the app sends us to the login page and back again.
  await page.goto('/receipts/new');
  await expect(page).toHaveURL(/\/login\?next=%2Freceipts%2Fnew/);
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/receipts\/new$/);

  // Receive: 50 packs of lot E2E-LOT-1 at 0.50 into E-01-01.
  await page.getByLabel('Supplier', { exact: true }).selectOption({ label: 'E2E Pharma' });
  await page.getByLabel("Supplier's document no.").fill('E2E-001');
  await page.getByLabel(/^Document total/).fill('25.00');
  await page
    .getByLabel('Product / variant 1')
    .selectOption({ label: 'E2E-PARA · strength 500 mg' });
  await page.getByLabel('Cell 1').selectOption({ label: 'E-01-01 · 100 free' });
  await page.getByLabel('Lot number 1').fill('e2e-lot-1');
  await page.getByLabel('Expiry date 1').fill('2030-12-31');
  await page.getByLabel('Qty 1').fill('50');
  await page.getByLabel('Unit price 1').fill('0.50');
  // Post straight away (no draft first): it asks, explaining what posting does.
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  const confirm = page.locator('dialog[open]');
  await expect(confirm.getByRole('heading', { name: 'Post this receipt?' })).toBeVisible();
  await expect(confirm).toContainText('E2E-001 from E2E Pharma into E2E main: 1 line');
  await confirm.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page).toHaveURL(/\/receipts\/\d+$/);
  await expect(page.locator('dd', { hasText: /^Posted .* · Demo · \S+$/ })).toBeVisible();

  // Move 20 to E-01-02, then pick 5 from there.
  await stockAction(page, 'E-01-01', 'Move', async (d) => {
    await d.getByLabel(/^Quantity/).fill('20');
    await d.getByLabel('To cell').selectOption({ label: 'E-01-02 · 100 free' });
  });
  await stockAction(page, 'E-01-02', 'Pick', async (d) => {
    await d.getByLabel(/^Quantity/).fill('5');
    await d.getByLabel('Order no. (optional)').fill('SO-E2E');
  });

  // Over-picking is refused with a clear message, and changes nothing.
  await page.getByRole('button', { name: 'Pick: E2E-PARA in E-01-02' }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByLabel(/^Quantity/).evaluate((el) => el.removeAttribute('max'));
  await dialog.getByLabel(/^Quantity/).fill('16');
  await dialog.getByRole('button', { name: 'Pick', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Not enough stock: only 15 in this cell');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // The log tells the whole story, newest first, each line signed by this visitor.
  await page.goto('/movements?q=E2E-PARA');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(4);
  const cells = (i: number) => rows.nth(i).locator('td');
  const expected = [
    ['Pick', 'E-01-02', '−5 packs', 'SO-E2E'],
    ['Move', 'E-01-02', '+20 packs', 'from E-01-01'],
    ['Move', 'E-01-01', '−20 packs', 'to E-01-02'],
    ['Receipt', 'E-01-01', '+50 packs', 'Receipt E2E-001'],
  ];
  for (const [i, [reason, cell, change, details]] of expected.entries()) {
    await expect(cells(i).nth(1)).toHaveText(reason!);
    await expect(cells(i).nth(2)).toContainText('lot E2E-LOT-1');
    await expect(cells(i).nth(3)).toHaveText(cell!);
    await expect(cells(i).nth(4)).toHaveText(change!);
    await expect(cells(i).nth(5)).toContainText(details!);
    await expect(cells(i).nth(6)).toHaveText(/^Demo · \S+/);
  }
});

test('an accountant pays the receipt but cannot touch stock', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page
    .locator('aside')
    .getByRole('group', { name: 'View as' })
    .getByRole('button', { name: 'Accountant' })
    .click();
  await expect(
    page.locator('aside').getByRole('button', { name: 'Accountant', pressed: true }),
  ).toBeVisible();

  // No stock operations for this role.
  await page.goto('/cells/MAIN/E-01-01');
  await expect(page.getByRole('button', { name: /^Pick:/ })).toHaveCount(0);

  // The receipt from the first test is unpaid; pay it in full.
  await page.goto('/receipts');
  await page.getByRole('link', { name: 'E2E-001' }).click();
  await expect(page.locator('#payments-title + span')).toHaveText('Unpaid');
  await expect(page.getByLabel(/^Amount/)).toHaveValue('25.00');
  await page.getByLabel('Reference').fill('PP-E2E');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.locator('#payments-title + span')).toHaveText('Paid');
  await expect(page.getByRole('button', { name: 'Record payment' })).toHaveCount(0);
});

test('a transfer ships a lot to the branch and is received there', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/$/);

  // After the first test, E-01-01 in MAIN holds 30 packs of lot E2E-LOT-1.
  await page.goto('/transfers/new');
  await page.getByLabel('Stock to send: product · lot · cell 1').selectOption({ index: 1 });
  await page.getByLabel('Quantity 1').fill('10');
  // Ship straight away: it asks, explaining what shipping does.
  await page.getByRole('button', { name: 'Ship', exact: true }).click();
  const confirm = page.locator('dialog[open]');
  await expect(confirm).toContainText('From E2E main to E2E branch: 1 line, 10 in all.');
  await confirm.getByRole('button', { name: 'Ship', exact: true }).click();
  await expect(page).toHaveURL(/\/transfers\/\d+$/);
  await expect(page.getByRole('heading', { name: /Transfer TR-0001/ })).toBeVisible();
  await expect(page.getByText('In transit').first()).toBeVisible();

  // The suggested cell is the branch's only one; receive into it.
  await page.getByRole('button', { name: 'Receive', exact: true }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Receive', exact: true }).click();
  await expect(page.getByText('Received', { exact: true }).first()).toBeVisible();

  await page.goto('/cells/BRANCH/E-01-01');
  await expect(page.locator('main table').first()).toContainText('E2E-LOT-1');
  await expect(page.locator('main table').first()).toContainText('10 packs');
});

test('a typed (or hardware-scanned) code opens its cell, and labels print as QR codes', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/$/);

  // A USB scanner types the label's link and presses Enter, like this.
  await page.locator('aside').getByRole('button', { name: 'Scan' }).click();
  const scan = page.locator('dialog[open]');
  await scan.getByRole('textbox').fill('main e-01-02');
  await scan.getByRole('textbox').press('Enter');
  await expect(page).toHaveURL(/\/cells\/MAIN\/E-01-02$/);

  // Its lot labels: one QR code per lot, linking to the lot's page.
  await page.getByRole('link', { name: 'Lot labels' }).click();
  await expect(page).toHaveURL(/\/labels\/lots\?cell=\d+$/);
  const qr = page.getByRole('img', { name: /\/lots\/\d+$/ }).first();
  await expect(qr).toBeVisible();
  const link = await qr.getAttribute('aria-label');
  await page.goto(new URL(link!).pathname);
  await expect(page.getByRole('heading', { name: 'Lot E2E-LOT-1' })).toBeVisible();
});
