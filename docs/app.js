// ═════════════════════════════════════════════
// Looking up the official grids
// ═════════════════════════════════════════════
const Lookup = (function () {
	const ALBERTA = 'https://geospatial.alberta.ca/titan/rest/services/base/alberta_township_system/MapServer/20/query';
	const CANADA = 'https://geo.sac-isc.gc.ca/geomatics/rest/services/ATRIS_PRD/DOMINION_LAND_SURVEY_E/MapServer/2/query';

	async function ask(url, query) {
		const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 7000);
		try {
			const params = new URLSearchParams({ where: '1=1', returnGeometry: 'true', outSR: '4326', f: 'json', ...query });
			const answer = await (await fetch(url + '?' + params, { signal: stop.signal, referrerPolicy: 'no-referrer', credentials: 'omit' })).json();
			return answer.features || [];
		} catch (e) {
			return [];  // no signal, too slow or down: the caller tries the next source
		} finally {
			clearTimeout(timer);
		}
	}
	const at = (lat, lon) => ({ geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects' });
	const middle = ring => {  // centre of an outline's extent
		const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
		return { lon: (Math.min(...xs) + Math.max(...xs)) / 2, lat: (Math.min(...ys) + Math.max(...ys)) / 2 };
	};
	const metresApart = (a, b) => Math.hypot((a.lat - b.lat) * 111250, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));

	async function landToPoint(d) {
		const guess = Geo.calculate(d);
		if (d.meridian >= 4) {
			const { lsds } = Geo.partOf(d);
			const found = await ask(ALBERTA, { where: `M=${d.meridian} AND RGE=${d.range} AND TWP=${d.township} AND SEC=${d.section} AND LS IN (${lsds})`, outFields: 'LS,RA' });
			const own = found.filter(f => !(f.attributes.RA || '').trim() && f.geometry);
			if (own.length === lsds.length) return { ...middle(own.flatMap(f => f.geometry.rings[0])), from: 'alberta' };
		}
		const found = await ask(CANADA, { where: `TWP=${d.township} AND RGE=${d.range} AND MERIDIAN='W${d.meridian}'`, outFields: 'TWP,RGE,MERIDIAN' });
		if (found.length === 1 && found[0].geometry) {
			const p = Geo.inTownship(found[0].geometry.rings[0], d);
			if (metresApart(p, guess) < 7000) return { ...p, from: 'canada' };
		}
		return { ...guess, from: 'calculated' };
	}

	async function pointToLand(lat, lon) {
		if (!Geo.calculateLSD(lat, lon)) return null;
		if (lon < -109.9) {
			const found = await ask(ALBERTA, { ...at(lat, lon), outFields: 'M,RGE,TWP,SEC,LS,RA' });
			const road = f => !!(f.attributes.RA || '').trim();
			const hit = found.find(f => !road(f)) || found[0];
			if (hit && hit.attributes.LS) {
				const a = hit.attributes;
				return { land: { lsd: a.LS, section: a.SEC, township: a.TWP, range: a.RGE, meridian: a.M }, from: 'alberta', road: road(hit) };
			}
		}
		const found = await ask(CANADA, { ...at(lat, lon), outFields: 'TWP,RGE,MERIDIAN' });
		const a = found.length === 1 && found[0].attributes, west = a && /^W([1-6])$/.exec(a.MERIDIAN);
		if (west && found[0].geometry) {
			return { land: { ...Geo.fromTownship(found[0].geometry.rings[0], lat, lon), township: a.TWP, range: a.RGE, meridian: +west[1] }, from: 'canada' };
		}
		return { land: Geo.calculateLSD(lat, lon), from: 'calculated' };
	}

	return { landToPoint, pointToLand };
})();

// ═════════════════════════════════════════════
// The page
// ═════════════════════════════════════════════
(function () {
	const $ = id => document.getElementById(id);
	const SOURCES = {
		alberta: "Land grid: Alberta's official survey grid.",
		canada: 'Land grid: estimated from the federal township outline. Check it on the map.',
		calculated: 'Land grid: calculated only, because no official grid answered. It can be off by 200 m or more. Check it on the map.',
	};
	let now = null, turn = 0;  // turn: ignore answers to an older question

	// Apple Maps opens in a browser on Windows and Linux, but is no use on Android
	if (/Android/i.test(navigator.userAgent)) $('apple').hidden = true;

	for (let z = 7; z <= 22; z++) $('zone').add(new Option(z, z));

	function showUTM() {
		const u = Geo.toUTM(now.lat, now.lon, +$('zone').value || 0);
		$('utm').textContent = `${u.zone}${u.band} ${Math.round(u.easting)} ${Math.round(u.northing)}`;
	}

	function show(p) {
		now = p;
		const dd = `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, label = Geo.format(p.land);
		$('lsd-label').textContent = !p.land || p.land.lsd ? 'LSD' : p.land.quarter ? 'Quarter' : 'Section';
		$('lsd').textContent = label || 'Outside the grid';
		document.querySelector('[data-for=lsd]').hidden = !label;
		$('dd').textContent = dd;
		$('dms').textContent = Geo.formatDMS(p.lat, p.lon);
		showUTM();
		const at = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
		$('google').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(at);
		$('apple').href = 'https://maps.apple.com/?ll=' + at + '&q=' + encodeURIComponent(label || at);
		$('source').textContent = (p.road ? 'This is on a road allowance; the LSD shown is beside it. ' : '') + (SOURCES[p.from] || "LSDs only cover the Prairies and BC's Peace River area.");
		$('nearby').textContent = p.nearby && p.nearby.length ? 'It could also be ' + p.nearby.join(', ') + '.' : '';
		$('out').hidden = false;
	}

	async function run(asked, note) {
		const mine = ++turn;
		$('out').hidden = true;
		$('status').textContent = 'Looking it up…';
		let result;
		if (asked.land) {
			result = { ...await Lookup.landToPoint(asked.land), land: asked.land };
		} else {
			const { lat, lon } = asked.point, found = await Lookup.pointToLand(lat, lon);
			result = { lat, lon, ...(found || { land: null }) };
			if (result.from === 'calculated') result.nearby = Geo.neighbours(lat, lon, 150);
		}
		if (mine !== turn) return;
		$('zone').value = '';
		show(result);
		$('status').textContent = note || (asked.guessed ? 'Read the longitude as west.' : '');
	}

	function submit() {
		try {
			run(Geo.parse($('q').value));
		} catch (e) {
			turn++;
			$('out').hidden = true;
			$('status').textContent = e.message;
		}
	}

	$('form').addEventListener('submit', e => { e.preventDefault(); $('q').blur(); submit(); });
	$('zone').addEventListener('change', showUTM);

	$('here').addEventListener('click', () => {
		const mine = ++turn;
		$('out').hidden = true;
		$('status').textContent = 'Finding you…';
		navigator.geolocation.getCurrentPosition(p => {
			if (mine !== turn) return;
			const { latitude, longitude, accuracy } = p.coords;
			$('q').value = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
			run({ point: { lat: latitude, lon: longitude } }, `Your location, within about ${Math.max(1, Math.round(accuracy))} m.`);
		}, e => {
			if (mine === turn) $('status').textContent = e.code === 1 ? "Location is turned off for this site. Allow it in your browser's settings." : "Couldn't find your location. Try again outside.";
		}, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
	});

	document.querySelectorAll('.copy').forEach(button => button.addEventListener('click', async () => {
		try {
			await navigator.clipboard.writeText($(button.dataset.for).textContent);
			button.textContent = 'Copied';
		} catch (e) {
			button.textContent = 'Failed';
		}
		setTimeout(() => { button.textContent = 'Copy'; }, 1500);
	}));

	const q = new URLSearchParams(location.search).get('q');
	if (q) { $('q').value = q; submit(); }
})();
