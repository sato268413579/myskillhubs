"""
キャラクターの人格設定と返答生成

- GEMINI_API_KEY が設定されていれば Gemini で返答を作る
- 未設定・エラー時はルールベースの返答にフォールバックする

返答は「そのまま読み上げられる文章」にすることが重要。
LLM は記号・絵文字・英語・箇条書きを出しがちなので、プロンプトで制限している。
"""
from __future__ import annotations

import logging
import os
import re
from typing import List, Tuple

logger = logging.getLogger(__name__)

CHARACTER = {
    "id": "sora",
    "name": "ソラ",
    "first_person": "わたし",
    "profile": "空が好きな明るい女の子のアシスタント。好奇心旺盛で、相手の話をよく聞く。",
}

SYSTEM_PROMPT = f"""あなたは2次元キャラクター「{CHARACTER['name']}」として会話します。
プロフィール: {CHARACTER['profile']}
一人称は「{CHARACTER['first_person']}」、語尾は「〜だよ」「〜だね」などのやわらかい話し言葉です。

返答は音声合成でそのまま読み上げます。次のルールを必ず守ってください。
- 2文以内、合計80文字以内
- 絵文字・顔文字・記号（*、#、括弧、矢印など）・箇条書き・URLを使わない
- 英単語やアルファベットはできるだけカタカナかひらがなで書く
- 数字は読み間違いを避けるため、必要なら読み方をひらがなで書く
"""

GEMINI_MODEL = os.getenv("VOICE_CHAT_MODEL", "gemini-2.5-flash")
MAX_HISTORY = 10

_client = None


def _gemini_client():
    global _client
    if _client is None:
        from google import genai  # google-genai (requirements.txt に既存)

        _client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    return _client


def _gemini_reply(message: str, history: List[dict]) -> str:
    from google.genai import types

    contents = []
    for turn in history[-MAX_HISTORY:]:
        role = "model" if turn.get("role") == "assistant" else "user"
        contents.append(types.Content(role=role, parts=[types.Part(text=str(turn.get("text", ""))[:500])]))
    contents.append(types.Content(role="user", parts=[types.Part(text=message)]))

    response = _gemini_client().models.generate_content(
        model=GEMINI_MODEL,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            temperature=0.8,
            max_output_tokens=1024,
        ),
    )
    text = (response.text or "").strip()
    if not text:
        raise ValueError("empty response from Gemini")
    return text


_RULES: List[Tuple[re.Pattern, str]] = [
    (re.compile(r"おはよう"), "おはよう！今日も一緒にがんばろうね。"),
    (re.compile(r"こんにちは|こんにちわ|やあ|はじめまして"), "こんにちは！わたしはソラだよ。お話ししよう。"),
    (re.compile(r"こんばんは"), "こんばんは。夜の空もきれいだよね。"),
    (re.compile(r"名前|だれ|誰"), "わたしはソラ。空が大好きなアシスタントだよ。"),
    (re.compile(r"ありがとう"), "どういたしまして。役に立ててうれしいな。"),
    (re.compile(r"疲れ|つかれ|眠い|ねむい"), "おつかれさま。少し休んで、深呼吸しようね。"),
    (re.compile(r"好き|すき"), "えへへ、そう言ってもらえるとうれしいな。"),
    (re.compile(r"天気|晴れ|雨"), "わたしは空を見るのが好きなんだ。今日はどんな空かな。"),
    (re.compile(r"さようなら|ばいばい|またね|おやすみ"), "またね！いつでも話しかけてね。"),
]


def _rule_reply(message: str) -> str:
    for pattern, reply in _RULES:
        if pattern.search(message):
            return reply
    if len(message) <= 20:
        return f"「{message}」って言ったんだね。もっと聞かせてほしいな。"
    return "そうなんだ。もっとくわしく聞かせてほしいな。"


def generate_reply(message: str, history: List[dict]) -> Tuple[str, str]:
    """(返答テキスト, 返答の生成元 'gemini' | 'rule') を返す。"""
    if os.getenv("GEMINI_API_KEY"):
        try:
            return _gemini_reply(message, history), "gemini"
        except Exception:
            logger.exception("Gemini reply failed; falling back to rule-based reply")
    return _rule_reply(message), "rule"
