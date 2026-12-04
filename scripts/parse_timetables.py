"""Parse Abu Dhabi Mobility timetable PDFs for the routes that serve Zayed International.

Usage: python3 scripts/parse_timetables.py <dir with BusService<ROUTE>.pdf> > /tmp/timetables.json

Each PDF holds one route in both directions, split into weekday and weekend
sections. A section lists stop codes, stop names, then every time cell column
by column (one trip after another). Only trips are kept; the airport subset is
chosen later by build_transit.py.
"""

import json
import re
import sys
from pathlib import Path

from pypdf import PdfReader

ROUTES = ["A1", "A2", "A10", "A40", "K4", "N2"]


def minutes(token: str) -> int:
    return int(token[:2]) * 60 + int(token[2:])


def parse_sections(text: str):
    lines = [line.strip() for line in text.splitlines()]
    sections = []
    i = 0
    title = ""
    while i < len(lines):
        line = lines[i]
        if line and not line.startswith("|") and re.search(r"[A-Za-z]{4}", line) and " - " in line or line.startswith("ABU DHABI INT"):
            title = line
        if line == "ST":
            j = i + 1
            codes = []
            while j < len(lines) and re.fullmatch(r"\d{3,6}", lines[j]):
                codes.append(lines[j])
                j += 1
            day = lines[j] if j < len(lines) else ""
            if not day.startswith("Week"):
                i += 1
                continue
            j += 1
            names = []
            while j < len(lines) and len(names) <= len(codes):
                if lines[j].startswith("|"):
                    names.append(lines[j][1:].strip())
                elif names and not re.fullmatch(r"\d{4}", lines[j]):
                    names[-1] += " " + lines[j]
                else:
                    break
                j += 1
            times = []
            while j < len(lines) and (re.fullmatch(r"\d{4}", lines[j]) or lines[j] in ("", "-")):
                if re.fullmatch(r"\d{4}", lines[j]):
                    times.append(minutes(lines[j]))
                j += 1
            sections.append({"title": title, "day": "weekend" if "Weekend" in day else "weekday", "codes": codes, "names": names, "times": times})
            i = j
            continue
        i += 1
    return sections


def trips_of(section):
    n = len(section["codes"])
    times = section["times"]
    if n == 0 or len(times) % n:
        raise ValueError(f"{section['title']} {section['day']}: {len(times)} times for {n} stops")
    trips = []
    for k in range(0, len(times), n):
        trip = times[k : k + n]
        fixed = [trip[0]]
        for t in trip[1:]:
            while t < fixed[-1] - 120:
                t += 24 * 60
            fixed.append(t)
        if any(b < a for a, b in zip(fixed, fixed[1:])) or fixed[-1] - fixed[0] > 4 * 60:
            raise ValueError(f"{section['title']} {section['day']}: trip {trip} is not in stop order")
        trips.append(fixed)
    return trips


def main():
    folder = Path(sys.argv[1])
    out = []
    for route in ROUTES:
        pdf = folder / f"BusService{route}.pdf"
        text = "\n".join(page.extract_text() for page in PdfReader(pdf).pages)
        for section in parse_sections(text):
            trips = trips_of(section)
            out.append({
                "route": route,
                "title": section["title"],
                "day": section["day"],
                "codes": section["codes"],
                "names": section["names"],
                "trips": trips,
            })
            print(f"{route:4} {section['day']:8} {len(section['codes']):3} stops {len(trips):3} trips  {section['title']}", file=sys.stderr)
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
