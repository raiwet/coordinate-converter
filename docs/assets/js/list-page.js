// ═════════════════════════════════════════════
// The Multiple tab. Everything is worked out on this device, unless "Use the official grid" is tapped.
// ═════════════════════════════════════════════
(function () {
	const $ = id => document.getElementById(id);
	const MOST_LINES = 1000;  // converted at a time: it's all on this device, so this only keeps an old phone from stalling
	const MOST_LOOKUPS = 20;  // sent to the map services at a time: they're free public services, so go easy on them
	const AT_ONCE = 3;  // questions to them at once
	const isNAD27 = () => document.querySelector('[name=list-datum]:checked').value === '27';
	let rows = [], latestList = 0;

	for (let z = 7; z <= 22; z++) $('list-zone').add(new Option(z, z));

	function draw() {
		$('list-rows').replaceChildren(...rows.map(r => {
			const tr = document.createElement('tr');
			if (r.error) {
				tr.className = 'unread';
				const name = tr.insertCell(), problem = tr.insertCell(), what = document.createElement('b'), text = document.createElement('span');
				name.textContent = r.name || `Line ${r.number}`;
				problem.colSpan = List.COLUMNS.length - 1;
				what.textContent = r.error;
				text.textContent = r.text;
				problem.append(what, ' ', text);
			} else {
				for (const [, key] of List.COLUMNS) tr.insertCell().textContent = r[key] || (key === 'name' ? `Line ${r.number}` : '');
			}
			return tr;
		}));
	}

	function summarize() {
		const good = rows.filter(r => r.point).length, bad = rows.length - good;
		$('list-status').textContent = !rows.length ? 'Paste some locations first.'
			: `${good} of ${rows.length} converted.` + (bad ? ` ${bad === 1 ? '1 line needs' : `${bad} lines need`} a look, shown in the table.` : '');
	}

	function convert() {
		latestList++;
		const lines = $('list-text').value.split('\n').filter(line => line.trim()).length;
		if (lines > MOST_LINES) {
			rows = [];
			$('list-results').hidden = $('list-zone-row').hidden = true;
			$('list-status').textContent = `That's ${lines.toLocaleString('en-CA')} lines. Paste up to ${MOST_LINES.toLocaleString('en-CA')} at a time.`;
			return;
		}
		const result = List.read($('list-text').value, +$('list-zone').value || 0, isNAD27());
		rows = result.rows;
		$('list-zone-row').hidden = !result.needsZone;
		$('list-results').hidden = !rows.length;
		const good = rows.filter(r => r.point).length;
		for (const id of ['list-copy', 'list-csv', 'list-kml', 'list-gpx']) $(id).disabled = !good;
		$('list-official').disabled = !good || good > MOST_LOOKUPS;
		$('list-source').textContent = 'Any LSDs here, and coordinates worked out from an LSD, are rough estimates made on this device. In Saskatchewan most are within about 200 m, but a few are much further off. For closer ones, tap Use the official grid below.';
		draw();
		summarize();
	}

	// Ask the map services about each line, a few at a time
	async function useOfficialGrid() {
		const mine = ++latestList, waiting = rows.filter(r => r.point), total = waiting.length, from = { alberta: 0, canada: 0, calculated: 0 };
		let done = 0;
		$('list-official').disabled = true;
		const work = async () => {
			for (let r = waiting.shift(); r; r = waiting.shift()) {
				if (r.land) {
					const found = await Lookup.landToPoint(r.land);
					if (mine !== latestList) return;
					r.point = { lat: found.lat, lon: found.lon };
					List.finish(r);
					from[found.from]++;
				} else {
					const found = await Lookup.pointToLand(r.point.lat, r.point.lon);
					if (mine !== latestList) return;
					if (found) { r.lsd = Geo.format(found.land); from[found.from]++; if (found.road) r.note = 'On a road allowance; the LSD is beside it.'; }
				}
				$('list-status').textContent = `Looking up ${++done} of ${total}…`;
			}
		};
		await Promise.all(Array.from({ length: AT_ONCE }, work));
		if (mine !== latestList) return;
		draw();
		summarize();
		$('list-official').disabled = false;
		$('list-source').textContent = [
			from.alberta && `${from.alberta} from Alberta's official survey grid.`,
			from.canada && `${from.canada} estimated from the federal government's township map. Near an edge, the right LSD could be the one next to it.`,
			from.calculated && `${from.calculated} still a rough estimate, because the government's map didn't answer. Try again with a better signal.`,
		].filter(Boolean).join(' ') || 'None of these are on the land grid.';
	}

	function download(name, type, text) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type }));
		link.download = name;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	}

	$('list-form').addEventListener('submit', e => { e.preventDefault(); $('list-text').blur(); convert(); });
	$('list-zone').addEventListener('change', convert);
	document.querySelectorAll('[name=list-datum]').forEach(choice => choice.addEventListener('change', () => { if (!$('list-results').hidden) convert(); }));
	$('list-official').addEventListener('click', useOfficialGrid);
	$('list-csv').addEventListener('click', () => download('locations.csv', 'text/csv', List.toCSV(rows)));
	$('list-kml').addEventListener('click', () => download('locations.kml', 'application/vnd.google-earth.kml+xml', List.toKML(rows)));
	$('list-gpx').addEventListener('click', () => download('locations.gpx', 'application/gpx+xml', List.toGPX(rows)));
	$('list-copy').addEventListener('click', async () => {
		try {
			await navigator.clipboard.writeText(List.toTabs(rows));
			$('list-copy').textContent = 'Copied';
		} catch (e) {
			$('list-copy').textContent = 'Failed';
		}
		setTimeout(() => { $('list-copy').textContent = 'Copy table'; }, 1500);
	});
})();
