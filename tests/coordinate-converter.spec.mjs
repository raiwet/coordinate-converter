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
	await expect(page.locator('#list-source')).toContainText('2 still a rough estimate');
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

// ── NAD27 ────────────────────────────────────────

// Worked out with PROJ and the official NTv2 grid, not with this tool: [zone, easting, northing] in NAD27, then in NAD83
const MOVED = [
	[13, 527060, 5588240, 527020.10, 5588463.07],  // Regina
	[13, 690000, 6070000, 689967.61, 6070221.79],  // Flin Flon
	[12, 640000, 6605000, 639948.12, 6605229.76],  // Uranium City
	[13, 650000, 5445000, 649961.64, 5445221.83],  // Estevan
	[12, 610000, 5530000, 609942.10, 5530222.37],  // Maple Creek
];
const REGINA_MOVED = ['13U', '527020', '5588463'];

test('NAD27 moves to NAD83 as the official grid does', async ({ page }) => {
	await page.goto('./');
	for (const [zone, easting, northing, east, north] of MOVED) {
		const made = await page.evaluate(([zone, easting, northing]) => { const { point } = Geo.parse(`${zone}U ${easting} ${northing}`, true); return Geo.toUTM(point.lat, point.lon, zone); }, [zone, easting, northing]);
		expect(Math.hypot(made.easting - east, made.northing - north)).toBeLessThan(0.5);
	}
	const { lat, lon } = await page.evaluate(() => Geo.parse('50.4452, -104.6189', true).point);
	expect(lat).toBeCloseTo(50.4452401, 5);
	expect(lon).toBeCloseTo(-104.6194491, 5);
	expect(await page.evaluate(() => { try { Geo.parse('10.5, -104.6', true); } catch (error) { return error.message; } })).toContain('only be converted in Canada');
});

test('one location: picking NAD27 moves it, and it says which was used', async ({ page, context }) => {
	await context.route(url => url.hostname !== 'localhost', route => route.abort());
	await page.goto('./');
	await page.fill('#location', '13U 527060 5588240');
	await page.click('#form .main');
	await expect(page.locator('#result-utm')).toHaveText('13U 527060 5588240');
	await expect(page.locator('#datum-note')).toContainText('tap NAD27 above');
	await page.click('label:has([name=datum][value="27"])');  // the answer follows, without tapping Convert again
	await expect(page.locator('#result-utm')).toHaveText(REGINA_MOVED.join(' '));
	await expect(page.locator('#datum-note')).toContainText('changed from NAD27 to NAD83');
	await page.fill('#location', '04-12-017-20W2');  // the same spot in either
	await page.click('#form .main');
	await expect(page.locator('#result-lsd')).toHaveText('04-12-017-20W2');
	const land = await page.locator('#result-utm').textContent();
	await page.click('label:has([name=datum][value="83"])');
	await expect(page.locator('#result-utm')).toHaveText(land);
});

test('what a line, a heading or a link says about its datum comes first', async ({ page }) => {
	const { rows } = await list(page, 'A, NAD27, 13U, 527060, 5588240\nB, 13U, 527060, 5588240');
	expect((await rows()).map(utm)).toEqual([REGINA_MOVED, REGINA]);
	expect((await rows())[0][1 + NOTE]).toBe('Changed from NAD27 to NAD83.');
	await page.click('label:has([name=list-datum][value="27"])');
	expect((await rows()).map(utm)).toEqual([REGINA_MOVED, REGINA_MOVED]);
	await page.fill('#list-text', 'Hole\tE_NAD83\tN_NAD83\tZone\nH1\t527060\t5588240\t13');
	await page.click('#list-form .main');
	expect((await rows()).map(utm)).toEqual([REGINA]);
	await page.goto('./?q=13U 527060 5588240&datum=nad27');
	await expect(page.locator('#result-utm')).toHaveText(REGINA_MOVED.join(' '), { timeout: 20000 });
});

test('the notes say what to do, and warn about NAD27 only when it could be', async ({ page, context }) => {
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 50.4452, longitude: -104.6189 });
	let answers = false;  // whether the federal map answers, with a township around Regina
	await context.route(url => url.hostname !== 'localhost', route => answers && /sac-isc/.test(route.request().url())
		? route.fulfill({ json: { features: [{ attributes: { TWP: 17, RGE: 20, MERIDIAN: 'W2' }, geometry: { rings: [[[-104.75, 50.3975], [-104.6125, 50.3975], [-104.6125, 50.4848], [-104.75, 50.4848], [-104.75, 50.3975]]] } }] }, headers: { 'access-control-allow-origin': '*' } })
		: route.abort());
	const convert = async text => { await page.fill('#location', text); await page.click('#form .main'); await expect(page.locator('#results')).toBeVisible(); };
	const source = page.locator('#source'), datum = page.locator('#datum-note');
	await page.goto('./');
	await convert('50.4452, -104.6189');
	await expect(source).toContainText('The LSD is a rough estimate');
	await expect(datum).toContainText('older map');
	await convert('NAD83 13U 527060 5588240');  // it says which
	await expect(datum).not.toContainText('older map');
	await convert('48.8584 N, 2.2945 E');  // Paris never used it
	await expect(datum).not.toContainText('older map');
	await convert('04-12-017-20W2');
	await expect(source).toContainText('The coordinates are for the middle of the LSD');
	await expect(datum).not.toContainText('older map');
	answers = true;
	await page.click('#use-my-location');
	await expect(source).toContainText("The LSD is an estimate, worked out from the federal government's township map");
	await expect(page.locator('#status')).toContainText('Your location');
	await expect(datum).not.toContainText('older map');  // a phone never uses it
});
