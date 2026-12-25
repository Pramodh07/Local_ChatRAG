const { chromium } = require('@playwright/test');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,200)));
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  page.on('framenavigated', f => { if (f === page.mainFrame()) console.log('NAV', f.url()); });
  page.on('request', r => { if (r.resourceType() === 'document') console.log('DOCREQ', r.url()); });
  await page.goto('http://localhost:3000/');
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  for (let i = 0; i < 4; i++) {
    await page.getByRole('radio', { name: 'Create account' }).click();
    await page.waitForTimeout(400);
    console.log('try', i, 'heading count', await page.getByRole('heading', { name: 'Create your account' }).count(), 'url', page.url());
  }
  await browser.close();
})();
