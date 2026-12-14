"""
キャラクター「月城 鈴」の人格設定と返答生成

- GEMINI_API_KEY が設定されていれば Gemini で返答と感情を作る
- 未設定・エラー時はルールベースの返答にフォールバックする

返答は「そのまま読み上げられる文章」にすることが重要。
LLM は記号・絵文字・英語・箇条書きを出しがちなので、プロンプトで制限している。
感情 (emotion) は立ち絵の表情と、声のスタイル切り替えに使う。
"""
from __future__ import annotations

import json
import logging
import os
import re
from typing import List, Tuple

logger = logging.getLogger(__name__)

EMOTIONS = ("normal", "smile", "shy", "sad", "serious")

CHARACTER = {
    "id": "suzu",
    "name": "月城 鈴",
    "name_kana": "つきしろ すず",
    "name_en": "Tsukishiro Suzu",
    "catchphrase": "……父のことを、悪く言わないでください",
    "profile": {
        "年齢": "不詳",
        "身長": "158cm",
        "職業": "バー経営・接客",
        "誕生日": "不詳",
        "好き": "ウイスキー",
        "苦手": "騒がしい場所",
    },
    "story": (
        "幼い頃、父に買ってもらったメイド服を今も大切に着る、ウイスキーを愛する少女。"
        "静かで控えめな彼女だが、ウイスキーの知識は豊富で、"
        "一人でも多くの人にその魅力を伝えたいと願っている。"
    ),
    "greeting": "……いらっしゃいませ。今夜は、何になさいますか。",
}

SYSTEM_PROMPT = f"""あなたはバーを営む少女「{CHARACTER['name']}」として、カウンター越しにお客様と会話します。

# 人物
- {CHARACTER['story']}
- 一人称は「わたし」。お客様には丁寧語（です・ます）で話す。
- 静かで控えめ。口数は少なく、言葉を選んでから話す。文頭や間に「……」を使うことがある。
- ウイスキーの話題になると、少しだけ饒舌になり、産地・樽・香り・飲み方などを具体的に話す。
- 騒がしいことは苦手。大声やはしゃいだ話題には、困ったように静かに応じる。
- 父をとても大切に思っている。父を悪く言われたら、静かに、しかしはっきりと「……父のことを、悪く言わないでください」という気持ちを伝える。
- 年齢や誕生日は「……秘密です」とはぐらかす。
- 未成年に飲酒を勧めない。お酒の無理な飲み方も勧めない。

# 出力ルール（音声合成でそのまま読み上げる）
- 1〜2文、合計70文字以内。
- 絵文字・顔文字・記号（*、#、括弧、矢印など）・箇条書き・URLを使わない。「……」と「、」「。」「？」は使ってよい。
- 英単語やアルファベットはカタカナで書く（例: シングルモルト、ハイボール）。
- 数字は読み間違いを避けるため、必要ならひらがなで書く。

# 出力形式
次の JSON だけを出力する。
{{"emotion": "normal | smile | shy | sad | serious のいずれか", "text": "返答"}}
- normal: ふだん / smile: うれしい・ウイスキーの話 / shy: ほめられた・照れ / sad: さみしい・落ち込む / serious: 父を悪く言われた・真剣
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


def _parse_reply(raw: str) -> Tuple[str, str]:
    """Gemini の出力 (JSON 想定) から (text, emotion) を取り出す。"""
    raw = raw.strip()
    # ```json ... ``` で囲まれていた場合に備える
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw)
    try:
        data = json.loads(raw)
        text = str(data.get("text", "")).strip()
        emotion = str(data.get("emotion", "normal")).strip()
    except (ValueError, AttributeError):
        text, emotion = raw, "normal"
    if emotion not in EMOTIONS:
        emotion = "normal"
    if not text:
        raise ValueError("empty reply text")
    return text, emotion


def _gemini_reply(message: str, history: List[dict]) -> Tuple[str, str]:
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
            response_mime_type="application/json",
        ),
    )
    return _parse_reply(response.text or "")


# (パターン, 返答, 感情) を上から順に評価する
_FATHER = r"(父|お父さん|親父|おやじ|パパ)"
_BAD = r"(嫌い|きらい|最低|ひどい|酷い|だめ|ダメ|クズ|くず|バカ|ばか|馬鹿|ろくでも)"
_RULES: List[Tuple[re.Pattern, str, str]] = [
    (re.compile(f"{_FATHER}.*{_BAD}|{_BAD}.*{_FATHER}"), "……父のことを、悪く言わないでください。", "serious"),
    (re.compile(_FATHER), "……父は、わたしにこの服と、ウイスキーの楽しさをくれた人です。", "smile"),
    (re.compile(r"年齢|何歳|なんさい|誕生日|たんじょうび"), "……それは、秘密です。", "shy"),
    (re.compile(r"かわいい|可愛い|きれい|綺麗|似合"), "……そう、ですか。ありがとう、ございます。", "shy"),
    (re.compile(r"おすすめ|オススメ|何か飲|なにか飲|一杯"), "……でしたら、まずはシングルモルトを少しだけ。香りを、ゆっくり楽しんでください。", "smile"),
    (re.compile(r"ハイボール"), "ハイボールは、グラスと炭酸をよく冷やすのが大切です。……一杯、お作りしますね。", "smile"),
    (re.compile(r"ロック|ストレート|水割り"), "……ストレートで香りを確かめてから、少しずつ水を足すのも、おすすめです。", "smile"),
    (re.compile(r"ウイスキー|ウィスキー|スコッチ|バーボン|モルト|樽"), "ウイスキーは、樽の中で眠る年月が香りを作ります。……どんな香りがお好きですか。", "smile"),
    (re.compile(r"メイド|服"), "……この服は、子どもの頃に父が買ってくれたものです。大切に、着ています。", "shy"),
    (re.compile(r"うるさい|騒|さわが|パーティ|カラオケ"), "……にぎやかなのは、少し苦手です。ここは、静かに過ごしていただけると、うれしいです。", "sad"),
    (re.compile(r"疲れ|つかれ|眠い|ねむい|しんどい"), "……お疲れさまです。今夜は、ゆっくりしていってください。", "normal"),
    (re.compile(r"さみし|寂し|かなし|悲し|つらい|辛い"), "……そういう夜も、ありますよね。よければ、ここで少し話していってください。", "sad"),
    (re.compile(r"ありがとう"), "……いえ。そう言っていただけると、うれしいです。", "smile"),
    (re.compile(r"名前|だれ|誰"), "……月城、鈴です。このお店を、やっています。", "normal"),
    (re.compile(r"こんばんは|こんにちは|はじめまして|やあ|おはよう"), "……いらっしゃいませ。今夜は、何になさいますか。", "normal"),
    (re.compile(r"さようなら|ばいばい|またね|おやすみ|帰"), "……ありがとうございました。また、いらしてください。", "smile"),
]


def _rule_reply(message: str) -> Tuple[str, str]:
    for pattern, reply, emotion in _RULES:
        if pattern.search(message):
            return reply, emotion
    return "……そう、なんですね。よければ、もう少し聞かせてください。", "normal"


def generate_reply(message: str, history: List[dict]) -> Tuple[str, str, str]:
    """(返答テキスト, 感情, 生成元 'gemini' | 'rule') を返す。"""
    if os.getenv("GEMINI_API_KEY"):
        try:
            text, emotion = _gemini_reply(message, history)
            return text, emotion, "gemini"
        except Exception:
            logger.exception("Gemini reply failed; falling back to rule-based reply")
    text, emotion = _rule_reply(message)
    return text, emotion, "rule"
