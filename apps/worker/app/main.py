from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI(title="Lexic Optional ML Sidecar", version="0.1.0")


class TranscribeRequest(BaseModel):
    video_path: str
    language: Optional[str] = None
    model: str = "mlx-community/whisper-large-v3-turbo"


@app.get("/health")
def health():
    return {"status": "ok", "phase": 1, "capabilities": ["mlx-whisper"]}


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
