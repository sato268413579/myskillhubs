"""
キャラクターの声の設定 (ボイスプロファイル)

どのエンジン・話者 (スタイル) で、どんな話速・音高・抑揚で話すかを JSON ファイルに保存する。
感情ごとに別のスタイル (例: 照れたときは「ささやき」) を割り当てることもできる。

保存先は VOICE_PROFILE_PATH (既定: back/data/voice_profile.json)。
api コンテナは ./back を /app にマウントしているので、ホスト側の back/data/ に残る。
"""
from __future__ import annotations

import json
import os
import threading
from typing import Any, Dict, Iterable

PROFILE_PATH = os.getenv(
    "VOICE_PROFILE_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "voice_profile.json"),
)

# AudioQuery の全体パラメーターと許容範囲 (VOICEVOX エディターの UI 範囲に準拠)
PARAM_RANGES = {
    "speedScale": (0.5, 2.0),
    "pitchScale": (-0.15, 0.15),
    "intonationScale": (0.0, 2.0),
    "volumeScale": (0.0, 2.0),
    "prePhonemeLength": (0.0, 1.5),
    "postPhonemeLength": (0.0, 1.5),
}

DEFAULT_PROFILE: Dict[str, Any] = {
    "engine": "voicevox",
    # VOICEVOX の 14 は「冥鳴ひまり (ノーマル)」。落ち着いた声なので初期値にしている。
    # エンジンに存在しない ID の場合は、画面側で先頭の話者に置き換える
    "speaker": 14,
    "params": {
        "speedScale": 0.92,
        "pitchScale": 0.0,
        "intonationScale": 0.85,
        "volumeScale": 1.0,
        "prePhonemeLength": 0.1,
        "postPhonemeLength": 0.15,
    },
    # 感情ごとの話者 (スタイル) の上書き。未設定なら speaker を使う
    "emotion_speakers": {},
}

_lock = threading.Lock()


class ProfileError(ValueError):
    pass


def _clamp_params(params: Any) -> Dict[str, float]:
    if not isinstance(params, dict):
        raise ProfileError("params はオブジェクトで指定してください")
    result: Dict[str, float] = {}
    for key, (low, high) in PARAM_RANGES.items():
        value = params.get(key, DEFAULT_PROFILE["params"][key])
        try:
            value = float(value)
        except (TypeError, ValueError):
            raise ProfileError(f"{key} は数値で指定してください")
        result[key] = min(max(value, low), high)
    return result


def _speaker_id(value: Any, name: str) -> int:
    try:
        speaker = int(value)
    except (TypeError, ValueError):
        raise ProfileError(f"{name} は整数で指定してください")
    if not 0 <= speaker <= 2**32:
        raise ProfileError(f"{name} の値が不正です")
    return speaker


def validate(profile: Any, engines: Iterable[str], emotions: Iterable[str]) -> Dict[str, Any]:
    if not isinstance(profile, dict):
        raise ProfileError("JSON オブジェクトで指定してください")
    engines = set(engines)
    engine = profile.get("engine", "voicevox")
    if engine not in engines:
        raise ProfileError(f"engine は {sorted(engines)} のいずれかです")

    emotion_speakers: Dict[str, int] = {}
    raw = profile.get("emotion_speakers") or {}
    if not isinstance(raw, dict):
        raise ProfileError("emotion_speakers はオブジェクトで指定してください")
    allowed = set(emotions)
    for emotion, speaker in raw.items():
        if emotion not in allowed:
            raise ProfileError(f"未知の感情です: {emotion}")
        if speaker is None or speaker == "":
            continue
        emotion_speakers[emotion] = _speaker_id(speaker, f"emotion_speakers.{emotion}")

    return {
        "engine": engine,
        "speaker": _speaker_id(profile.get("speaker"), "speaker"),
        "params": _clamp_params(profile.get("params", {})),
        "emotion_speakers": emotion_speakers,
    }


def load() -> Dict[str, Any]:
    with _lock:
        try:
            with open(PROFILE_PATH, encoding="utf-8") as f:
                data = json.load(f)
        except (FileNotFoundError, ValueError):
            return json.loads(json.dumps(DEFAULT_PROFILE))
    merged = json.loads(json.dumps(DEFAULT_PROFILE))
    merged.update({k: v for k, v in data.items() if k in merged})
    return merged


def save(profile: Dict[str, Any]) -> None:
    path = os.path.abspath(PROFILE_PATH)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp"
    with _lock:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(profile, f, ensure_ascii=False, indent=2)
        os.replace(tmp, path)  # 書き込み途中で壊れないよう、置き換えで保存する
