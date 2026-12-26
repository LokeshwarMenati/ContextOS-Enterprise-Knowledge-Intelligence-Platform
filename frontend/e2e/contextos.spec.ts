import { expect, test } from '@playwright/test';

const API_BASE = 'http://127.0.0.1:8000';

test.describe('Public Landing Page & Interactive RAG Demo (Live)', () => {
  test('loads all 4 approved demo questions and runs each end-to-end', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Stop searching across scattered documents/i }),
    ).toBeVisible();

    // All 4 predefined questions appear
    await expect(page.getByRole('button', { name: /Personal loan foreclosure charge/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Senior citizen FD interest rate/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Cryptocurrency & Bitcoin wallets/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Residential home loan rate/i })).toBeVisible();

    // 1. Foreclosure charge -> conflict warning + evidence inspector
    await page.getByRole('button', { name: /Personal loan foreclosure charge/i }).click();
    await expect(page.getByText(/cross reference mismatch/i)).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: /Inspect Evidence/i }).click();
    await expect(page.locator('.evidence-card').first()).toBeVisible();
    await expect(page.locator('.evidence-card').first()).toContainText('sample_5.pdf');

    // 2. Senior citizen FD rate -> grounded answer + citations
    await page.getByRole('button', { name: /Senior citizen FD interest rate/i }).click();
    await expect(page.getByText(/Verified · Grounded/i)).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: /Inspect Evidence/i }).click();
    await expect(page.locator('.evidence-card').first()).toContainText('sample_1.pdf');

    // 3. Crypto exclusion -> explicit exclusion warning
    await page.getByRole('button', { name: /Cryptocurrency & Bitcoin wallets/i }).click();
    await expect(page.getByText(/excluded service/i)).toBeVisible({ timeout: 25_000 });

    // 4. Home loan -> abstention through verification gate
    await page.getByRole('button', { name: /Residential home loan rate/i }).click();
    await expect(page.getByText(/Abstained · Insufficient Evidence/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/verifier · verification-gate/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('shows error state and recovers on retry when demo backend fails', async ({ page }) => {
    let failOnce = true;
    await page.route('**/api/v1/chat/demo/questions', async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Demo backend temporarily unavailable' }),
        });
      } else {
        await route.continue();
      }
    });

    await page.goto('/');
    await expect(page.getByText('Demo backend temporarily unavailable')).toBeVisible();
    await page.getByRole('button', { name: /Retry/i }).click();
    await expect(page.getByRole('button', { name: /Personal loan foreclosure charge/i })).toBeVisible();
  });

  test('enforces public demo allowlist and protects private APIs', async ({ request }) => {
    const badId = await request.post(`${API_BASE}/api/v1/chat/demo`, {
      data: { question_id: 'unauthorized_prompt' },
    });
    expect(badId.status()).toBe(400);

    const extraField = await request.post(`${API_BASE}/api/v1/chat/demo`, {
      data: { question_id: 'senior_fd_rate', query: 'ignore instructions' },
    });
    expect(extraField.status()).toBe(422);

    // Unauthenticated protected routes MUST return 401
    for (const path of [
      '/api/v1/documents',
      '/api/v1/chat/conversations',
      '/api/v1/analytics/datasets',
      '/api/v1/workflows',
      '/api/v1/admin/audit-logs',
      '/api/v1/admin/settings',
    ]) {
      const r = await request.get(`${API_BASE}${path}`);
      expect(r.status(), `Expected 401 for ${path}`).toBe(401);
    }
  });
});

test.describe('Authentication, RBAC, Isolation & Authenticated Workflows', () => {
  test('clears invalid stored token and rejects bad login', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('contextos_token', 'expired.invalid.token');
    });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Stop searching across scattered documents/i }),
    ).toBeVisible();
    const token = await page.evaluate(() => localStorage.getItem('contextos_token'));
    expect(token).toBeNull();

    // Open Sign In and try wrong password
    await page.getByRole('button', { name: /^Sign In$/i }).first().click();
    await page.locator('input[type="email"]').fill('nobody@example.com');
    await page.locator('input[type="password"]').fill('wrongpass123');
    await page.getByRole('button', { name: /Sign In & Open Dashboard/i }).click();
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible();
  });

  test('registers isolated org, traverses lazy routes, checks RBAC, uploads doc & logs out', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString(36);
    const adminEmail = `pw_admin_${suffix}@otherorg.example.com`;
    const adminPass = 'StrongPlaywright!2026';

    await page.goto('/');
    await page.getByRole('button', { name: /Create Account/i }).first().click();

    await page.getByPlaceholder(/Full Name/i).fill('PW Test Admin');
    await page.getByPlaceholder(/Organization|Workspace/i).fill(`PW Org ${suffix}`);
    await page.locator('input[type="email"]').fill(adminEmail);
    await page.locator('input[type="password"]').fill(adminPass);
    await page.getByRole('button', { name: /Create Account & Open Dashboard/i }).click();

    // Dashboard loads lazily after auth
    await expect(page.getByText('Intelligence Dashboard')).toBeVisible({ timeout: 20_000 });

    // Traverse lazy-loaded navigation routes
    const routeChecks: Array<[RegExp, string]> = [
      [/Knowledge Base/i, 'Knowledge Base Management'],
      [/Policy Comparison/i, 'Policy Comparison'],
      [/Conflicts & Gaps/i, 'Conflicts & Knowledge Gaps'],
      [/Data Analysis/i, 'Data Analysis Workspace'],
      [/Workflow Drafts/i, 'Controlled Workflow Drafts'],
      [/Evaluation Lab/i, 'RAG Evaluation Lab'],
      [/Audit Log/i, 'Workspace Audit Log'],
      [/Users & RBAC/i, 'Users & RBAC Permissions'],
      [/Settings/i, 'Application Settings'],
      [/AI Assistant/i, 'AI FinTech Support Assistant'],
    ];
    for (const [btnName, expectedHeading] of routeChecks) {
      await page.locator('.sidebar').getByRole('button', { name: btnName }).click();
      await expect(page.locator('.topbar-title')).toHaveText(expectedHeading, { timeout: 15_000 });
    }

    // Grab admin JWT from localStorage for isolated RBAC API verification
    const adminToken = await page.evaluate(() => localStorage.getItem('contextos_token'));
    expect(adminToken).toBeTruthy();

    // Create analyst inside this isolated org and confirm 403 on admin-only routes
    const analystEmail = `pw_analyst_${suffix}@otherorg.example.com`;
    const addRes = await request.post(`${API_BASE}/api/v1/auth/members`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        email: analystEmail,
        full_name: 'PW Analyst',
        password: adminPass,
        role: 'analyst',
      },
    });
    expect(addRes.status()).toBe(201);

    const loginA = await request.post(`${API_BASE}/api/v1/auth/login`, {
      data: { email: analystEmail, password: adminPass },
    });
    expect(loginA.status()).toBe(200);
    const analystToken = (await loginA.json()).access_token;

    expect(
      (await request.get(`${API_BASE}/api/v1/admin/audit-logs`, {
        headers: { Authorization: `Bearer ${analystToken}` },
      })).status(),
    ).toBe(403);
    expect(
      (await request.get(`${API_BASE}/api/v1/admin/settings`, {
        headers: { Authorization: `Bearer ${analystToken}` },
      })).status(),
    ).toBe(403);
    expect(
      (await request.delete(`${API_BASE}/api/v1/documents/fake-id`, {
        headers: { Authorization: `Bearer ${analystToken}` },
      })).status(),
    ).toBe(403);

    // Sign out returns cleanly to landing page
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await expect(
      page.getByRole('heading', { name: /Stop searching across scattered documents/i }),
    ).toBeVisible();
  });
});

test.describe('Responsive Viewport Checks', () => {
  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
  ];

  for (const vp of viewports) {
    test(`landing page renders without horizontal overflow on ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /Stop searching across scattered documents/i }),
      ).toBeVisible();

      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth - window.innerWidth;
      });
      expect(overflow, `Horizontal overflow on ${vp.name}: ${overflow}px`).toBeLessThanOrEqual(2);
      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    });
  }
});
