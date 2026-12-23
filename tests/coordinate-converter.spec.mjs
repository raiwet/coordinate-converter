// The Coordinate Converter's tests
import { test, expect, toolTests } from '../.site/tests/kit/common.mjs';

toolTests({ name: 'Coordinate Converter' });

test('converts latitude and longitude to UTM and a land location', async ({ page, context }) => {
	await context.route(url => url.hostname !== 'localhost', route => route.abort());  // the calculated answer, without looking it up
	await page.goto('./');
	await page.fill('#location', '50.4452, -104.6189');
	await page.click('#form .main');
	await expect(page.locator('#result-utm')).toHaveText('13U 527059 5588201');
	await expect(page.locator('#result-lsd')).toHaveText('08-24-017-20W2');
});

test('says so when it can’t read a location', async ({ page }) => {
	await page.goto('./');
	await page.fill('#location', 'zzz');
	await page.click('#form .main');
	await expect(page.locator('#status')).not.toBeEmpty();
	await expect(page.locator('#results')).toBeHidden();
});
