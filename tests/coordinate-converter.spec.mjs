// The Coordinate Converter's tests
import { test, expect, toolTests } from './.site/tests/kit/common.mjs';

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

// ── The Multiple tab ─────────────────────────────

const LSD = 0, ZONE = 3, NORTHING = 5, NOTE = 6;  // the columns after the name
const REGINA = ['13U', '527060', '5588240'];
async function list(page, text) {
	const asked = [];
	await page.context().route(url => url.hostname !== 'localhost', route => { asked.push(route.request().url()); route.abort(); });
	await page.goto('./');
	await page.click('label:has([value="list"])');
	await page.fill('#list-text', text);
	await page.click('#list-form .main');
	const rows = () => page.locator('#list-rows tr').evaluateAll(all => all.map(tr => [...tr.cells].map(c => c.textContent)));
	return { rows, asked };
}
const utm = row => row.slice(1).slice(ZONE, NORTHING + 1);

test('a list pasted from Excel converts on the device, headings or not', async ({ page }) => {
	const { rows, asked } = await list(page, 'Elev\tHole\tNorthing\tEasting\tZone\n512.3\tDDH-01\t5,588,240\t527,060\t13');
	expect((await rows())[0][0]).toBe('DDH-01');
	expect(utm((await rows())[0])).toEqual(REGINA);
	await page.fill('#list-text', 'DDH-01\t13\t527060\t5588240\t512.3\nDDH-02\t13\t527060\t5588240\t498');
	await page.click('#list-form .main');
	expect((await rows()).map(r => r[0])).toEqual(['DDH-01', 'DDH-02']);
	expect(utm((await rows())[1])).toEqual(REGINA);
	expect(asked).toEqual([]);
});

test('commas between and inside numbers, and either order, read the same', async ({ page }) => {
	const { rows } = await list(page, ['13U,527060,5588240', '13U,5588240,527060', '13U, 527,060, 5,588,240', '13U 527060mE 5588240mN'].join('\n'));
	for (const row of await rows()) expect(utm(row)).toEqual(REGINA);
});

test('latitude and longitude read the same in either order', async ({ page }) => {
	const { rows } = await list(page, '50.4452,-104.6189\n-104.6189,50.4452\n50°26\'42.7"N, 104°37\'8"W\n50.4452,104.6189');
	for (const row of await rows()) expect(utm(row)[0] + row[1 + LSD]).toBe('13U08-24-017-20W2');
	expect((await rows())[3][1 + NOTE]).toContain('west');
});

test('a hole number is never taken for a zone, or an LSD', async ({ page }) => {
	const { rows } = await list(page, '11, 527060, 5588240\n12, 527060, 5588240\nHole 14 527060 5588240\nDDH-03 12-17-20W2');
	expect((await rows()).slice(0, 3).every(r => r[1].includes('Needs a UTM zone'))).toBe(true);
	expect((await rows())[3].slice(0, 2)).toEqual(['DDH-03', '12-017-20W2']);
	await page.selectOption('#list-zone', '13');
	expect(utm((await rows())[2])).toEqual(REGINA);
});

test('lines it can’t read stay in the list, and say why', async ({ page }) => {
	const { rows } = await list(page, 'DDH-01, 13U, 527060, 5588240\n50,4452,-104,6189\nnothing here');
	await expect(page.locator('#list-status')).toHaveText('1 of 3 converted. 2 lines need a look, shown in the table.');
	expect((await rows())[1][1]).toContain('Use a point for decimals');
});

test('a list downloads as CSV, KML and GPX', async ({ page }) => {
	await list(page, 'A & B, 50.4452, -104.6189\n=1+1, 50.4452, -104.6189');
	const text = async id => {
		const [file] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
		return (await import('node:fs')).readFileSync(await file.path(), 'utf8');
	};
	expect(await text('#list-csv')).toContain("\r\n'=1+1,08-24-017-20W2,50.445200,-104.618900");
	expect(await text('#list-kml')).toContain('<name>A &amp; B</name>');
	expect(await text('#list-kml')).toContain('<coordinates>-104.618900,50.445200</coordinates>');
	expect(await text('#list-gpx')).toContain('<wpt lat="50.445200" lon="-104.618900">');
});

test('the official grid is asked only when tapped', async ({ page }) => {
	const { asked } = await list(page, 'A, 04-12-017-20W2\nB, 50.4452, -104.6189');
	expect(asked).toEqual([]);
	await page.click('#list-official');
	await expect(page.locator('#list-source')).toContainText('2 still calculated only');
	expect(asked.length).toBeGreaterThan(0);
});

test('at most 20 are looked up, and 1,000 converted, at a time', async ({ page }) => {
	const { rows, asked } = await list(page, Array(20).fill('50.4452, -104.6189').join('\n'));
	await expect(page.locator('#list-official')).toBeEnabled();
	await page.fill('#list-text', Array(21).fill('50.4452, -104.6189').join('\n'));
	await page.click('#list-form .main');
	expect(await rows()).toHaveLength(21);  // still converted here
	await expect(page.locator('#list-official')).toBeDisabled();
	await page.fill('#list-text', Array(1001).fill('50.4452, -104.6189').join('\n'));
	await page.click('#list-form .main');
	await expect(page.locator('#list-status')).toContainText('up to 1,000');
	await expect(page.locator('#list-results')).toBeHidden();
	expect(asked).toEqual([]);
});

test('it says that NAD27 isn\u2019t converted, for one location and for a list', async ({ page }) => {
	await list(page, 'A, 13U, 527060, 5588240');
	await expect(page.locator('#list-results .note', { hasText: 'NAD27' })).toBeVisible();
	await page.click('.views label:has-text("Single")');
	await page.fill('#location', '13U 527060 5588240');
	await page.click('#form .main');
	await expect(page.locator('#results .note', { hasText: 'NAD27' })).toBeVisible();
});
