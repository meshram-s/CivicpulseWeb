"""CivicPulse AI Detection Microservice (FastAPI + YOLOv8 + centroid tracker)."""

from __future__ import annotations

import asyncio
import base64
import os
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional

import httpx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from detector import CivicDetector
from gps import GpsResolver, parse_csv_track, parse_gpx_track
from tracker import CentroidTracker

NODE_API_URL = os.getenv("NODE_API_URL", "http://localhost:4000/api/v1").rstrip("/")
AI_SERVICE_TOKEN = os.getenv("AI_SERVICE_TOKEN", "dev-ai-service-token-change-me")
DEFAULT_CONF = float(os.getenv("AI_CONFIDENCE_THRESHOLD", "0.5"))
DEFAULT_FPS = float(os.getenv("AI_SAMPLE_FPS", "1.0"))

app = FastAPI(title="CivicPulse AI Detection Service", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

detector = CivicDetector(confidence_threshold=DEFAULT_CONF)
jobs: Dict[str, dict] = {}


async def push_detections_to_backend(detections: List[dict]) -> Optional[dict]:
    if not detections:
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{NODE_API_URL}/detections",
                json={"detections": detections},
                headers={"Authorization": f"Bearer {AI_SERVICE_TOKEN}"},
            )
            if resp.status_code in (200, 201):
                return resp.json()
    except Exception:
        return None
    return None


@app.get("/health")
async def health() -> dict:
    return {
        "status": "healthy",
        "service": "civicpulse-ai",
        "mockDetector": detector.mock_mode,
        "confidenceThreshold": detector.confidence_threshold,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/jobs/{job_id}")
async def get_job(job_id: str) -> dict:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@app.post("/analyze/frame")
async def analyze_frame(
    file: UploadFile = File(...),
    lat: float = Form(19.0885),
    lng: float = Form(72.8410),
    confidence: float = Form(DEFAULT_CONF),
    source_id: str = Form("webcam-live"),
    source_type: str = Form("WEBCAM"),
    rainfall: bool = Form(False),
    forward: bool = Form(False),
) -> dict:
    content = await file.read()
    raw_dets = detector.detect_bytes(content, conf_override=confidence)
    now_iso = datetime.now(timezone.utc).isoformat()
    payload = [
        {
            "sourceType": source_type,
            "sourceId": source_id,
            "className": d["className"],
            "confidence": d["confidence"],
            "bbox": d["bbox"],
            "lat": lat,
            "lng": lng,
            "rainfall": rainfall,
            "detectedAt": now_iso,
        }
        for d in raw_dets
    ]
    backend_res = await push_detections_to_backend(payload) if forward and payload else None
    return {"detections": payload, "forwarded": bool(backend_res), "backendResponse": backend_res}


async def _process_video_job(
    job_id: str,
    video_bytes: bytes,
    source_id: str,
    gps: GpsResolver,
    confidence: float,
    fps: float,
    rainfall: bool,
) -> None:
    jobs[job_id]["status"] = "PROCESSING"
    tracker = CentroidTracker(max_distance_px=80.0)
    unique_payloads: List[dict] = []

    try:
        # In mock mode or without OpenCV, simulate 3 sampled dashcam frames
        if detector.mock_mode:
            for frame_idx in range(3):
                t_sec = frame_idx / max(0.1, fps)
                lat, lng = gps.at_time(t_sec)
                dets = detector.detect_bytes(video_bytes, conf_override=confidence, seed_idx=frame_idx + 1)
                fresh = tracker.update(dets, frame_index=frame_idx * 15)
                for d in fresh:
                    unique_payloads.append(
                        {
                            "sourceType": "VIDEO",
                            "sourceId": source_id,
                            "className": d["className"],
                            "confidence": d["confidence"],
                            "bbox": d["bbox"],
                            "lat": lat,
                            "lng": lng,
                            "rainfall": rainfall,
                            "detectedAt": datetime.now(timezone.utc).isoformat(),
                        }
                    )
                await asyncio.sleep(0.1)
        else:
            import tempfile
            import cv2  # type: ignore

            with tempfile.NamedTemporaryFile(suffix=".mp4", delete=True) as tmp:
                tmp.write(video_bytes)
                tmp.flush()
                cap = cv2.VideoCapture(tmp.name)
                native_fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
                step = max(1, int(round(native_fps / max(0.25, fps))))
                frame_idx = 0
                while cap.isOpened():
                    ret, frame = cap.read()
                    if not ret:
                        break
                    if frame_idx % step == 0:
                        ok, buf = cv2.imencode(".jpg", frame)
                        if ok:
                            dets = detector.detect_bytes(buf.tobytes(), conf_override=confidence)
                            fresh = tracker.update(dets, frame_index=frame_idx)
                            t_sec = frame_idx / native_fps
                            lat, lng = gps.at_time(t_sec)
                            for d in fresh:
                                unique_payloads.append(
                                    {
                                        "sourceType": "VIDEO",
                                        "sourceId": source_id,
                                        "className": d["className"],
                                        "confidence": d["confidence"],
                                        "bbox": d["bbox"],
                                        "lat": lat,
                                        "lng": lng,
                                        "rainfall": rainfall,
                                        "detectedAt": datetime.now(timezone.utc).isoformat(),
                                    }
                                )
                    frame_idx += 1
                cap.release()

        backend_res = await push_detections_to_backend(unique_payloads)
        jobs[job_id].update(
            {
                "status": "COMPLETED",
                "detectionsCount": len(unique_payloads),
                "detections": unique_payloads,
                "forwardedToBackend": backend_res is not None,
                "completedAt": datetime.now(timezone.utc).isoformat(),
            }
        )
    except Exception as exc:
        jobs[job_id].update({"status": "FAILED", "error": str(exc)})


@app.post("/analyze/video")
async def analyze_video(
    file: UploadFile = File(...),
    lat: float = Form(19.0885),
    lng: float = Form(72.8410),
    confidence: float = Form(DEFAULT_CONF),
    fps: float = Form(DEFAULT_FPS),
    source_id: str = Form("video-upload"),
    rainfall: bool = Form(False),
    telemetry: Optional[UploadFile] = File(None),
) -> dict:
    video_bytes = await file.read()
    track = []
    if telemetry is not None:
        raw_text = (await telemetry.read()).decode("utf-8", errors="ignore")
        if (telemetry.filename or "").lower().endswith(".gpx"):
            track = parse_gpx_track(raw_text)
        else:
            track = parse_csv_track(raw_text)

    gps = GpsResolver(default_lat=lat, default_lng=lng, track=track)
    job_id = str(uuid.uuid4())
    jobs[job_id] = {
        "jobId": job_id,
        "status": "QUEUED",
        "sourceId": source_id,
        "mockDetector": detector.mock_mode,
        "detectionsCount": 0,
        "detections": [],
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }

    asyncio.create_task(
        _process_video_job(job_id, video_bytes, source_id, gps, confidence, fps, rainfall)
    )
    return {"jobId": job_id, "status": "QUEUED", "mockDetector": detector.mock_mode}


@app.websocket("/stream")
async def stream_webcam(ws: WebSocket) -> None:
    await ws.accept()
    tracker = CentroidTracker(max_distance_px=80.0)
    frame_idx = 0
    try:
        while True:
            message = await ws.receive_json()
            frame_b64 = message.get("frame", "")
            lat = float(message.get("lat", 19.0885))
            lng = float(message.get("lng", 72.8410))
            conf = float(message.get("confidence", DEFAULT_CONF))
            source_id = str(message.get("sourceId", "webcam-stream"))
            rainfall = bool(message.get("rainfall", False))
            forward = bool(message.get("forward", False))

            if "," in frame_b64:
                frame_b64 = frame_b64.split(",", 1)[1]
            frame_bytes = base64.b64decode(frame_b64) if frame_b64 else b""

            dets = detector.detect_bytes(frame_bytes, conf_override=conf, seed_idx=frame_idx)
            fresh = tracker.update(dets, frame_index=frame_idx)
            frame_idx += 1

            payloads = [
                {
                    "sourceType": "WEBCAM",
                    "sourceId": source_id,
                    "className": d["className"],
                    "confidence": d["confidence"],
                    "bbox": d["bbox"],
                    "lat": lat,
                    "lng": lng,
                    "rainfall": rainfall,
                    "detectedAt": datetime.now(timezone.utc).isoformat(),
                }
                for d in fresh
            ]
            if forward and payloads:
                asyncio.create_task(push_detections_to_backend(payloads))

            await ws.send_json({"frameIndex": frame_idx, "detections": dets, "newUnique": len(fresh)})
    except WebSocketDisconnect:
        return
