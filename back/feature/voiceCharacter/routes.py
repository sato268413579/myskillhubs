"""
キャラクター音声対話 (TTS / ASR) API

ブラウザ → Flask(api) → VOICEVOX ENGINE / ASR サービス の順に中継する。
中継にすることで
  - 既存のログイン (Flask-Login) をそのまま使える
  - VOICEVOX / ASR のポートをブラウザに公開しなくてよい
  - 入力サイズや値の範囲をここで検証できる

TTS は VOICEVOX の 2 段階 API をそのまま見せる構成にしている。
  1. /audio_query : テキスト → 読み・アクセント・音高・音素長 (AudioQuery)   ← 「読み方を決める処理」
  2. /synthesis   : AudioQuery → WAV 波形                                      ← 「声の波形を作る処理」
"""
from __future__ import annotations

import base64
import os
import re
import time
from typing import Any, Dict, List

import requests
from flask import Blueprint, Response, jsonify, request
from flask_login import login_required

from .character import CHARACTER, generate_reply
from .text_normalizer import normalize_text

voice_character_bp = Blueprint("voiceCharacter", __name__, url_prefix="/api/voice")

VOICEVOX_URL = os.getenv("VOICEVOX_URL", "http://voicevox:50021").rstrip("/")
ASR_URL = os.getenv("ASR_URL", "http://asr:8000").rstrip("/")
TTS_TIMEOUT = float(os.getenv("VOICEVOX_TIMEOUT_SEC", "60"))
ASR_TIMEOUT = float(os.getenv("ASR_TIMEOUT_SEC", "300"))

MAX_TEXT_LENGTH = 300
MAX_AUDIO_BYTES = 15 * 1024 * 1024
MAX_ACCENT_PHRASES = 200
UUID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")
KATAKANA_RE = re.compile(r"^[ァ-ヴー]+$")
WORD_TYPES = {"PROPER_NOUN", "COMMON_NOUN", "VERB", "ADJECTIVE", "SUFFIX"}

# AudioQuery の全体パラメーターと許容範囲 (VOICEVOX エディターの UI 範囲に準拠)
QUERY_PARAM_RANGES = {
    "speedScale": (0.5, 2.0),
    "pitchScale": (-0.15, 0.15),
    "intonationScale": (0.0, 2.0),
    "volumeScale": (0.0, 2.0),
    "prePhonemeLength": (0.0, 1.5),
    "postPhonemeLength": (0.0, 1.5),
}
SAMPLING_RATES = {24000, 44100, 48000}


class VoiceApiError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.message = message
        self.status = status


@voice_character_bp.errorhandler(VoiceApiError)
def _handle_voice_error(err: VoiceApiError):
    return jsonify({"success": False, "error": err.message}), err.status


# ---------------------------------------------------------------------------
# 上流サービスとの通信
# ---------------------------------------------------------------------------
def _call(method: str, base: str, path: str, timeout: float, **kwargs) -> requests.Response:
    service = "VOICEVOX" if base == VOICEVOX_URL else "ASR"
    try:
        res = requests.request(method, f"{base}{path}", timeout=timeout, **kwargs)
    except requests.exceptions.Timeout:
        raise VoiceApiError(f"{service} の応答がタイムアウトしました", 504)
    except requests.exceptions.ConnectionError:
        raise VoiceApiError(f"{service} に接続できません。コンテナが起動しているか確認してください", 503)
    if res.status_code >= 400:
        detail = res.text[:300]
        try:
            body = res.json()
            detail = body.get("detail", detail) if isinstance(body, dict) else detail
        except ValueError:
            pass
        status = 400 if res.status_code in (400, 413, 422) else 502
        raise VoiceApiError(f"{service} エラー ({res.status_code}): {detail}", status)
    return res


def _vv(method: str, path: str, **kwargs) -> requests.Response:
    return _call(method, VOICEVOX_URL, path, TTS_TIMEOUT, **kwargs)


# ---------------------------------------------------------------------------
# 入力検証
# ---------------------------------------------------------------------------
def _json_body() -> Dict[str, Any]:
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise VoiceApiError("JSON ボディが必要です", 400)
    return body


def _speaker(body: Dict[str, Any]) -> int:
    try:
        speaker = int(body.get("speaker", 3))
    except (TypeError, ValueError):
        raise VoiceApiError("speaker は整数で指定してください", 400)
    if not 0 <= speaker <= 100000:
        raise VoiceApiError("speaker の値が不正です", 400)
    return speaker


def _text(body: Dict[str, Any], key: str = "text") -> str:
    text = str(body.get(key, "")).strip()
    if not text:
        raise VoiceApiError(f"{key} を入力してください", 400)
    if len(text) > MAX_TEXT_LENGTH:
        raise VoiceApiError(f"{key} は {MAX_TEXT_LENGTH} 文字以内にしてください", 400)
    return text


def _apply_params(query: Dict[str, Any], params: Any) -> Dict[str, Any]:
    if not isinstance(params, dict):
        return query
    for key, (low, high) in QUERY_PARAM_RANGES.items():
        if key in params:
            try:
                value = float(params[key])
            except (TypeError, ValueError):
                raise VoiceApiError(f"{key} は数値で指定してください", 400)
            query[key] = min(max(value, low), high)
    if "outputSamplingRate" in params:
        try:
            rate = int(params["outputSamplingRate"])
        except (TypeError, ValueError):
            rate = -1
        if rate not in SAMPLING_RATES:
            raise VoiceApiError(f"outputSamplingRate は {sorted(SAMPLING_RATES)} のいずれかです", 400)
        query["outputSamplingRate"] = rate
    return query


def _validate_query(query: Any) -> Dict[str, Any]:
    if not isinstance(query, dict) or not isinstance(query.get("accent_phrases"), list):
        raise VoiceApiError("query (AudioQuery) が不正です", 400)
    if len(query["accent_phrases"]) > MAX_ACCENT_PHRASES:
        raise VoiceApiError("アクセント句が多すぎます", 400)
    return query


def _prepare_text(body: Dict[str, Any]):
    raw = _text(body)
    if body.get("normalize", True):
        text, applied = normalize_text(raw)
        if not text:
            raise VoiceApiError("正規化の結果、読み上げる文字が残りませんでした", 400)
    else:
        text, applied = raw, []
    return raw, text, applied


def _audio_query(text: str, speaker: int) -> Dict[str, Any]:
    return _vv("POST", "/audio_query", params={"text": text, "speaker": speaker}).json()


def _synthesis(query: Dict[str, Any], speaker: int) -> bytes:
    return _vv("POST", "/synthesis", params={"speaker": speaker}, json=query).content


# ---------------------------------------------------------------------------
# 状態確認・話者
# ---------------------------------------------------------------------------
@voice_character_bp.route("/health", methods=["GET"])
@login_required
def health():
    result: Dict[str, Any] = {"success": True, "character": CHARACTER}
    try:
        result["voicevox"] = {"ok": True, "version": _call("GET", VOICEVOX_URL, "/version", 3).json()}
    except VoiceApiError as err:
        result["voicevox"] = {"ok": False, "error": err.message}
    try:
        result["asr"] = {"ok": True, **_call("GET", ASR_URL, "/health", 3).json()}
    except VoiceApiError as err:
        result["asr"] = {"ok": False, "error": err.message}
    result["llm"] = {"enabled": bool(os.getenv("GEMINI_API_KEY"))}
    return jsonify(result)


@voice_character_bp.route("/speakers", methods=["GET"])
@login_required
def speakers():
    styles: List[Dict[str, Any]] = []
    for speaker in _vv("GET", "/speakers").json():
        for style in speaker.get("styles", []):
            # 歌唱用スタイルなどは除外し、読み上げ (talk) だけを返す
            if style.get("type", "talk") != "talk":
                continue
            styles.append({
                "id": style["id"],
                "speaker_name": speaker["name"],
                "style_name": style["name"],
                "speaker_uuid": speaker.get("speaker_uuid"),
            })
    return jsonify({"success": True, "speakers": styles})


# ---------------------------------------------------------------------------
# TTS: 読み方を決める処理 (テキスト解析)
# ---------------------------------------------------------------------------
@voice_character_bp.route("/tts/query", methods=["POST"])
@login_required
def tts_query():
    """テキスト → AudioQuery (アクセント句・モーラ・音高・音素長)"""
    body = _json_body()
    speaker = _speaker(body)
    raw, text, applied = _prepare_text(body)
    started = time.perf_counter()
    query = _apply_params(_audio_query(text, speaker), body.get("params"))
    return jsonify({
        "success": True,
        "input_text": raw,
        "normalized_text": text,
        "applied_rules": applied,
        "query": query,
        "elapsed_ms": round((time.perf_counter() - started) * 1000),
    })


@voice_character_bp.route("/tts/mora-data", methods=["POST"])
@login_required
def tts_mora_data():
    """アクセント位置を変えたアクセント句から、音高と音素長を再計算する"""
    body = _json_body()
    speaker = _speaker(body)
    phrases = body.get("accent_phrases")
    if not isinstance(phrases, list) or not phrases or len(phrases) > MAX_ACCENT_PHRASES:
        raise VoiceApiError("accent_phrases が不正です", 400)
    for phrase in phrases:
        moras = phrase.get("moras") if isinstance(phrase, dict) else None
        if not isinstance(moras, list) or not moras:
            raise VoiceApiError("各アクセント句に moras が必要です", 400)
        accent = phrase.get("accent")
        if not isinstance(accent, int) or not 1 <= accent <= len(moras):
            raise VoiceApiError("accent は 1 〜 モーラ数 の整数で指定してください", 400)
    updated = _vv("POST", "/mora_data", params={"speaker": speaker}, json=phrases).json()
    return jsonify({"success": True, "accent_phrases": updated})


# ---------------------------------------------------------------------------
# TTS: 声の波形を作る処理 (音響モデル + ボコーダー)
# ---------------------------------------------------------------------------
@voice_character_bp.route("/tts/synthesize", methods=["POST"])
@login_required
def tts_synthesize():
    """AudioQuery → WAV。編集済みの AudioQuery をそのまま渡せる"""
    body = _json_body()
    speaker = _speaker(body)
    query = _apply_params(_validate_query(body.get("query")), body.get("params"))
    started = time.perf_counter()
    wav = _synthesis(query, speaker)
    elapsed = round((time.perf_counter() - started) * 1000)
    return Response(wav, mimetype="audio/wav", headers={
        "X-Synthesis-Ms": str(elapsed),
        # フロント (localhost:3000) から独自ヘッダーを読めるようにする
        "Access-Control-Expose-Headers": "X-Synthesis-Ms",
    })


@voice_character_bp.route("/tts/speak", methods=["POST"])
@login_required
def tts_speak():
    """テキスト → (AudioQuery, WAV) を 1 回で返す。会話用"""
    body = _json_body()
    speaker = _speaker(body)
    raw, text, applied = _prepare_text(body)

    t0 = time.perf_counter()
    query = _apply_params(_audio_query(text, speaker), body.get("params"))
    t1 = time.perf_counter()
    wav = _synthesis(query, speaker)
    t2 = time.perf_counter()

    return jsonify({
        "success": True,
        "input_text": raw,
        "normalized_text": text,
        "applied_rules": applied,
        "query": query,
        "audio_base64": base64.b64encode(wav).decode("ascii"),
        "timings_ms": {
            "audio_query": round((t1 - t0) * 1000),
            "synthesis": round((t2 - t1) * 1000),
        },
    })


# ---------------------------------------------------------------------------
# ユーザー辞書 (読み間違いを直す一番確実な方法)
# ---------------------------------------------------------------------------
@voice_character_bp.route("/dict", methods=["GET"])
@login_required
def dict_list():
    words = _vv("GET", "/user_dict").json()
    items = [{"uuid": uuid, **word} for uuid, word in words.items()]
    return jsonify({"success": True, "words": items})


@voice_character_bp.route("/dict", methods=["POST"])
@login_required
def dict_add():
    body = _json_body()
    surface = _text(body, "surface")
    pronunciation = str(body.get("pronunciation", "")).strip()
    if not KATAKANA_RE.match(pronunciation):
        raise VoiceApiError("読みは全角カタカナで入力してください", 400)
    try:
        accent_type = int(body.get("accent_type", 0))
        priority = int(body.get("priority", 5))
    except (TypeError, ValueError):
        raise VoiceApiError("accent_type と priority は整数で指定してください", 400)
    if not 0 <= priority <= 10:
        raise VoiceApiError("priority は 0〜10 です", 400)
    word_type = body.get("word_type", "PROPER_NOUN")
    if word_type not in WORD_TYPES:
        raise VoiceApiError("word_type が不正です", 400)

    uuid = _vv("POST", "/user_dict_word", params={
        "surface": surface,
        "pronunciation": pronunciation,
        "accent_type": accent_type,
        "word_type": word_type,
        "priority": priority,
    }).json()
    return jsonify({"success": True, "uuid": uuid})


@voice_character_bp.route("/dict/<word_uuid>", methods=["DELETE"])
@login_required
def dict_delete(word_uuid: str):
    if not UUID_RE.match(word_uuid):
        raise VoiceApiError("uuid が不正です", 400)
    _vv("DELETE", f"/user_dict_word/{word_uuid}")
    return jsonify({"success": True})


# ---------------------------------------------------------------------------
# ASR
# ---------------------------------------------------------------------------
@voice_character_bp.route("/asr/transcribe", methods=["POST"])
@login_required
def asr_transcribe():
    if request.content_length and request.content_length > MAX_AUDIO_BYTES:
        raise VoiceApiError("音声ファイルは 15MB 以下にしてください", 413)
    audio = request.files.get("file")
    if audio is None:
        raise VoiceApiError("file (音声) が必要です", 400)

    language = request.form.get("language", "ja")
    if language not in ("ja", "en", "auto"):
        raise VoiceApiError("language は ja / en / auto のいずれかです", 400)
    vad_filter = request.form.get("vad_filter", "true").lower() == "true"
    initial_prompt = request.form.get("initial_prompt", "")[:200]

    started = time.perf_counter()
    res = _call(
        "POST", ASR_URL, "/transcribe", ASR_TIMEOUT,
        data={"language": language, "vad_filter": str(vad_filter).lower(), "initial_prompt": initial_prompt},
        files={"file": (audio.filename or "audio.webm", audio.stream, audio.mimetype or "application/octet-stream")},
    )
    result = res.json()
    result["roundtrip_ms"] = round((time.perf_counter() - started) * 1000)
    return jsonify({"success": True, **result})


# ---------------------------------------------------------------------------
# 会話 (キャラクターの返答生成)
# ---------------------------------------------------------------------------
@voice_character_bp.route("/chat/reply", methods=["POST"])
@login_required
def chat_reply():
    body = _json_body()
    message = _text(body, "message")
    history = body.get("history") or []
    if not isinstance(history, list):
        raise VoiceApiError("history は配列で指定してください", 400)
    history = [h for h in history if isinstance(h, dict)][-10:]

    started = time.perf_counter()
    reply, source = generate_reply(message, history)
    return jsonify({
        "success": True,
        "reply": reply,
        "source": source,
        "elapsed_ms": round((time.perf_counter() - started) * 1000),
    })
