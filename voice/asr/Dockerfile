FROM python:3.11-slim

WORKDIR /app

# faster-whisper は CTranslate2 と PyAV(FFmpeg 同梱 wheel) を使うため apt で ffmpeg を入れる必要はない
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 開発時は docker-compose の volume mount (./voice/asr/app:/app/app) で上書きされる
COPY app ./app

# Hugging Face からダウンロードしたモデルの置き場所。named volume をマウントして再ダウンロードを防ぐ
ENV HF_HOME=/models/hf \
    WHISPER_DOWNLOAD_ROOT=/models/whisper \
    PYTHONUNBUFFERED=1

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
