"""YOLOv8 detector wrapper with MOCK_DETECTOR fallback for GPU-less hackathon demos."""

from __future__ import annotations

import os
import random
from typing import List, Optional

CLASS_NAMES = [
    "pothole",
    "garbage_overflow",
    "waterlogging",
    "broken_streetlight",
    "open_manhole",
]


class CivicDetector:
    def __init__(
        self,
        model_path: Optional[str] = None,
        mock_mode: Optional[bool] = None,
        confidence_threshold: float = 0.5,
    ) -> None:
        self.model_path = model_path or os.getenv("AI_MODEL_PATH", "./models/best.pt")
        env_mock = os.getenv("MOCK_DETECTOR", "true").lower() in ("true", "1", "yes")
        self.mock_mode = env_mock if mock_mode is None else mock_mode
        self.confidence_threshold = confidence_threshold
        self._model = None

        if not self.mock_mode:
            try:
                from ultralytics import YOLO  # type: ignore

                if os.path.exists(self.model_path):
                    self._model = YOLO(self.model_path)
                else:
                    # Fallback to mock when custom weights are missing
                    self.mock_mode = True
            except Exception:
                self.mock_mode = True

    def detect_bytes(
        self,
        frame_bytes: bytes,
        conf_override: Optional[float] = None,
        seed_idx: Optional[int] = None,
    ) -> List[dict]:
        threshold = conf_override if conf_override is not None else self.confidence_threshold

        if self.mock_mode or self._model is None:
            return self._mock_detections(threshold, seed_idx)

        try:
            import cv2  # type: ignore
            import numpy as np

            arr = np.frombuffer(frame_bytes, dtype=np.uint8)
            img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if img is None:
                return []
            results = self._model.predict(source=img, conf=threshold, verbose=False)
            out: List[dict] = []
            for r in results:
                names = r.names
                for box in r.boxes:
                    conf = float(box.conf[0])
                    if conf < threshold:
                        continue
                    cls_id = int(box.cls[0])
                    cls_name = str(names.get(cls_id, "pothole")).lower()
                    x1, y1, x2, y2 = [float(v) for v in box.xyxy[0]]
                    out.append(
                        {
                            "className": cls_name,
                            "confidence": round(conf, 3),
                            "bbox": [round(x1), round(y1), round(x2 - x1), round(y2 - y1)],
                        }
                    )
            return out
        except Exception:
            return self._mock_detections(threshold, seed_idx)

    def _mock_detections(self, threshold: float, seed_idx: Optional[int]) -> List[dict]:
        rng = random.Random(seed_idx) if seed_idx is not None else random.Random()
        samples = [
            {"className": "pothole", "confidence": 0.89, "bbox": [140, 210, 175, 110]},
            {"className": "waterlogging", "confidence": 0.84, "bbox": [260, 250, 240, 130]},
            {"className": "garbage_overflow", "confidence": 0.81, "bbox": [80, 170, 160, 150]},
        ]
        choice = samples[rng.randrange(len(samples))]
        jitter_x = rng.randint(-12, 12)
        jitter_y = rng.randint(-8, 8)
        det = {
            "className": choice["className"],
            "confidence": round(min(0.97, max(threshold, choice["confidence"])), 3),
            "bbox": [
                max(0, choice["bbox"][0] + jitter_x),
                max(0, choice["bbox"][1] + jitter_y),
                choice["bbox"][2],
                choice["bbox"][3],
            ],
        }
        return [det] if det["confidence"] >= threshold else []
