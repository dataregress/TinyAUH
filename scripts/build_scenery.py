"""Compile OpenStreetMap extras around OMAA into public/scenery.json.

Input: an Overpass `out geom` dump (see scripts/scenery.overpassql).
Usage: python3 scripts/build_scenery.py omaa-extra.json
"""

import json
import math
import sys

AIRPORT = json.load(open("src/data/airport.json"))
ARP = AIRPORT["arp"]
M_LAT = AIRPORT["metersPerDegree"]["lat"]
M_LON = AIRPORT["metersPerDegree"]["lon"]

# Same hole as the cloud ring in src/components/map/clouds.ts.
CENTER = (-150.0, 1050.0)
AXIS = math.radians(128)
SEMI_ALONG = 4700.0
SEMI_ACROSS = 3500.0
KEEP = 1.42

ROAD_CLASS = {
    "motorway": 0,
    "trunk": 0,
    "primary": 1,
    "secondary": 2,
    "tertiary": 3,
    "motorway_link": 3,
    "trunk_link": 3,
    "primary_link": 3,
    "secondary_link": 4,
    "tertiary_link": 4,
    "unclassified": 4,
    "residential": 5,
    "service": 6,
}


def xy(point):
    return ((point["lon"] - ARP["lon"]) * M_LON, (point["lat"] - ARP["lat"]) * M_LAT)


def ring_metric(x, y):
    dx, dy = x - CENTER[0], y - CENTER[1]
    ux, uy = math.sin(AXIS), math.cos(AXIS)
    along = (dx * ux + dy * uy) / SEMI_ALONG
    across = (dx * uy - dy * ux) / SEMI_ACROSS
    return math.hypot(along, across)


def visible(points):
    return any(ring_metric(x, y) < KEEP for x, y in points[:: max(1, len(points) // 12)] + [points[-1]])


def simplify(points, tolerance):
    if len(points) < 3:
        return points
    ax, ay = points[0]
    bx, by = points[-1]
    dx, dy = bx - ax, by - ay
    length = math.hypot(dx, dy)
    best, index = 0.0, 0
    for i in range(1, len(points) - 1):
        px, py = points[i]
        if length == 0:
            d = math.hypot(px - ax, py - ay)
        else:
            d = abs(dy * px - dx * py + bx * ay - by * ax) / length
        if d > best:
            best, index = d, i
    if best > tolerance:
        left = simplify(points[: index + 1], tolerance)
        right = simplify(points[index:], tolerance)
        return left[:-1] + right
    return [points[0], points[-1]]


def flat(points):
    out = []
    for x, y in points:
        out.append(round(x))
        out.append(round(y))
    return out


def area(points):
    total = 0.0
    for i in range(len(points) - 1):
        total += points[i][0] * points[i + 1][1] - points[i + 1][0] * points[i][1]
    return abs(total) / 2


def centroid(points):
    n = len(points)
    return (sum(p[0] for p in points) / n, sum(p[1] for p in points) / n)


def inside(x, y, ring):
    hit = False
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        if (y1 > y) != (y2 > y):
            if x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-9) + x1:
                hit = not hit
    return hit


def height_of(tags, footprint):
    for key in ("height", "building:height"):
        value = tags.get(key, "").replace("m", "").strip()
        try:
            return max(3.0, min(80.0, float(value)))
        except ValueError:
            pass
    levels = tags.get("building:levels")
    if levels:
        try:
            return max(3.0, min(80.0, float(levels) * 3.4))
        except ValueError:
            pass
    kind = tags.get("building", "yes")
    if kind in ("hangar",) or tags.get("aeroway") == "hangar":
        return 20.0
    if kind in ("apartments", "hotel", "office", "commercial"):
        return 18.0
    if kind in ("carport", "roof", "guardhouse", "kiosk"):
        return 3.0
    if footprint > 6000:
        return 12.0
    if footprint > 1500:
        return 8.0
    return 5.0


def main(path):
    data = json.load(open(path))
    terminal_rings = [ring for t in AIRPORT["terminals"] for ring in t["rings"]]
    known = [centroid(b["polygon"]) for b in AIRPORT["buildings"]]

    roads, parking, green, sand, water, buildings, stands = [], [], [], [], [], [], []
    seen_ways = set()
    for element in data["elements"]:
        tags = element.get("tags", {})
        if element["type"] == "node":
            if tags.get("aeroway") == "parking_position" and tags.get("ref"):
                x, y = xy(element)
                stands.append({"ref": tags["ref"][:6], "line": [round(x), round(y)]})
            continue
        geometry = element.get("geometry")
        if element["type"] == "relation":
            if tags.get("natural") == "water":
                for member in element.get("members", []):
                    if member.get("role") == "outer" and member.get("geometry"):
                        points = [xy(p) for p in member["geometry"]]
                        if len(points) > 3 and visible(points):
                            water.append(flat(simplify(points, 2.0)))
            continue
        if not geometry or element["id"] in seen_ways:
            continue
        seen_ways.add(element["id"])
        points = [xy(p) for p in geometry]
        if len(points) < 2 or not visible(points):
            continue
        closed = len(points) > 3 and points[0] == points[-1]

        if tags.get("aeroway") == "parking_position":
            line = simplify(points, 0.5)
            stands.append({"ref": tags.get("ref", "")[:6], "line": flat(line)})
        elif "building" in tags and closed:
            c = centroid(points)
            if any(inside(c[0], c[1], ring) for ring in terminal_rings):
                continue
            if any(math.hypot(c[0] - k[0], c[1] - k[1]) < 6 for k in known):
                continue
            footprint = area(points)
            if footprint < 12:
                continue
            ring = simplify(points, 0.8)
            if len(ring) < 4:
                continue
            buildings.append([round(height_of(tags, footprint)), flat(ring)])
        elif tags.get("highway") in ROAD_CLASS:
            if tags.get("area") == "yes":
                continue
            roads.append([ROAD_CLASS[tags["highway"]], flat(simplify(points, 1.2))])
        elif tags.get("amenity") == "parking" and closed:
            parking.append(flat(simplify(points, 1.0)))
        elif closed and (
            tags.get("landuse") in ("grass", "meadow", "recreation_ground", "forest", "orchard", "farmland", "village_green")
            or tags.get("leisure") in ("park", "garden", "pitch", "golf_course")
            or tags.get("natural") in ("wood", "scrub", "grassland", "wetland")
        ):
            if area(points) < 40:
                continue
            green.append(flat(simplify(points, 1.5)))
        elif closed and tags.get("natural") in ("sand", "beach"):
            sand.append(flat(simplify(points, 2.0)))
        elif tags.get("natural") == "water" and closed:
            water.append(flat(simplify(points, 2.0)))
        elif tags.get("waterway") in ("canal", "river") and not closed:
            water.append(flat(simplify(points, 2.0)) + [0])

    roads.sort(key=lambda item: -item[0])
    out = {
        "roads": roads,
        "parking": parking,
        "green": green,
        "sand": sand,
        "water": water,
        "buildings": buildings,
        "stands": [s for s in stands if s["ref"] or len(s["line"]) > 2],
    }
    with open("public/scenery.json", "w") as handle:
        json.dump(out, handle, separators=(",", ":"))
    print({key: len(value) for key, value in out.items()})


if __name__ == "__main__":
    main(sys.argv[1])
