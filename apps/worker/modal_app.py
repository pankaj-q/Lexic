"""
Deploy Lexic's locked-down Python CV/ASR worker on Modal (scales to zero when idle).

One-time secret setup:
  modal secret create lexic-worker-secrets \
    LEXIC_ENV=production \
    WORKER_API_KEY="$(openssl rand -hex 32)" \
    LEXIC_ALLOWED_MEDIA_DIR=/tmp/lexic-media

Deploy:
  modal deploy apps/worker/modal_app.py
"""

import modal

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .pip_install(
        "fastapi>=0.115.0",
        "uvicorn>=0.34.0",
        "pydantic>=2.10.0",
        "python-multipart>=0.0.12",
        "opencv-python-headless>=4.10.0",
        "numpy>=1.26.0",
        "mediapipe>=0.10.18",
    )
    .add_local_dir("app", remote_path="/root/app")
)

app = modal.App("lexic-worker", image=image)


@app.function(
    cpu=2,
    memory=4096,
    timeout=300,
    secrets=[modal.Secret.from_name("lexic-worker-secrets")],
)
@modal.asgi_app()
def fastapi_app():
    from app.main import app as web_app

    return web_app
