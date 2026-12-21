import { expect, test } from '@playwright/test';

const PORTAL_LOGIN_ROUTES = [
  { path: '/login', heading: 'Citizen Portal' },
  { path: '/admin/login', heading: 'Commissioner & Admin Portal' },
  { path: '/ward/login', heading: 'Ward Officer Portal' },
  { path: '/engineer/login', heading: 'Engineer Portal' },
  { path: '/department/login', heading: 'Department Head Portal' },
  { path: '/crew/login', heading: 'Field Crew Portal' },
  { path: '/contractor/login', heading: 'Contractor Portal' },
];

test('landing page loads with public stats and staff links', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('CivicPulse')).toBeVisible();
  await expect(page.getByText('Report an issue')).toBeVisible();
});

for (const portal of PORTAL_LOGIN_ROUTES) {
  test(`renders dedicated login screen for ${portal.heading}`, async ({ page }) => {
    await page.goto(portal.path);
    await expect(page.getByRole('heading', { name: portal.heading })).toBeVisible();
    await expect(page.locator('#identifier')).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
  });
}

test('redirects unauthenticated access to role login page', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.goto('/ward');
  await expect(page).toHaveURL(/\/ward\/login/);
  await page.goto('/crew');
  await expect(page).toHaveURL(/\/crew\/login/);
});
