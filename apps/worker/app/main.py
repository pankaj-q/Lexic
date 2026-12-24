import hmac
import os
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from pydantic import BaseModel

app = FastAPI(title="Lexic Optional ML Sidecar", version="0.4.0")

MAX_AUDIO_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB
ALLOWED_AUDIO_EXTS = {".webm", ".ogg", ".wav", ".mp3", ".m4a"}


def verify_worker_key(x_worker_key: Optional[str] = Header(default=None)) -> None:
    expected = os.getenv("WORKER_API_KEY", "").strip()
    is_prod = os.getenv("LEXIC_ENV", "").strip().lower() == "production"
    if not expected:
        if is_prod:
            raise HTTPException(
                status_code=503,
                detail="Worker locked down: WORKER_API_KEY must be set in production.",
            )
        return
    if not x_worker_key or not hmac.compare_digest(x_worker_key, expected):
        raise HTTPException(status_code=401, detail="Unauthorized worker request.")


def resolve_allowed_video(raw_path: str) -> Path:
    candidate = Path(raw_path).expanduser().resolve()
    allowed_root = os.getenv("LEXIC_ALLOWED_MEDIA_DIR", "").strip()
    is_prod = os.getenv("LEXIC_ENV", "").strip().lower() == "production"
    if is_prod and not allowed_root:
        raise HTTPException(
            status_code=503,
            detail="Worker locked down: LEXIC_ALLOWED_MEDIA_DIR must be set in production.",
        )
    if allowed_root:
        root = Path(allowed_root).expanduser().resolve()
        if candidate != root and root not in candidate.parents:
            raise HTTPException(
                status_code=403,
                detail="Access denied: video path is outside allowed media directory.",
            )
    if not candidate.exists() or not candidate.is_file():
        raise HTTPException(status_code=404, detail="Video file not found.")
    return candidate


class TranscribeRequest(BaseModel):
    video_path: str
    language: Optional[str] = None
    model: str = "mlx-community/whisper-large-v3-turbo"


class ReframeRequest(BaseModel):
    video_path: str
    start_ms: int = 0
    end_ms: int = 0
    sample_interval_ms: int = 500


class StyleAnalyzeRequest(BaseModel):
    video_path: str
    max_seconds: int = 45


@app.get("/health")
def health():
    return {
        "status": "ok",
        "phase": 4,
        "auth_enabled": bool(os.getenv("WORKER_API_KEY", "").strip()),
        "capabilities": ["mlx-whisper", "transcribe-audio", "reframe", "analyze-style"],
    }


@app.post("/transcribe", dependencies=[Depends(verify_worker_key)])
def transcribe(req: TranscribeRequest):
    path = resolve_allowed_video(req.video_path)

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


@app.post("/transcribe-audio", dependencies=[Depends(verify_worker_key)])
async def transcribe_audio(
    audio: UploadFile = File(...),
    model: str = "mlx-community/whisper-large-v3-turbo",
):
    suffix = Path(audio.filename or "command.webm").suffix.lower() or ".webm"
    if suffix not in ALLOWED_AUDIO_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported audio format: {suffix}")

    data = await audio.read(MAX_AUDIO_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty audio upload.")
    if len(data) > MAX_AUDIO_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio clip exceeds 15 MB limit.")

    try:
        import mlx_whisper  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="mlx-whisper is not installed. Run: pip install -r requirements.txt",
        ) from exc

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        result = mlx_whisper.transcribe(tmp.name, path_or_hf_repo=model)

    return {"text": str(result.get("text", "")).strip()}


MAX_PROXY_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB tiny proxy video cap
ALLOWED_VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm"}


def run_reframe_on_file(
    path: Path,
    start_ms: int = 0,
    end_ms: int = 0,
    sample_interval_ms: int = 500,
):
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
    s_ms = max(0, start_ms)
    e_ms = end_ms if end_ms > s_ms else duration_ms
    step_ms = max(250, sample_interval_ms)

    mp_detector = None
    try:
        import mediapipe as mp  # type: ignore

        mp_detector = mp.solutions.face_detection.FaceDetection(
            model_selection=1,
            min_detection_confidence=0.45,
        )
    except Exception:
        mp_detector = None

    haar = None
    haar_profile = None
    if mp_detector is None:
        haar = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_alt2.xml"
        )
        haar_profile = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_profileface.xml"
        )

    keyframes = []
    max_faces_seen = 0
    t_ms = s_ms

    try:
        while t_ms <= e_ms:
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
                    best = max(
                        detections,
                        key=lambda d: d.location_data.relative_bounding_box.width
                        * d.location_data.relative_bounding_box.height,
                    )
                    box = best.location_data.relative_bounding_box
                    cx = float(box.xmin + box.width * 0.5)
                    # Lock eyes slightly above center (editorial upper-third headroom)
                    cy = float(box.ymin + box.height * 0.36)
            elif haar is not None:
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                boxes = list(haar.detectMultiScale(gray, 1.08, 4, minSize=(28, 28)))
                if len(boxes) == 0 and haar_profile is not None:
                    boxes = list(haar_profile.detectMultiScale(gray, 1.08, 3, minSize=(28, 28)))
                if len(boxes) == 0 and haar_profile is not None:
                    flipped = cv2.flip(gray, 1)
                    f_boxes = haar_profile.detectMultiScale(flipped, 1.08, 3, minSize=(28, 28))
                    boxes = [(w - x - bw, y, bw, bh) for (x, y, bw, bh) in f_boxes]
                faces_found = len(boxes)
                if faces_found > 0:
                    x, y, bw, bh = max(boxes, key=lambda b: b[2] * b[3])
                    cx = float((x + bw * 0.5) / max(1, w))
                    cy = float((y + bh * 0.36) / max(1, h))

            max_faces_seen = max(max_faces_seen, faces_found)
            keyframes.append(
                {
                    "timeline_ms": int(t_ms - s_ms),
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


@app.post("/reframe", dependencies=[Depends(verify_worker_key)])
def reframe(req: ReframeRequest):
    path = resolve_allowed_video(req.video_path)
    return run_reframe_on_file(path, req.start_ms, req.end_ms, req.sample_interval_ms)


@app.post("/reframe-upload", dependencies=[Depends(verify_worker_key)])
async def reframe_upload(video: UploadFile = File(...)):
    suffix = Path(video.filename or "proxy.mp4").suffix.lower() or ".mp4"
    if suffix not in ALLOWED_VIDEO_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{suffix}'.",
        )
    data = await video.read(MAX_PROXY_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty proxy video.")
    if len(data) > MAX_PROXY_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Proxy video exceeds 25 MB limit.")

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        return run_reframe_on_file(Path(tmp.name), 0, 0, 500)


def run_analyze_style_on_file(path: Path, max_seconds: int = 45):
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="opencv-python-headless is not installed. Run: pip install -r requirements.txt",
        ) from exc

    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise HTTPException(status_code=400, detail="Could not open reference video.")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    max_sec = max(1, min(90, max_seconds))
    max_frames = int(min(max(30, max_sec * fps), cap.get(cv2.CAP_PROP_FRAME_COUNT) or 900))
    step = max(1, int(fps // 3))

    prev_gray = None
    cut_count = 0
    diffs = []
    brightness_vals = []
    saturation_vals = []
    contrast_vals = []
    warmth_vals = []

    try:
        for idx in range(0, max_frames, step):
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, frame = cap.read()
            if not ok or frame is None:
                break

            small = cv2.resize(frame, (320, 180))
            hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)

            brightness_vals.append(float(np.mean(hsv[:, :, 2])) / 255.0)
            saturation_vals.append(float(np.mean(hsv[:, :, 1])) / 255.0)
            contrast_vals.append(min(1.0, float(np.std(gray)) / 90.0))

            b_mean = float(np.mean(small[:, :, 0]))
            r_mean = float(np.mean(small[:, :, 2]))
            warmth_vals.append(max(-0.22, min(0.22, (r_mean - b_mean) / 220.0)))

            if prev_gray is not None:
                diff = float(np.mean(cv2.absdiff(gray, prev_gray))) / 255.0
                diffs.append(diff)
                if diff > 0.22:
                    cut_count += 1
            prev_gray = gray
    finally:
        cap.release()

    sampled_sec = max(1.0, (len(brightness_vals) * step) / max(1.0, fps))
    cuts_per_min = max(0.0, min(60.0, (cut_count / sampled_sec) * 60.0))
    motion_energy = max(0.1, min(0.98, float(np.mean(diffs)) * 6.0 if diffs else 0.3))

    return {
        "cuts_per_min": round(cuts_per_min, 1),
        "avg_brightness": round(float(np.mean(brightness_vals)) if brightness_vals else 0.5, 3),
        "avg_saturation": round(float(np.mean(saturation_vals)) if saturation_vals else 0.35, 3),
        "avg_contrast": round(float(np.mean(contrast_vals)) if contrast_vals else 0.5, 3),
        "warmth": round(float(np.mean(warmth_vals)) if warmth_vals else 0.0, 3),
        "motion_energy": round(motion_energy, 3),
    }


@app.post("/analyze-style", dependencies=[Depends(verify_worker_key)])
def analyze_style(req: StyleAnalyzeRequest):
    path = resolve_allowed_video(req.video_path)
    return run_analyze_style_on_file(path, req.max_seconds)


@app.post("/analyze-style-upload", dependencies=[Depends(verify_worker_key)])
async def analyze_style_upload(video: UploadFile = File(...)):
    suffix = Path(video.filename or "ref.mp4").suffix.lower() or ".mp4"
    if suffix not in ALLOWED_VIDEO_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{suffix}'.",
        )
    data = await video.read(MAX_PROXY_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty reference proxy.")
    if len(data) > MAX_PROXY_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Reference proxy exceeds 25 MB limit.")

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        return run_analyze_style_on_file(Path(tmp.name), 45)


@app.post("/segment-video", dependencies=[Depends(verify_worker_key)])
async def segment_video(
    video: UploadFile = File(...),
    mode: str = "blur",
):
    """
    Phase 6 optional subject cutout: blurs messy backgrounds or replaces them
    with a sleek dark studio gradient using MediaPipe Selfie Segmentation.
    Returns an MP4 video stream with zero files persisted on disk.
    """
    from fastapi.responses import Response

    if mode not in ("blur", "studio-dark"):
        raise HTTPException(status_code=400, detail="mode must be 'blur' or 'studio-dark'.")

    suffix = Path(video.filename or "clip.mp4").suffix.lower() or ".mp4"
    if suffix not in ALLOWED_VIDEO_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported video format '{suffix}'.")

    data = await video.read(MAX_PROXY_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty video clip.")
    if len(data) > MAX_PROXY_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Clip exceeds 25 MB segmentation limit.")

    try:
        import cv2  # type: ignore
        import mediapipe as mp  # type: ignore
        import numpy as np  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="cv2 / mediapipe / numpy required for background segmentation.",
        ) from exc

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as in_tmp, tempfile.NamedTemporaryFile(
        suffix=".mp4", delete=True
    ) as out_tmp:
        in_tmp.write(data)
        in_tmp.flush()

        cap = cv2.VideoCapture(in_tmp.name)
        if not cap.isOpened():
            raise HTTPException(status_code=400, detail="Could not open input video.")

        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 360)
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(out_tmp.name, fourcc, fps, (w, h))

        # Pre-compute sleek studio-dark radial gradient background once per clip
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        dist = np.sqrt(((xx - w * 0.5) / max(1.0, w * 0.65)) ** 2 + ((yy - h * 0.42) / max(1.0, h * 0.65)) ** 2)
        vign = np.clip(1.0 - dist, 0.0, 1.0)[..., None]
        studio_bg = (
            np.array([28, 16, 18], dtype=np.float32) * (1.0 - vign)
            + np.array([78, 38, 42], dtype=np.float32) * vign
        ).astype(np.uint8)

        seg = mp.solutions.selfie_segmentation.SelfieSegmentation(model_selection=1)
        try:
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                res = seg.process(rgb)
                mask = (res.segmentation_mask > 0.45).astype(np.float32)
                mask = cv2.GaussianBlur(mask, (9, 9), 0)[..., None]
                bg = (
                    cv2.GaussianBlur(frame, (31, 31), 0)
                    if mode == "blur"
                    else studio_bg
                )
                comp = (frame.astype(np.float32) * mask + bg.astype(np.float32) * (1.0 - mask)).astype(np.uint8)
                writer.write(comp)
        finally:
            seg.close()
            cap.release()
            writer.release()

        out_bytes = Path(out_tmp.name).read_bytes()
        return Response(content=out_bytes, media_type="video/mp4")
