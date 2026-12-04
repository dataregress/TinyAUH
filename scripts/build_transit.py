"""Build src/data/transit.json: scheduled public buses around Zayed International.

Usage:
  python3 scripts/parse_timetables.py <pdf dir> > /tmp/timetables.json
  curl -A "TinyAUH/1.0 (scenery build)" -H "Accept: application/json" \
    --data-urlencode data@scripts/transit.overpassql \
    https://overpass-api.de/api/interpreter -o /tmp/roads.json
  python3 scripts/build_transit.py /tmp/timetables.json /tmp/roads.json > src/data/transit.json

Timetables are the Abu Dhabi Mobility route PDFs (BusService<ROUTE>.pdf).
Roads are OpenStreetMap. Each route direction gets one road path from where it
leaves the clouds, through its airport stops, to where it vanishes again.
"""

import heapq
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AIRPORT = json.loads((ROOT / "src/data/airport.json").read_text())
ARP = AIRPORT["arp"]
M_LAT = AIRPORT["metersPerDegree"]["lat"]
M_LON = AIRPORT["metersPerDegree"]["lon"]

# Must match the hole in src/components/map/clouds.ts.
HOLE_CENTER = (-150.0, 1050.0)
HOLE_AXIS = math.radians(128)
HOLE_ALONG = 4700.0
HOLE_ACROSS = 3500.0
CLIP = 1.3

STOPS = {
    "17218": ("ECC (Etihad Crew Centre)", (-2016, 1839)),
    "17220": ("Terminal A arrivals", (-1094, 2298)),
    "17221": ("Terminal A departures", (-1062, 2299)),
    "17210": ("Terminal 1+3", (-601, -728)),
    "17204": ("Cargo Terminal", (178, -1076)),
    "17200": ("Terminal 2", (630, -1440)),
    "17224": ("Etihad Airways Engineering", (-1776, 50)),
    "17216": ("Presidential Flight", (-2400, 190)),
    "17007": ("Etihad Airways HQ, Al Mireef St", (-3754, 1451)),
    "16021": ("Al Zeina, Al Rahah", (-3462, 2611)),
}

# Points well under the clouds in the direction a route goes next.
GATES = {
    "west": (-6800, 1500),
    "east": (5470, 3540),
    "north": (900, 6300),
}

PATTERNS = [
    ("A1", "to Al Zahiyah", ["17218", "17220", "17007", "west"]),
    ("A1", "from Al Zahiyah", ["west", "17007", "17221", "17218"]),
    ("A2", "to Khalifa Street", ["17218", "17220", "17007", "west"]),
    ("A2", "from Khalifa Street", ["west", "17007", "17221", "17218"]),
    ("A10", "to MBZ City", ["17218", "17220", "west"]),
    ("A10", "from MBZ City", ["west", "17221", "17218"]),
    ("A40", "to Al Shahama", ["east", "17220", "17218", "north"]),
    ("A40", "to Baniyas", ["north", "17220", "17218", "east"]),
    ("K4", "to Terminal 2", ["west", "16021", "17221", "17218", "17210", "17204", "17200"]),
    ("K4", "to Khalifa City", ["17200", "17204", "17210", "17224", "17216", "17218", "17220", "16021", "west"]),
    ("N2", "to Al Zahiyah", ["17218", "17220", "west"]),
    ("N2", "from Al Zahiyah", ["west", "17221", "17218"]),
]

SPEED = {
    "motorway": 27, "trunk": 24, "primary": 19, "secondary": 16, "tertiary": 13,
    "motorway_link": 15, "trunk_link": 14, "primary_link": 13, "secondary_link": 12,
    "tertiary_link": 11, "unclassified": 11, "residential": 8, "living_street": 5,
    "service": 6, "busway": 12,
}
MAJOR = {"motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link"}


def xy(lat, lon):
    return ((lon - ARP["lon"]) * M_LON, (lat - ARP["lat"]) * M_LAT)


def hole_distance(x, y):
    dx = x - HOLE_CENTER[0]
    dy = y - HOLE_CENTER[1]
    ux, uy = math.sin(HOLE_AXIS), math.cos(HOLE_AXIS)
    return math.hypot((dx * ux + dy * uy) / HOLE_ALONG, (dx * uy - dy * ux) / HOLE_ACROSS)


def build_graph(roads):
    coords = {}
    edges = {}
    classes = {}

    def node(point):
        key = (round(point["lat"], 7), round(point["lon"], 7))
        if key not in coords:
            coords[key] = xy(*key)
            edges[key] = []
            classes[key] = set()
        return key

    for way in roads["elements"]:
        tags = way.get("tags", {})
        kind = tags.get("highway")
        if kind not in SPEED or len(way.get("geometry", [])) < 2:
            continue
        oneway = tags.get("oneway")
        forward = True
        backward = not (oneway in ("yes", "true", "1") or tags.get("junction") in ("roundabout", "circular")
                        or (kind in ("motorway", "motorway_link") and oneway != "no"))
        if oneway == "-1":
            forward, backward = False, True
        keys = [node(point) for point in way["geometry"]]
        for key in keys:
            classes[key].add(kind)
        for a, b in zip(keys, keys[1:]):
            length = math.dist(coords[a], coords[b])
            cost = length / SPEED[kind]
            if forward:
                edges[a].append((b, cost))
            if backward:
                edges[b].append((a, cost))
    return coords, edges, classes


def dijkstra(edges, start, goals):
    best = {start: 0.0}
    prev = {}
    queue = [(0.0, start)]
    while queue:
        cost, here = heapq.heappop(queue)
        if here in goals:
            path = [here]
            while path[-1] in prev:
                path.append(prev[path[-1]])
            return path[::-1]
        if cost > best.get(here, math.inf):
            continue
        for there, step in edges[here]:
            total = cost + step
            if total < best.get(there, math.inf):
                best[there] = total
                prev[there] = here
                heapq.heappush(queue, (total, there))
    return None


def candidates(coords, classes, point, major=False, limit=12):
    ranked = sorted(
        (math.dist(point, at), key)
        for key, at in coords.items()
        if not major or classes[key] & MAJOR
    )
    return [key for _, key in ranked[:limit]]


def route_path(coords, edges, classes, anchors):
    """Shortest-time road path through each anchor in turn, with the arc position of every stop."""
    choices = []
    for anchor in anchors:
        if anchor in GATES:
            choices.append(candidates(coords, classes, GATES[anchor], major=True, limit=6))
        else:
            choices.append(candidates(coords, classes, STOPS[anchor][1]))
    current = None
    for first in choices[0]:
        if dijkstra(edges, first, set(choices[1])):
            current = first
            break
    if current is None:
        raise SystemExit(f"no start for {anchors}")
    nodes = [current]
    stop_nodes = {0: current}
    for index in range(1, len(anchors)):
        leg = dijkstra(edges, current, set(choices[index]))
        if leg is None:
            raise SystemExit(f"no road from {anchors[index - 1]} to {anchors[index]}")
        nodes.extend(leg[1:])
        current = leg[-1]
        stop_nodes[index] = len(nodes) - 1
    stop_nodes[0] = 0
    points = [coords[key] for key in nodes]
    marks = [stop_nodes[i] for i in range(len(anchors))]
    return clip(points, marks, anchors)


def clip(points, marks, anchors):
    start = 0
    end = len(points) - 1
    if anchors[0] in GATES:
        i = marks[1]
        while i > 0 and hole_distance(*points[i]) < CLIP:
            i -= 1
        start = i
    if anchors[-1] in GATES:
        i = marks[-2]
        while i < len(points) - 1 and hole_distance(*points[i]) < CLIP:
            i += 1
        end = i
    kept = points[start : end + 1]
    stop_index = [m - start for a, m in zip(anchors, marks) if a not in GATES]
    return dedupe(kept, stop_index)


def dedupe(points, stop_index):
    out = []
    remap = {}
    for i, point in enumerate(points):
        if out and math.dist(out[-1], point) < 0.5:
            remap[i] = len(out) - 1
            continue
        remap[i] = len(out)
        out.append(point)
    keep = set(remap[i] for i in stop_index)
    kept = simplify(out, keep, 1.5)
    simple = [out[i] for i in kept]
    arcs = [0.0]
    for a, b in zip(simple, simple[1:]):
        arcs.append(arcs[-1] + math.dist(a, b))
    position = {index: i for i, index in enumerate(kept)}
    stops_at = [round(arcs[position[remap[i]]], 1) for i in stop_index]
    return [[round(x, 1), round(y, 1)] for x, y in simple], stops_at


def simplify(points, keep, tolerance):
    if len(points) < 3:
        return list(range(len(points)))
    flags = [False] * len(points)
    flags[0] = flags[-1] = True
    for i in keep:
        flags[i] = True
    pinned = [i for i, flag in enumerate(flags) if flag]
    for a, b in zip(pinned, pinned[1:]):
        stack = [(a, b)]
        while stack:
            lo, hi = stack.pop()
            if hi - lo < 2:
                continue
            (x1, y1), (x2, y2) = points[lo], points[hi]
            length = math.hypot(x2 - x1, y2 - y1) or 1e-9
            worst, at = 0.0, lo
            for i in range(lo + 1, hi):
                x, y = points[i]
                d = abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / length
                if d > worst:
                    worst, at = d, i
            if worst > tolerance:
                flags[at] = True
                stack.append((lo, at))
                stack.append((at, hi))
    return [i for i, flag in enumerate(flags) if flag]


def merge_sections(sections):
    """Timetable pages split a direction into chunks; gather them by route, direction and day."""
    merged = {}
    for section in sections:
        key = (section["route"], section["names"][0], section["names"][-1], section["day"])
        entry = merged.setdefault(key, {"codes": section["codes"], "trips": []})
        entry["trips"].extend(section["trips"])
    return merged


def main(timetable_path, roads_path):
    sections = merge_sections(json.loads(Path(timetable_path).read_text()))
    coords, edges, classes = build_graph(json.loads(Path(roads_path).read_text()))
    paths = {}
    patterns = []
    trips = {"weekday": [], "weekend": []}
    for route, title, anchors in PATTERNS:
        stops = [a for a in anchors if a not in GATES]
        key = tuple(anchors)
        if key not in paths:
            points, marks = route_path(coords, edges, classes, anchors)
            paths[key] = {"points": points, "marks": marks}
        pattern_index = len(patterns)
        patterns.append({
            "route": route,
            "title": title,
            "path": list(paths).index(key),
            "stops": stops,
            "entersFromClouds": anchors[0] in GATES,
            "leavesIntoClouds": anchors[-1] in GATES,
        })
        found = 0
        for (name, first, last, day), entry in sections.items():
            if name != route:
                continue
            codes = entry["codes"]
            present = [c for c in codes if c in STOPS]
            if present != stops:
                continue
            columns = [codes.index(code) for code in stops]
            for trip in entry["trips"]:
                times = [trip[c] for c in columns]
                if any(t is None for t in times):
                    continue
                for i in range(1, len(times)):
                    while times[i] < times[i - 1]:
                        times[i] += 1440
                trips[day].append([pattern_index, *times])
                found += 1
        if not found:
            raise SystemExit(f"no trips for {route} {title}")
        print(f"{route} {title}: {found} trips, path {round(paths[key]['marks'][-1])} m to last stop", file=sys.stderr)
    for day in trips:
        trips[day].sort(key=lambda row: row[1])
    out = {
        "source": "Abu Dhabi Mobility route timetables (effective 20 March 2026); roads © OpenStreetMap contributors, ODbL",
        "stops": [{"code": code, "name": name, "x": x, "y": y} for code, (name, (x, y)) in STOPS.items()],
        "paths": list(paths.values()),
        "patterns": patterns,
        "trips": trips,
    }
    json.dump(out, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
