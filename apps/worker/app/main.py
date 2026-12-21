import tempfile
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from pydantic import BaseModel

app = FastAPI(title="Lexic Optional ML Sidecar", version="0.2.0")


class TranscribeRequest(BaseModel):
    video_path: str
    language: Optional[str] = None
    model: str = "mlx-community/whisper-large-v3-turbo"


class ReframeRequest(BaseModel):
    video_path: str
    start_ms: int = 0
    end_ms: int = 0
    sample_interval_ms: int = 500


@app.get("/health")
def health():
    return {
        "status": "ok",
        "phase": 2,
        "capabilities": ["mlx-whisper", "transcribe-audio", "reframe"],
    }


@app.post("/transcribe")
def transcribe(req: TranscribeRequest):
    path = Path(req.video_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Video not found: {req.video_path}")

    try:
        import mlx_whisper  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="mlx-whisper is not installed. Run: pip install -r requirements.txt",
        ) from exc

    result = mlx_whisper.transcribe(
        str(path),
        path_or_hf_repo=req.model,
        language=req.language,
        word_timestamps=True,
    )

    words = []
    max_ms = 0
    for seg in result.get("segments", []):
        for w in seg.get("words", []):
            text = str(w.get("word", "")).strip()
            if not text:
                continue
            start_ms = max(0, int(round(float(w.get("start", 0)) * 1000)))
            end_ms = max(start_ms + 80, int(round(float(w.get("end", 0)) * 1000)))
            max_ms = max(max_ms, end_ms)
            words.append({"text": text, "start_ms": start_ms, "end_ms": end_ms})

    return {
        "language": result.get("language", req.language or "en"),
        "duration_ms": max_ms,
        "text": str(result.get("text", "")).strip(),
        "words": words,
    }


@app.post("/transcribe-audio")
async def transcribe_audio(
    audio: UploadFile = File(...),
    model: str = "mlx-community/whisper-large-v3-turbo",
):
    try:
        import mlx_whisper  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="mlx-whisper is not installed. Run: pip install -r requirements.txt",
        ) from exc

    suffix = Path(audio.filename or "command.webm").suffix or ".webm"
    data = await audio.read()
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        result = mlx_whisper.transcribe(tmp.name, path_or_hf_repo=model)

    return {"text": str(result.get("text", "")).strip()}


@app.post("/reframe")
def reframe(req: ReframeRequest):
    path = Path(req.video_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Video not found: {req.video_path}")

    try:
        import cv2  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="opencv-python-headless is not installed. Run: pip install -r requirements.txt",
        ) from exc

    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise HTTPException(status_code=400, detail="Could not open video file.")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration_ms = int((total_frames / fps) * 1000) if fps > 0 else 0
    start_ms = max(0, req.start_ms)
    end_ms = req.end_ms if req.end_ms > start_ms else duration_ms
    step_ms = max(250, req.sample_interval_ms)

    mp_detector = None
    try:
        import mediapipe as mp  # type: ignore

        mp_detector = mp.solutions.face_detection.FaceDetection(
            model_selection=1,
            min_detection_confidence=0.5,
        )
    except Exception:
        mp_detector = None

    haar = None
    if mp_detector is None:
        haar = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        )

    keyframes = []
    max_faces_seen = 0
    t_ms = start_ms

    try:
        while t_ms <= end_ms:
            cap.set(cv2.CAP_PROP_POS_MSEC, float(t_ms))
            ok, frame = cap.read()
            if not ok or frame is None:
                break

            h, w = frame.shape[:2]
            cx, cy = 0.5, 0.36
            faces_found = 0

            if mp_detector is not None:
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                res = mp_detector.process(rgb)
                detections = res.detections or []
                faces_found = len(detections)
                if detections:
                    # Pick largest face box as primary speaker heuristic
                    best = max(
                        detections,
                        key=lambda d: d.location_data.relative_bounding_box.width
                        * d.location_data.relative_bounding_box.height,
                    )
                    box = best.location_data.relative_bounding_box
                    cx = float(box.xmin + box.width * 0.5)
                    cy = float(box.ymin + box.height * 0.42)
            elif haar is not None:
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                boxes = haar.detectMultiScale(gray, 1.1, 4, minSize=(40, 40))
                faces_found = len(boxes)
                if faces_found > 0:
                    x, y, bw, bh = max(boxes, key=lambda b: b[2] * b[3])
                    cx = float((x + bw * 0.5) / max(1, w))
                    cy = float((y + bh * 0.42) / max(1, h))

            max_faces_seen = max(max_faces_seen, faces_found)
            keyframes.append(
                {
                    "timeline_ms": int(t_ms - start_ms),
                    "cx": round(min(0.85, max(0.15, cx)), 3),
                    "cy": round(min(0.75, max(0.2, cy)), 3),
                }
            )
            t_ms += step_ms
    finally:
        cap.release()
        if mp_detector is not None:
            mp_detector.close()

    return {
        "keyframes": keyframes,
        "speaker_count_estimate": max_faces_seen,
        "detector": "mediapipe" if mp_detector is not None else "opencv-haar",
    }
