"""GPS telemetry helpers: fixed camera, query params, GPX track, or CSV log aligned by timestamp."""

from __future__ import annotations

import csv
import io
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import List, Optional, Tuple


@dataclass
class GpsPoint:
    t_sec: float
    lat: float
    lng: float


class GpsResolver:
    def __init__(
        self,
        default_lat: float = 19.0885,
        default_lng: float = 72.8410,
        track: Optional[List[GpsPoint]] = None,
    ) -> None:
        self.default_lat = default_lat
        self.default_lng = default_lng
        self.track = sorted(track or [], key=lambda p: p.t_sec)

    def at_time(self, t_sec: float) -> Tuple[float, float]:
        if not self.track:
            # Slight deterministic drift for multi-frame demo video telemetry
            return (round(self.default_lat, 6), round(self.default_lng, 6))
        if t_sec <= self.track[0].t_sec:
            return (self.track[0].lat, self.track[0].lng)
        if t_sec >= self.track[-1].t_sec:
            return (self.track[-1].lat, self.track[-1].lng)
        for i in range(len(self.track) - 1):
            a, b = self.track[i], self.track[i + 1]
            if a.t_sec <= t_sec <= b.t_sec:
                span = max(1e-6, b.t_sec - a.t_sec)
                ratio = (t_sec - a.t_sec) / span
                lat = a.lat + (b.lat - a.lat) * ratio
                lng = a.lng + (b.lng - a.lng) * ratio
                return (round(lat, 6), round(lng, 6))
        return (self.default_lat, self.default_lng)


def parse_csv_track(content: str) -> List[GpsPoint]:
    points: List[GpsPoint] = []
    reader = csv.DictReader(io.StringIO(content.strip()))
    for idx, row in enumerate(reader):
        try:
            t_val = float(row.get("time_sec") or row.get("timestamp") or idx)
            lat = float(row["lat"])
            lng = float(row.get("lng") or row.get("lon") or row["longitude"])
            points.append(GpsPoint(t_sec=t_val, lat=lat, lng=lng))
        except (KeyError, ValueError, TypeError):
            continue
    return points


def parse_gpx_track(content: str) -> List[GpsPoint]:
    points: List[GpsPoint] = []
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        return points

    idx = 0
    for elem in root.iter():
        if elem.tag.endswith("trkpt"):
            try:
                lat = float(elem.attrib["lat"])
                lng = float(elem.attrib["lon"])
                points.append(GpsPoint(t_sec=float(idx), lat=lat, lng=lng))
                idx += 1
            except (KeyError, ValueError):
                continue
    return points
