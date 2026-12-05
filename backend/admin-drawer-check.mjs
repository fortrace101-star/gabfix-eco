import { chromium } from '@playwright/test';

const ADMIN_EMAIL = 'admin@gabfix.ug';
const ADMIN_PASSWORD = 'gabfix2026';
const BOOKING_REF = 'GBX-7QQHT9VA57';
const ADMIN_URL = 'http://127.0.0.1:8092/';
const API_URL = 'http://127.0.0.1:54321/functions/v1/api';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  console.log('=== starting browser ===');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  
    // Track all responses for debugging
  let browserDebugCode = null;

  page.on('response', async resp => {
    const url = resp.url();
    const status = resp.status();
    // Only log relevant responses
    if (url.includes('staff/login') && status === 200) {
      try {
        const body = await resp.json();
        browserDebugCode = body.debugCode;
        console.log(` [staff/login] debugCode=${body.debugCode}`);
      } catch {}
    }
    // Log all API responses (skip HTML/JS/CSS)
    const path = url.split('?')[0];
    if (path.includes('/rest/v1/') || path.includes('/storage/') || path.includes('/auth/')) {
      let bodyStr = '';
      try {
        const body = await resp.json();
        if (Array.isArray(body)) bodyStr = `${body.length} rows`;
        else if (body.data !== undefined) {
          if (Array.isArray(body.data)) bodyStr = `data: ${body.data.length} rows`;
          else bodyStr = `data: ${JSON.stringify(body.data).slice(0, 80)}`;
        }
        else if (body.error) bodyStr = `ERR: ${body.error.message}`;
        else bodyStr = JSON.stringify(body).slice(0, 80);
      } catch { bodyStr = '(non-JSON)'; }
      console.log(` [${status}] ${path.split('/').pop() || path.slice(-40)}: ${bodyStr}`);
    }
  });
  
  // Track console messages
  const allConsole = [];
  page.on('console', msg => {
    allConsole.push(`${msg.type()}: ${msg.text()}`);
  });
  
  console.log(`\n=== navigating to admin web ===`);
  await page.goto(ADMIN_URL, { waitUntil: 'networkidle' });
  console.log(`title: ${await page.title()}`);
  
  await page.waitForSelector('input[type="email"]', { timeout: 10000 });
  
  console.log('\n=== filling in admin credentials ===');
  await page.fill('input[type="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  
  // Wait for OTP screen + intercepted response
  await page.waitForSelector('input[inputmode="numeric"]', { timeout: 15000 });
  console.log('OTP screen reached');
  
  // Wait a bit for the response interception
  await sleep(2000);
  
  // Check for error messages on the page
  const errorText = await page.locator('.auth-error').textContent().catch(() => null);
  if (errorText) console.log(`page error: ${errorText}`);
  
  if (!browserDebugCode) {
    console.log('WARNING: no debugCode intercepted from browser response');
    // Take screenshot to debug
    await page.screenshot({ path: '/tmp/admin-otp-wait.png' });
    console.log('screenshot saved to /tmp/admin-otp-wait.png');
    const pageText = await page.locator('body').innerText();
    console.log(`page text: ${pageText.slice(0, 500)}`);
    process.exit(1);
  }
  
  console.log(`entering OTP: ${browserDebugCode}`);
  await page.fill('input[inputmode="numeric"]', browserDebugCode);
  await page.click('button[type="submit"]');
  
  // Wait for navigation after sign-in
  await sleep(4000);
  console.log(`after signin URL: ${page.url()}`);
  
  // Check if signed in (should not see login form)
  const loginFormVisible = await page.locator('input[type="email"]').isVisible().catch(() => true);
  console.log(`login form still visible: ${loginFormVisible}`);
  
  // Navigate to bookings
  console.log('\n=== navigating to bookings ===');
  await page.goto(`${ADMIN_URL}bookings`, { waitUntil: 'networkidle' });
  await sleep(3000);
  console.log(`bookings URL: ${page.url()}`);
  
  // Take screenshot
  await page.screenshot({ path: '/tmp/admin-bookings.png', fullPage: true });
  
  // Get page text
  const pageText = await page.locator('body').innerText();
  console.log(`\n=== page text (first 800 chars) ===`);
  console.log(pageText.slice(0, 800));
  
  console.log(`\nhas '${BOOKING_REF}': ${pageText.includes(BOOKING_REF)}`);
  console.log(`has 'Sign in': ${pageText.includes('Sign in')}`);
  console.log(`has 'OPERATIONS': ${pageText.includes('OPERATIONS')}`);
  
  console.log(`\n=== all console messages ===`);
  allConsole.forEach(m => console.log(`  ${m}`));
  
  if (pageText.includes(BOOKING_REF)) {
    console.log(`\n=== found booking ===`);
    const row = page.locator(`text=${BOOKING_REF}`).first();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await sleep(2000);
    
    const drawerText = await page.locator('body').innerText();
    console.log(`\n=== drawer text (first 2000 chars) ===`);
    console.log(drawerText.slice(0, 2000));
    
    console.log(`\n--- drawer checks ---`);
    console.log(`Media: ${drawerText.includes('Media')}`);
    console.log(`Customer: ${drawerText.includes('Customer')}`);
    console.log(`Service: ${drawerText.includes('Service')}`);
    console.log(`Date: ${drawerText.includes('Date')}`);
    console.log(`Status: ${drawerText.includes('Status')}`);
    console.log(`Payments: ${drawerText.includes('Payments')}`);
    console.log(`Technicians: ${drawerText.includes('Technicians')}`);
    console.log(`Total: ${drawerText.includes('Total')}`);
    console.log(`Job scope: ${drawerText.includes('Job scope')}`);
    console.log(`GBX-7QQHT9VA57: ${drawerText.includes(BOOKING_REF)}`);
    
    const imgCount = await page.locator('img').count();
    console.log(`img elements: ${imgCount}`);
    
    await page.screenshot({ path: '/tmp/admin-drawer.png', fullPage: true });
    console.log('drawer screenshot: /tmp/admin-drawer.png');
  } else {
    console.log(`\nbooking ${BOOKING_REF} not on page`);
    const refs = pageText.match(/GBX-[A-Z0-9]+/g);
    console.log(`refs on page: ${refs ? refs.join(', ') : 'none'}`);
  }
  
  await browser.close();
  console.log('\n=== done ===');
})().catch(err => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
