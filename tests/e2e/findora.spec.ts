import { expect, test } from '@playwright/test';

const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('FINDORA End-to-End Workflows', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => window.localStorage.clear());
  });

  test('Workflow A & B & C: Lost report, Found report, Explainable Match, Private Verification, Handover & Recovery', async ({
    page,
  }) => {
    // 1. Maya logs in via Demo Sandbox quick login
    await page.goto('/auth');
    await page.getByRole('button', { name: /Maya \(Owner\)/i }).click();
    await expect(page.getByRole('heading', { name: /Welcome back, Maya Lin/i })).toBeVisible();

    // 2. Workflow A: Maya submits a lost item with image upload and AI extraction
    await page
      .getByRole('link', { name: /Report Lost/i })
      .first()
      .click();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.locator('.leaflet-control-attribution')).toContainText(
      /OpenStreetMap contributors/i,
    );
    await page.locator('.leaflet-container').click({ position: { x: 120, y: 120 } });

    await page.getByRole('button', { name: /Confirm This Location/i }).click();
    await expect(page.getByText('Location Confirmed', { exact: true })).toBeVisible();

    await page.getByLabel(/Item Name \/ Short Title/i).fill('Titanium Seiko Wristwatch');
    await page.getByLabel(/Category/i).selectOption('jewelry_watch');
    await page
      .getByLabel(/Detailed Description/i)
      .fill('Brushed silver Seiko automatic watch with navy dial lost near Student Union Plaza.');
    await page.getByLabel(/Primary Color/i).fill('silver');
    await page.getByLabel(/Brand \/ Make/i).fill('Seiko');
    await page.locator('#report-image').setInputFiles({
      name: 'seiko-watch.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await expect(page.getByText(/Photo attached and ready/i)).toBeVisible();

    await page.getByRole('button', { name: /AI Auto-Extract Clues/i }).click();
    await expect(page.getByText(/AI Extraction Preview/i)).toBeVisible();

    await page.getByRole('button', { name: /Publish Lost Report/i }).click();
    await expect(page.getByRole('heading', { name: /Titanium Seiko Wristwatch/i })).toBeVisible();

    // 3. Sign out and sign in as Alex (Finder) for Workflow B
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.goto('/auth');
    await page.getByRole('button', { name: /Alex \(Finder\)/i }).click();
    await expect(page.getByRole('heading', { name: /Welcome back, Alex Rivera/i })).toBeVisible();

    await page
      .getByRole('link', { name: /Report Found/i })
      .first()
      .click();
    await page.getByLabel(/Item Name \/ Short Title/i).fill('Found Silver Seiko Automatic Watch');
    await page.getByLabel(/Category/i).selectOption('jewelry_watch');
    await page
      .getByLabel(/Detailed Description/i)
      .fill('Found a silver Seiko watch with dark blue dial outside Student Union Plaza.');
    await page.getByLabel(/Primary Color/i).fill('silver');
    await page.getByLabel(/Brand \/ Make/i).fill('Seiko');
    await page
      .getByLabel(/Private Question for Potential Owners/i)
      .fill('What initials are engraved on the caseback?');
    await page.getByLabel(/Expected Answer \(Stored Privately\)/i).fill('m l 2024');

    await page.getByRole('button', { name: /Publish Found Report/i }).click();
    await expect(
      page.getByRole('heading', { name: /Found Silver Seiko Automatic Watch/i }),
    ).toBeVisible();

    // 4. Sign back in as Maya to verify notification, explainable match, and start Workflow C
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.goto('/auth');
    await page.getByRole('button', { name: /Maya \(Owner\)/i }).click();

    await expect(page.getByText(/Potential match/i).first()).toBeVisible();
    await page.getByRole('link', { name: /Titanium Seiko Wristwatch/i }).click();
    await expect(page.getByText(/Estimated Similarity:/i).first()).toBeVisible();
    await expect(page.getByText(/Matching Attributes/i).first()).toBeVisible();

    await page
      .getByRole('button', { name: /Verify & Contact/i })
      .first()
      .click();
    await page.getByLabel(/What initials are engraved on the caseback\?/i).fill('M L 2024');
    await page.getByRole('button', { name: /Submit Verification/i }).click();

    await expect(page.getByRole('heading', { name: /Recovery Case Coordination/i })).toBeVisible();
    const caseUrl = page.url();

    // 5. Alex approves verification, schedules handover, and marks recovered
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.goto('/auth');
    await page.getByRole('button', { name: /Alex \(Finder\)/i }).click();
    await page.goto(caseUrl);

    await page.getByRole('button', { name: /Approve Ownership/i }).click();
    await expect(page.getByText(/Status: approved/i)).toBeVisible();

    await page.getByLabel(/I confirm this handover will happen/i).check();
    await page.getByRole('button', { name: /Save Handover Plan/i }).click();
    await page.getByRole('button', { name: /Mark Item Recovered/i }).click();
    await expect(page.getByText(/Case Closed — Item Recovered!/i)).toBeVisible();
  });

  test('Workflow D: Security boundaries prevent unauthorized actions and admin escalation', async ({
    page,
  }) => {
    // Standard user Maya logs in
    await page.goto('/auth');
    await page.getByRole('button', { name: /Maya \(Owner\)/i }).click();
    await expect(page.getByRole('heading', { name: /Welcome back, Maya Lin/i })).toBeVisible();

    // Attempt to visit admin moderation desk as standard user -> rejected
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: /Access Restricted/i })).toBeVisible();

    // Visit Browse Reports -> Leaflet map renders Lost & Found markers and marker popup details
    await page.goto('/browse');
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await page.locator('.leaflet-container').scrollIntoViewIfNeeded();
    const firstPin = page.locator('.findora-leaflet-pin').first();
    await expect(firstPin).toBeVisible();
    await firstPin.click();
    await expect(page.locator('.leaflet-popup-content')).toContainText(/Category:/i);
    await expect(page.locator('.leaflet-popup-content')).toContainText(/Approx\. Location:/i);

    // Visit Alex's found report -> no Deactivate button & private verification secrets hidden
    await page.goto('/reports/rep_found_headphones');
    await expect(page.getByRole('button', { name: /Deactivate Report/i })).toHaveCount(0);
    await expect(page.getByText(/SN-XM5-8841/)).toHaveCount(0);
  });

  test('Live Location: opt-in geolocation, blue "You are here" marker, tracking toggle, and clear', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 37.4315, longitude: -122.1735, accuracy: 15 });

    await page.goto('/browse');
    await expect(page.locator('.leaflet-container')).toBeVisible();
    // Opt-in rule: user marker is NOT shown before user clicks button
    await expect(page.locator('.findora-user-location-pin')).toHaveCount(0);

    await page.getByRole('button', { name: /Use My Live Location/i }).click();
    await expect(page.locator('.findora-user-location-pin')).toBeVisible();
    await expect(page.getByText(/37\.43150, -122\.17350/)).toBeVisible();
    await expect(page.getByText(/Accuracy:\s*±15 m/i)).toBeVisible();

    await page.locator('.leaflet-container').scrollIntoViewIfNeeded();
    await page.locator('.findora-user-location-pin').click();
    await expect(page.locator('.leaflet-popup-content')).toContainText(/You are here/i);

    await page.getByRole('button', { name: /Start Live Tracking/i }).click();
    await expect(page.getByText(/Live Tracking Active/i)).toBeVisible();
    await page.getByRole('button', { name: /Stop Tracking/i }).click();
    await expect(page.getByRole('button', { name: /Start Live Tracking/i })).toBeVisible();

    await page.getByRole('button', { name: /Clear Location/i }).click();
    await expect(page.locator('.findora-user-location-pin')).toHaveCount(0);
  });

  test('OTP Handover Flow & Mobile Responsiveness: Finder initiates OTP, Owner receives code, Finder verifies on mobile viewport', async ({
    page,
  }) => {
    // 1. Maya (Owner) initiates verification on seeded headphones match
    await page.goto('/auth');
    await page.getByRole('button', { name: /Maya \(Owner\)/i }).click();
    await page.goto('/reports/rep_lost_headphones');
    await page
      .getByRole('button', { name: /Verify & Contact/i })
      .first()
      .click();
    await page.getByLabel(/What small sticker/i).fill('mountain sticker');
    await page.getByLabel(/What item is stored/i).fill('usb c cable');
    await page.getByRole('button', { name: /Submit Verification/i }).click();
    await expect(page.getByRole('heading', { name: /Recovery Case Coordination/i })).toBeVisible();
    const caseUrl = page.url();

    // 2. Alex (Finder) approves verification and initiates OTP handover
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.goto('/auth');
    await page.getByRole('button', { name: /Alex \(Finder\)/i }).click();
    await page.goto(caseUrl);

    await page.getByRole('button', { name: /Approve Ownership/i }).click();
    await expect(page.getByText(/Status: approved/i)).toBeVisible();

    await page.getByRole('button', { name: /Initiate Handover & Send OTP/i }).click();
    await expect(page.getByText('OTP Sent', { exact: true })).toBeVisible();
    await expect(page.getByText(/OTP expires in/i)).toBeVisible();

    // 3. Maya reads her private OTP notification on Dashboard
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.goto('/auth');
    await page.getByRole('button', { name: /Maya \(Owner\)/i }).click();
    await page.goto('/dashboard');
    const otpMsg = await page
      .getByText(/Your 6-digit handover code is \d{6}/i)
      .first()
      .textContent();
    const otpCode = otpMsg?.match(/\b(\d{6})\b/)?.[1];
    expect(otpCode).toMatch(/^\d{6}$/);

    // 4. Alex enters the 6-digit OTP on mobile viewport (375x812) and completes handover
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: /Open navigation menu/i }).click();
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.goto('/auth');
    await page.getByRole('button', { name: /Alex \(Finder\)/i }).click();
    await page.goto(caseUrl);

    for (let i = 0; i < 6; i += 1) {
      await page.getByLabel(`OTP digit ${i + 1} of 6`).fill(otpCode?.[i] ?? '');
    }
    await page.getByRole('button', { name: /Verify OTP/i }).click();
    await expect(page.getByText(/Handover Completed — Item Recovered/i)).toBeVisible();
  });
});
