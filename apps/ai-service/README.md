# CivicPulse AI Detection Service (FastAPI + YOLOv8)

Runs pothole, garbage overflow, and waterlogging detection on uploaded videos, webcam frames, or CCTV feeds, deduplicates defects across frames using a centroid tracker, attaches GPS telemetry (params, GPX, CSV, or fixed camera), and forwards unique detections to the Node.js API (`POST /api/v1/detections`) using `AI_SERVICE_TOKEN`.

## Running Locally
```bash
cd apps/ai-service
pip install -r requirements.txt
MOCK_DETECTOR=true uvicorn main:app --reload --port 8000
```

## Endpoints
- `GET /health` — Service health & detector mode (`mockDetector`).
- `POST /analyze/video` — Multipart video upload (+ optional GPX/CSV `telemetry` file). Returns `{ jobId, status }`.
- `GET /jobs/{job_id}` — Poll async video analysis status & detections.
- `POST /analyze/frame` — Single image frame inference (+ optional `forward=true` to auto-create tickets).
- `WS /stream` — Live webcam JSON frame streaming with real-time bounding boxes.

## Fine-Tuning YOLOv8 on Civic Defect Classes
To switch from `MOCK_DETECTOR=true` to real YOLOv8 inference:

1. **Install CV dependencies** (uncomment in `requirements.txt`):
   ```bash
   pip install opencv-python-headless ultralytics
   ```
2. **Prepare a YOLO-format dataset** with classes:
   ```yaml
   # dataset.yaml
   path: ./civic_dataset
   train: images/train
   val: images/val
   names:
     0: pothole
     1: garbage_overflow
     2: waterlogging
     3: broken_streetlight
     4: open_manhole
   ```
3. **Train YOLOv8**:
   ```bash
   yolo detect train model=yolov8n.pt data=dataset.yaml epochs=50 imgsz=640 batch=16
   ```
4. **Deploy weights**:
   Copy `runs/detect/train/weights/best.pt` to `apps/ai-service/models/best.pt` and set:
   ```env
   MOCK_DETECTOR=false
   AI_MODEL_PATH=/app/models/best.pt
   AI_CONFIDENCE_THRESHOLD=0.5
   AI_SAMPLE_FPS=1.0
   ```
   Restart the `ai-service` container.
