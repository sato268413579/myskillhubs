"""
音声認識 (ASR) マイクロサービス

faster-whisper (Whisper の CTranslate2 実装) をラップした HTTP API。
Flask の API コンテナからのみ呼ばれる想定 (ブラウザから直接は呼ばない)。

エンドポイント:
    GET  /health      モデル名・ロード状態
    POST /transcribe  音声ファイル (webm/ogg/mp4/wav など) を文字起こし
"""
from __future__ import annotations

import io
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile

logger = logging.getLogger("asr")
logging.basicConfig(level=logging.INFO)

# ---------------------------------------------------------------------------
# 設定 (すべて環境変数で上書き可能)
# ---------------------------------------------------------------------------
# tiny / base / small / medium / large-v3 などのサイズ名、
# もしくは CTranslate2 形式の Hugging Face リポジトリ ID
# (例: kotoba-tech/kotoba-whisper-v1.0-faster) を指定できる
MODEL_NAME = os.getenv("WHISPER_MODEL", "small")
DEVICE = os.getenv("WHISPER_DEVICE", "cpu")              # cpu / cuda / auto
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")  # CPU なら int8 が速い
DOWNLOAD_ROOT = os.getenv("WHISPER_DOWNLOAD_ROOT") or None
CPU_THREADS = int(os.getenv("WHISPER_CPU_THREADS", "0"))  # 0 = 自動
PRELOAD = os.getenv("WHISPER_PRELOAD", "true").lower() == "true"
MAX_UPLOAD_BYTES = int(os.getenv("ASR_MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))
ALLOWED_LANGUAGES = {"ja", "en", "auto"}

_model = None
_model_lock = threading.Lock()
_load_error: Optional[str] = None


def get_model():
    """モデルを遅延ロードする。初回はダウンロードが走るため数分かかることがある。"""
    global _model, _load_error
    if _model is not None:
        return _model
    with _model_lock:
        if _model is None:
            from faster_whisper import WhisperModel

            started = time.perf_counter()
            logger.info("loading whisper model=%s device=%s compute_type=%s", MODEL_NAME, DEVICE, COMPUTE_TYPE)
            try:
                _model = WhisperModel(
                    MODEL_NAME,
                    device=DEVICE,
                    compute_type=COMPUTE_TYPE,
                    download_root=DOWNLOAD_ROOT,
                    cpu_threads=CPU_THREADS,
                )
                _load_error = None
            except Exception as exc:  # ダウンロード失敗など
                _load_error = str(exc)
                logger.exception("failed to load whisper model")
                raise
            logger.info("model loaded in %.1fs", time.perf_counter() - started)
    return _model


def _safe_load() -> None:
    try:
        get_model()
    except Exception:
        pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # 起動をブロックしないよう別スレッドでモデルをロードする
    if PRELOAD:
        threading.Thread(target=_safe_load, daemon=True).start()
    yield


app = FastAPI(title="ASR service (faster-whisper)", lifespan=lifespan)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": MODEL_NAME,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "loaded": _model is not None,
        "load_error": _load_error,
    }


@app.post("/transcribe")
def transcribe(
    file: UploadFile = File(...),
    language: str = Form("ja"),
    initial_prompt: str = Form(""),
    vad_filter: bool = Form(True),
    beam_size: int = Form(5),
):
    if language not in ALLOWED_LANGUAGES:
        raise HTTPException(status_code=400, detail=f"language must be one of {sorted(ALLOWED_LANGUAGES)}")
    if not 1 <= beam_size <= 10:
        raise HTTPException(status_code=400, detail="beam_size must be between 1 and 10")

    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="audio file is too large")
    if not data:
        raise HTTPException(status_code=400, detail="audio file is empty")

    try:
        model = get_model()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"model is not available: {exc}")

    started = time.perf_counter()
    try:
        # faster-whisper はファイルライクオブジェクトを PyAV でデコードし 16kHz モノラルに変換する
        segments_iter, info = model.transcribe(
            io.BytesIO(data),
            language=None if language == "auto" else language,
            beam_size=beam_size,
            vad_filter=vad_filter,
            # 固有名詞 (キャラクター名など) を事前に与えると認識されやすくなる
            initial_prompt=initial_prompt.strip()[:200] or None,
            condition_on_previous_text=False,
        )
        # segments はジェネレーター。list 化した時点で実際の推論が走る
        segments = [
            {
                "id": seg.id,
                "start": round(seg.start, 2),
                "end": round(seg.end, 2),
                "text": seg.text.strip(),
                "avg_logprob": round(seg.avg_logprob, 3),
                "no_speech_prob": round(seg.no_speech_prob, 3),
            }
            for seg in segments_iter
        ]
    except Exception as exc:
        logger.exception("transcription failed")
        raise HTTPException(status_code=422, detail=f"could not decode or transcribe audio: {exc}")

    elapsed = time.perf_counter() - started
    duration = float(info.duration or 0.0)
    return {
        "text": "".join(s["text"] for s in segments),
        "segments": segments,
        "language": info.language,
        "language_probability": round(info.language_probability, 3),
        "duration_sec": round(duration, 2),
        "processing_sec": round(elapsed, 2),
        # Real Time Factor: 1 秒の音声を処理するのに何秒かかったか (小さいほど速い)
        "rtf": round(elapsed / duration, 3) if duration > 0 else None,
        "model": MODEL_NAME,
    }
