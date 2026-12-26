// ═════════════════════════════════════════════
// Looking up the official grids
// ═════════════════════════════════════════════
const Lookup = (function () {
	const ALBERTA = 'https://geospatial.alberta.ca/titan/rest/services/base/alberta_township_system/MapServer/20/query';
	const CANADA = 'https://geo.sac-isc.gc.ca/geomatics/rest/services/ATRIS_PRD/DOMINION_LAND_SURVEY_E/MapServer/2/query';

	async function askService(url, query) {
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
	const pointQuery = (lat, lon) => ({ geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects' });
	const middle = ring => {  // centre of an outline's extent
		const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
		return { lon: (Math.min(...xs) + Math.max(...xs)) / 2, lat: (Math.min(...ys) + Math.max(...ys)) / 2 };
	};
	const metresApart = (a, b) => Math.hypot((a.lat - b.lat) * 111250, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));

	async function landToPoint(land) {
		const guess = Geo.calculate(land);
		if (land.meridian >= 4) {
			const { lsds } = Geo.partOf(land);
			const found = await askService(ALBERTA, { where: `M=${land.meridian} AND RGE=${land.range} AND TWP=${land.township} AND SEC=${land.section} AND LS IN (${lsds})`, outFields: 'LS,RA' });
			const own = found.filter(f => !(f.attributes.RA || '').trim() && f.geometry);
			if (own.length === lsds.length) return { ...middle(own.flatMap(f => f.geometry.rings[0])), from: 'alberta' };
		}
		const found = await askService(CANADA, { where: `TWP=${land.township} AND RGE=${land.range} AND MERIDIAN='W${land.meridian}'`, outFields: 'TWP,RGE,MERIDIAN' });
		if (found.length === 1 && found[0].geometry) {
			const p = Geo.inTownship(found[0].geometry.rings[0], land);
			if (metresApart(p, guess) < 7000) return { ...p, from: 'canada' };
		}
		return { ...guess, from: 'calculated' };
	}

	async function pointToLand(lat, lon) {
		if (!Geo.calculateLSD(lat, lon)) return null;
		if (lon < -109.9) {
			const found = await askService(ALBERTA, { ...pointQuery(lat, lon), outFields: 'M,RGE,TWP,SEC,LS,RA' });
			const road = f => !!(f.attributes.RA || '').trim();
			const hit = found.find(f => !road(f)) || found[0];
			if (hit && hit.attributes.LS) {
				const a = hit.attributes;
				return { land: { lsd: a.LS, section: a.SEC, township: a.TWP, range: a.RGE, meridian: a.M }, from: 'alberta', road: road(hit) };
			}
		}
		const found = await askService(CANADA, { ...pointQuery(lat, lon), outFields: 'TWP,RGE,MERIDIAN' });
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
	// Where the answer came from, and what to do about it. An LSD was either worked out, or typed in to get its coordinates.
	function sourceNote(point, wasTyped) {
		if (!point.from) return "LSDs only cover the Prairies and BC's Peace River area.";
		const name = $('lsd-label').textContent === 'LSD' ? 'LSD' : $('lsd-label').textContent.toLowerCase();
		if (wasTyped) return `The coordinates are for the middle of the ${name}. ` + {
			alberta: "They're from Alberta's official survey grid.",
			canada: "They're an estimate, worked out from the federal government's township map. Open Google Maps or Apple Maps above to see if it's the spot you expect.",
			calculated: "They're a rough estimate, because the government's map didn't answer, and can be off by 200 m or more. Try again with a better signal, or open Google Maps or Apple Maps above to see if it's the spot you expect.",
		}[point.from];
		return (point.road ? 'This spot is on a road allowance, so the LSD shown is the one beside it. ' : '') + {
			alberta: "The LSD is from Alberta's official survey grid.",
			canada: "The LSD is an estimate, worked out from the federal government's township map. If you're near the edge of one, it could be the one next to it. For anything legal, check a survey plan.",
			calculated: "The LSD is a rough estimate, because the government's map didn't answer. It can be off by 200 m or more. Try again with a better signal, and for anything legal, check a survey plan.",
		}[point.from];
	}

	// Which NAD the answers are in, and a warning only for coordinates that could be in the older one
	const IN_NAD83 = 'Everything here is in NAD83, which matches GPS and phones to within a metre or two.';
	function datumNote(asked, isFromPhone) {
		if (asked.isNAD27) return 'Your coordinates were changed from NAD27 to NAD83. ' + IN_NAD83;
		const isSure = asked.land || isFromPhone || Geo.datumIn($('location').value) || !NAD27.toNAD83(asked.point);
		return isSure ? IN_NAD83 : IN_NAD83 + ' Did yours come from an older map or drill log? They often use NAD27, an older system, and the spot shown could be about 200 m off. If so, tap NAD27 above.';
	}

	const isNAD27 = () => document.querySelector('[name=datum]:checked').value === '27';
	let shownPoint = null, latestRequest = 0;  // turn: ignore answers to an older question

	// Apple Maps opens in a browser on Windows and Linux, but is no use on Android
	if (/Android/i.test(navigator.userAgent)) $('apple-maps').hidden = true;

	for (let z = 7; z <= 22; z++) $('utm-zone').add(new Option(z, z));

	function showUTM() {
		const u = Geo.toUTM(shownPoint.lat, shownPoint.lon, +$('utm-zone').value || 0);
		$('result-utm').textContent = `${u.zone}${u.band} ${Math.round(u.easting)} ${Math.round(u.northing)}`;
	}

	function show(point, wasTyped) {
		shownPoint = point;
		const dd = `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`, label = Geo.format(point.land);
		$('lsd-label').textContent = !point.land || point.land.lsd ? 'LSD' : point.land.quarter ? 'Quarter' : 'Section';
		$('result-lsd').textContent = label || 'Outside the grid';
		document.querySelector('[data-for=result-lsd]').hidden = !label;
		$('result-decimal').textContent = dd;
		$('result-dms').textContent = Geo.formatDMS(point.lat, point.lon);
		showUTM();
		const pointQuery = `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`;
		$('google-maps').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(pointQuery);
		$('apple-maps').href = 'https://maps.apple.com/?ll=' + pointQuery + '&q=' + encodeURIComponent(label || pointQuery);
		$('source').textContent = sourceNote(point, wasTyped);
		$('nearby').textContent = point.nearby && point.nearby.length ? 'It could also be one next to it: ' + point.nearby.join(', ') + '.' : '';
		$('results').hidden = false;
	}

	async function convert(asked, phoneNote) {
		const mine = ++latestRequest;
		$('results').hidden = true;
		$('status').textContent = 'Looking it up…';
		let result;
		if (asked.land) {
			result = { ...await Lookup.landToPoint(asked.land), land: asked.land };
		} else {
			const { lat, lon } = asked.point, found = await Lookup.pointToLand(lat, lon);
			result = { lat, lon, ...(found || { land: null }) };
			if (result.from === 'calculated') result.nearby = Geo.neighbours(lat, lon, 150);
		}
		if (mine !== latestRequest) return;
		$('utm-zone').value = '';
		show(result, !!asked.land);
		$('datum-note').textContent = datumNote(asked, !!phoneNote);
		$('status').textContent = phoneNote || (asked.guessed ? 'Your longitude had no minus sign or W, so it was read as west.' : '');
	}

	function submit() {
		try {
			convert(Geo.parse($('location').value, isNAD27()));
		} catch (e) {
			latestRequest++;
			$('results').hidden = true;
			$('status').textContent = e.message;
		}
	}

	$('form').addEventListener('submit', e => { e.preventDefault(); $('location').blur(); submit(); });
	$('utm-zone').addEventListener('change', showUTM);

	$('use-my-location').addEventListener('click', () => {
		const mine = ++latestRequest;
		$('results').hidden = true;
		$('status').textContent = 'Finding you…';
		navigator.geolocation.getCurrentPosition(p => {
			if (mine !== latestRequest) return;
			const { latitude, longitude, accuracy } = p.coords;
			document.querySelector('[name=datum][value="83"]').checked = true;  // a phone's location is
			$('location').value = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
			convert({ point: { lat: latitude, lon: longitude } }, `Your location, within about ${Math.max(1, Math.round(accuracy))} m.`);
		}, e => {
			if (mine === latestRequest) $('status').textContent = e.code === 1 ? "Location is turned off for this site. Allow it in your browser's settings." : "Couldn't find your location. Try again outside.";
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

	document.querySelectorAll('[name=datum]').forEach(choice => choice.addEventListener('change', () => { if (!$('results').hidden) submit(); }));

	const options = new URLSearchParams(location.search), asked = options.get('q');
	if (/27$/.test(options.get('datum') || '')) document.querySelector('[name=datum][value="27"]').checked = true;
	if (asked) { $('location').value = asked; submit(); }
})();
