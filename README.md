# Tiny AUH

A small live model of Zayed International Airport in Abu Dhabi. Real aircraft move across a miniature of the field: Terminal A between the runways, the closed southern terminals, taxiways, and the tower. There is no air traffic control audio. That feed is not available, so a dotted line ahead of a taxiing aircraft is only a guess from its heading.

## Run it

```bash
npm install
npm run dev
```

The dev server listens on port 4317. Open the page, then scroll or pinch to move around the field. Search by flight, callsign, or registration. TV mode follows an arrival, a departure, or something taxiing. The collection is stored in this browser.

`npm run check` runs the geometry and schedule checks. `npm run lint` runs ESLint.

## What is live

- Aircraft positions come from [adsb.fi](https://adsb.fi/), with [adsb.lol](https://adsb.lol/) as a fallback. The picture is a few seconds behind the sky so the motion can stay smooth.
- Scheduled routes come from [adsbdb](https://www.adsbdb.com/). They are schedules, not clearances.
- Weather is the METAR and TAF for OMAA from the Aviation Weather Center.
- The map is compiled from OpenStreetMap. Runway lengths, the maintenance windows, and the reference point follow the UAE GCAA AIP.

Ground vehicles, fire trucks, palms, and the windsock are scenery.

This project is not affiliated with Abu Dhabi Airports or Etihad Airways.
