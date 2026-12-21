"""Lightweight centroid/distance tracker to deduplicate detections across consecutive video frames."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List


@dataclass
class TrackedObject:
    track_id: int
    class_name: str
    cx: float
    cy: float
    last_frame: int
    reported: bool = False


@dataclass
class CentroidTracker:
    max_distance_px: float = 80.0
    max_missed_frames: int = 10
    _next_id: int = 1
    _tracks: Dict[int, TrackedObject] = field(default_factory=dict)

    def update(
        self,
        detections: List[dict],
        frame_index: int,
    ) -> List[dict]:
        """Returns only newly observed unique detections (suppresses duplicates of tracked objects)."""
        # Drop stale tracks
        stale = [
            tid
            for tid, tr in self._tracks.items()
            if frame_index - tr.last_frame > self.max_missed_frames
        ]
        for tid in stale:
            del self._tracks[tid]

        new_unique: List[dict] = []

        for det in detections:
            x, y, w, h = det["bbox"]
            cx = x + w / 2.0
            cy = y + h / 2.0
            cls_name = det["className"]

            best_id = None
            best_dist = float("inf")
            for tid, tr in self._tracks.items():
                if tr.class_name != cls_name:
                    continue
                dist = math.hypot(cx - tr.cx, cy - tr.cy)
                if dist <= self.max_distance_px and dist < best_dist:
                    best_dist = dist
                    best_id = tid

            if best_id is not None:
                tr = self._tracks[best_id]
                tr.cx = cx
                tr.cy = cy
                tr.last_frame = frame_index
                det["trackId"] = best_id
                det["isDuplicate"] = True
            else:
                tid = self._next_id
                self._next_id += 1
                self._tracks[tid] = TrackedObject(
                    track_id=tid,
                    class_name=cls_name,
                    cx=cx,
                    cy=cy,
                    last_frame=frame_index,
                    reported=True,
                )
                det["trackId"] = tid
                det["isDuplicate"] = False
                new_unique.append(det)

        return new_unique
