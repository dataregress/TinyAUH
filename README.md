# TinyAUH

A small live model of Zayed International Airport in Abu Dhabi. Real aircraft taxi, take off, and land on an illustrated model of the field, with Terminal A and the other buildings drawn as shaded 3D blocks. Airside vehicles that carry transponders drive around between them, and the public buses that serve the airport run to their timetable. The airport sits in a hole in the clouds, and at night the taxiway centrelines, runway edges, and aprons light up. There is no air traffic control audio because that feed is not available.

Visit here: https://tinyauh.apps.grok.bot

## Run it

```bash
npm install
npm run dev
```

The dev server listens on port 4317. Drag to pan, scroll or pinch to zoom, and double-click or double-tap to zoom in (shift-double-click zooms out). The map opens tilted at an angle; the 2D button looks straight down and 3D tilts it back. All the controls sit in a column on the right. The top rail holds search by flight, callsign, or registration (or press `/`), the arrivals and departures board (pick a flight to fly to it), TV mode, which follows an arrival, a departure, or something taxiing (`T`), and back to the airport (`0` or `H`), which stops following and glides the camera home. The collection, weather, and airport notes are below them. Zoom, 2D/3D, and lighting are in the card beneath it. The sun-and-moon button cycles the lighting: auto (follows Abu Dhabi time), day, dusk, and night. Click a bus, a yellow or red airside vehicle, or a teal bus-stop sign for details; a stop lists its next buses. The collection is stored in this browser.

`npm run check` runs the geometry and schedule checks. `npm run lint` runs ESLint. `npx tsx scripts/motion-replay.ts http://127.0.0.1:4317 40` records 40 seconds of live traffic and replays it through the motion code, printing the largest per-frame step for each aircraft.

## How the motion works

The browser asks for traffic every two seconds. Each position carries its own report age, so a fix is placed at the moment the aircraft sent it, not when it was fetched. Aircraft are drawn 1.2 seconds behind the wall clock along a Hermite curve through their fixes, with their reported speed and track as tangents. Between fixes they keep moving at their reported speed. When a new fix disagrees, the difference bleeds away at no more than the aircraft's own pace. On the ground, an aircraft that has run ahead of its real position waits rather than rolling backwards. Taxiing aircraft are pulled onto the nearest taxiway or runway centreline when their heading agrees.

## What is live

- Aircraft positions come from [adsb.fi](https://adsb.fi/), with [adsb.lol](https://adsb.lol/) as a fallback. Both rely on volunteer receivers, so an aircraft with its transponder off or out of a receiver's view will not appear.
- Airside vehicles come from the same feed. Some airport vehicles (sweepers, follow-me cars, lighting vans) broadcast ADS-B with a surface-vehicle category (C0–C2) or a `GND` type. They are drawn without being snapped to taxiways, kept out of the board, TV mode, and the collection, and named by a guess from their callsign. Fixed `TWR` transmitters are ignored. Most ramp equipment does not broadcast, so only a few appear.
- Buses are scheduled, not live. Abu Dhabi publishes no live bus positions, so routes A1, A2, A10, A40, K4, and N2 are placed from the [Abu Dhabi Mobility](https://admobility.gov.ae/) route timetables (effective 20 March 2026, weekday and weekend) along OpenStreetMap roads. Each bus pulls in a little before its timetabled time and leaves on it. `scripts/parse_timetables.py` reads the route PDFs and `scripts/build_transit.py` routes each direction over the road network (`scripts/transit.overpassql`) into `src/data/transit.json`; the usage is at the top of each script.
- Flight routes are only looked up for callsigns the live feed is showing, and upstream lookups are capped at 60 a minute across all visitors.
- Arrivals and departures are aircraft within 200 nm whose scheduled route ends or starts at AUH. Routes come from the community-maintained [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data) (served by adsb.lol), which is corrected as airlines change schedules; [adsbdb](https://www.adsbdb.com/) fills in airline names and any callsign VRS does not know, but its routes can be years out of date. Nearby aircraft without a known route are sorted by whether they are climbing or descending, and are marked as guesses.
- The illustration is painted in the browser into cached 512 px tiles from `public/scenery.json`, which `scripts/build_scenery.py` compiles from an OpenStreetMap extract (`scripts/scenery.overpassql`): buildings with heights, roads, parking, palms, sand, and water.
- Weather is the METAR and TAF for OMAA from the Aviation Weather Center.
- Taxiways, aprons, and labels are compiled from OpenStreetMap. Runway lengths, the maintenance windows, and the reference point follow the UAE GCAA AIP.

This project is not affiliated with Abu Dhabi Airports or Etihad Airways.
