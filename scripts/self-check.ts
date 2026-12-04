import assert from "node:assert/strict";
import airport from "../src/data/airport.json";
import { normalizeFeed } from "../src/lib/normalize";
import { lightingAt, solarElevation } from "../src/lib/lighting";
import { closedRunway, favoredDirection } from "../src/lib/runways";
import { phaseOf } from "../src/lib/aircraft";
import { busesAt, clockText, departuresAt } from "../src/lib/transit";
import { parseVrs } from "../src/lib/routes";

const south = airport.runways.find((runway) => runway.ref === "13R/31L");
const north = airport.runways.find((runway) => runway.ref === "13L/31R");
assert.ok(south && north, "both runways are present");
assert.ok(Math.abs(south.lengthM - 4106) < 30, `south runway length ${south.lengthM}`);
assert.ok(Math.abs(north.lengthM - 4100) < 30, `north runway length ${north.lengthM}`);
assert.equal(airport.terminals.find((terminal) => terminal.id === "a")?.status, "open");
assert.ok(airport.taxiways.length > 100);
assert.ok(airport.eggs.length >= 7);

const noon = new Date("2026-12-04T08:00:00Z");
const evening = new Date("2026-12-04T14:30:00Z");
const morning = new Date("2026-12-04T03:15:00Z");
const noonEl = solarElevation(noon, 24.433, 54.651);
const eveningEl = solarElevation(evening, 24.433, 54.651);
const morningEl = solarElevation(morning, 24.433, 54.651);
assert.ok(noonEl > 30 && noonEl < 60, `noon elevation ${noonEl}`);
assert.ok(eveningEl < 0, `evening elevation ${eveningEl}`);
assert.ok(morningEl > -5 && morningEl < 20, `morning elevation ${morningEl}`);
assert.equal(lightingAt(noon, 24.433, 54.651), "day");
assert.equal(lightingAt(evening, 24.433, 54.651), "night");

const stop = (icao: string, iata: string, location: string) => ({ icao, iata, location, name: `${location} airport` });
const auh = stop("OMAA", "AUH", "Abu Dhabi");
const jed = stop("OEJN", "JED", "Jeddah");
const bom = stop("VABB", "BOM", "Mumbai");
assert.equal(parseVrs({ _airports: [auh, jed] })?.destination?.iata, "JED");
assert.equal(parseVrs({ _airports: [jed, auh] })?.origin?.iata, "JED");
const via = parseVrs({ _airports: [bom, auh, jed] });
assert.deepEqual([via?.origin?.iata, via?.destination?.iata, via?.onward?.iata], ["BOM", "AUH", "JED"]);
assert.equal(parseVrs({ _airports: [auh, jed, bom] })?.destination?.iata, "JED");
assert.equal(parseVrs({ _airports: [auh] }), null);

assert.equal(favoredDirection(300, 14), "31");
assert.equal(favoredDirection(140, 12), "13");
assert.equal(favoredDirection(300, 3), "either");
assert.equal(closedRunway(new Date("2026-12-04T12:00:00Z")), "13L/31R");
assert.equal(closedRunway(new Date("2026-12-01T12:00:00Z")), "13R/31L");
assert.equal(closedRunway(new Date("2026-12-04T10:00:00Z")), null);

assert.equal(phaseOf({ onGround: true, altitudeFt: 0, gsKt: 1, vertRateFpm: 0, heading: 120, distanceNm: 0.2 }).phase, "parked");
assert.equal(phaseOf({ onGround: true, altitudeFt: 0, gsKt: 18, vertRateFpm: 0, heading: 120, distanceNm: 0.4 }).phase, "taxi");
assert.equal(phaseOf({ onGround: false, altitudeFt: 2200, gsKt: 150, vertRateFpm: -700, heading: 308, distanceNm: 6 }).phase, "approach");

const sample = normalizeFeed({
  aircraft: [
    {
      hex: "896461",
      flight: "ETD8MY ",
      r: "A6-APF",
      t: "A388",
      alt_baro: "ground",
      gs: 8,
      true_heading: 129,
      lat: 24.452,
      lon: 54.652,
      seen_pos: 1,
    },
    { hex: "896e1f", r: "TWR", t: "TWR", alt_baro: "ground", lat: 24.46, lon: 54.64 },
  ],
});
assert.equal(sample.length, 1);
assert.equal(sample[0].callsign, "ETD8MY");
assert.equal(sample[0].typeName, "Airbus A380-800");
assert.equal(sample[0].onGround, true);
assert.ok(Math.abs(sample[0].x) < 5000);
assert.equal(sample[0].vehicle, undefined);

const ground = normalizeFeed({
  aircraft: [
    { hex: "~896e4a", flight: "SWEEPER6", category: "C2", alt_baro: "ground", gs: 15, track: 90, lat: 24.443, lon: 54.65, seen_pos: 2 },
    { hex: "~896e50", flight: "LDR03   ", category: "C0", alt_baro: "ground", gs: 20, lat: 24.441, lon: 54.644, seen_pos: 2 },
    { hex: "896e41", r: "GND", t: "GND", category: "C2", alt_baro: "ground", gs: 9, lat: 24.449, lon: 54.661, seen_pos: 2 },
  ],
});
assert.deepEqual(
  ground.map((item) => item.vehicle),
  ["Runway sweeper", "Follow-me car", "Airside vehicle"],
);
assert.equal(ground[2].registration, "");
assert.ok(ground.every((item) => item.onGround));

const beforeSix = Date.parse("2026-12-04T01:58:00Z");
assert.ok(
  busesAt(beforeSix).some((bus) => bus.route === "A1" && bus.at === "17218"),
  "the first A1 waits at ECC before its 06:00 departure",
);
const nextAtTerminal = departuresAt("17220", beforeSix, 5);
assert.ok(nextAtTerminal.some((item) => item.route === "A1" && clockText(item.at) === "06:05"));
assert.ok(nextAtTerminal.every((item, i) => i === 0 || item.at >= nextAtTerminal[i - 1].at));
assert.ok(
  busesAt(Date.parse("2026-12-04T20:12:00Z")).some((bus) => bus.route === "N2"),
  "Friday's last N2 is still running after midnight",
);

console.log("self-check ok", {
  noonEl: Math.round(noonEl),
  morningEl: Math.round(morningEl),
  eveningEl: Math.round(eveningEl),
  taxiways: airport.taxiways.length,
});
