# Coordinate Converter

Convert between Saskatchewan and Alberta legal land descriptions (LSD), latitude and longitude, and UTM, with links to Google and Apple Maps.

Live at **[raiwet.ca/coordinate-converter](https://raiwet.ca/coordinate-converter/)**, served by GitHub Pages from `docs/`.

## Before relying on it

- **It isn't a survey.** Don't use it for staking, licensing, or anything else that needs a legal one.
- **A land description gives its middle.** An LSD is about 400 m across, so a point worked out from one can be a couple of hundred metres from the spot that was meant.
- **How good the land grid is depends on where it came from.** Alberta's is the province's own survey grid. Saskatchewan's and Manitoba's are estimated by dividing up federal township outlines. With no signal, or in a pasted list, it's calculated from the survey's rules: most of Saskatchewan is within about 200 m, but a few spots are much further off, and Manitoba is rougher. The page says which one was used.
- **East of the Principal Meridian isn't covered.**
- **NAD83 and WGS84 are treated as the same,** which is good to about a metre or two.
- **Pick NAD27 if that's what the coordinates are in.** Older maps, claims and drill logs often use it. Read as NAD83, they'd be about 220 m off in UTM in Saskatchewan, and 40 to 60 m off in latitude and longitude. The page can't tell by itself, unless a line or a heading says so.
- **Moving NAD27 to NAD83 follows Natural Resources Canada's NTv2 grid,** kept in `nad27.js`. In Saskatchewan it's within about a metre of theirs. The rest of Canada has a coarser copy: usually within a metre or so, but over 30 m off in a few spots in the north. Use their own tool there.
- **NTv2 itself isn't perfect,** and local grids or old surveys can be off by more than any of this.
- **The answers are always in NAD83.** It doesn't turn NAD83 back into NAD27.
- **It relies on two free government map services,** one from Alberta and one federal. If one moves or shuts down, it falls back on the calculated grid. To look something up, the location is sent to them.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | The page |
| `docs/assets/css/style.css` | This tool's own styles |
| `docs/assets/js/nad27.js` | How far NAD27 is from NAD83, across Canada. Made by `tests/make-nad27.py` from the official grid: don't edit it by hand |
| `docs/assets/js/math.js` | The math |
| `docs/assets/js/app.js` | Looking up the official grids, and converting one location |
| `docs/assets/js/list.js` | Reading a pasted list, and writing it out as a table, CSV, KML or GPX |
| `docs/assets/js/list-page.js` | The Multiple tab |
| `docs/assets/svg/icon.svg`, `docs/assets/png/icon.png` | Its icon (the PNG is for home screens) |

## Tests

The tests check that it opens without errors, can be installed, works offline, opens its Guide, and does its job. They run on GitHub after every push.

To run them on your own computer (needs Node):

```
cd tests
git clone https://github.com/raiwet/raiwet.github.io .site
npm ci
npx playwright install chromium
npx playwright test
```

## Shared files

It also loads files shared by all the tools from the main site (raiwet.github.io), by
dated release. This one uses **2026-12-23**:

- `/projects/assets/css/2026-12-23/tool.css` and `scroll.css`: the base look and scroll bars
- `/projects/assets/js/2026-12-23/look.js`: the site's look when opened from raiwet.ca
- `/projects/assets/css/2026-12-23/popup.css` and `/projects/assets/js/2026-12-23/popup.js`: the Guide pop-up

To move it to a newer release, change `2026-12-23` in `docs/index.html` and check the
tool still looks and works right. Details are in the main site's
`docs/projects/assets/js/README.md`.

Your data is saved in the browser on raiwet.ca, so it isn't affected by which repo
serves the page.
