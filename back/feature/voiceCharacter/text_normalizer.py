"""
TTS に渡す前のテキスト正規化

VOICEVOX は内部で Open JTalk (MeCab + 辞書) を使って「読み」と「アクセント」を決める。
辞書にない書き方 (ネットスラング・絵文字・URL など) はそのまま渡すと
不自然に読まれるため、アプリ側で前処理するのが一般的。

ここでは学習用に「どのルールで何が変わったか」を返す。
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Callable, List, Tuple, Union

Replacement = Union[str, Callable[[re.Match], str]]


@dataclass(frozen=True)
class Rule:
    name: str
    description: str
    pattern: re.Pattern
    replacement: Replacement


# 絵文字のおおまかな範囲 (完全ではない)
_EMOJI = re.compile(
    "["
    "\U0001F300-\U0001FAFF"  # 絵文字・ピクトグラム
    "\U00002600-\U000027BF"  # その他記号・装飾記号
    "\U0001F1E6-\U0001F1FF"  # 国旗
    "\uFE0F\u200D"           # 異体字セレクタ・ZWJ
    "]+"
)

RULES: List[Rule] = [
    Rule(
        "url",
        "URL は一文字ずつ読まれて長くなるため「リンク」に置き換える",
        re.compile(r"https?://[\w/:%#$&?()~.=+\-]+"),
        "リンク",
    ),
    Rule(
        "emoji",
        "絵文字は読みが無い・または想定外の読みになるため削除する",
        _EMOJI,
        "",
    ),
    Rule(
        "laugh_w",
        "文末の「www」を「わら」に置き換える (そのままだと「ダブリュー」と読まれる)",
        re.compile(r"(?<![A-Za-z.])[wW]{2,}(?![A-Za-z.])"),
        "わら",
    ),
    Rule(
        "wave_dash_long_vowel",
        "かなの後ろの「〜」は長音として扱う (Open JTalk は「〜」を「から」と読むことがある)",
        re.compile(r"(?<=[ぁ-んァ-ヶー])[〜~]+"),
        "ー",
    ),
    Rule(
        "repeated_punctuation",
        "「！！！」「？？」など記号の連続を 1 つにまとめる",
        re.compile(r"([!?！？])\1+"),
        lambda m: m.group(1),
    ),
    Rule(
        "ellipsis",
        "「…」「。。。」を読点にして間を作る",
        re.compile(r"(…+|\.{3,}|。{2,})"),
        "、",
    ),
]


def normalize_text(text: str) -> Tuple[str, List[dict]]:
    """テキストを正規化し、(正規化後テキスト, 適用されたルール一覧) を返す。"""
    applied: List[dict] = []

    # 半角カナ → 全角、全角英数 → 半角 など表記ゆれを揃える
    nfkc = unicodedata.normalize("NFKC", text)
    # NFKC は「〜(U+301C)」を変えないが、全角チルダ「～」は半角「~」になる
    if nfkc != text:
        applied.append({"rule": "nfkc", "description": "Unicode NFKC 正規化 (半角カナ→全角 など)", "before": text, "after": nfkc})
    current = nfkc

    for rule in RULES:
        replaced = rule.pattern.sub(rule.replacement, current)
        if replaced != current:
            applied.append({"rule": rule.name, "description": rule.description, "before": current, "after": replaced})
            current = replaced

    # 削除・置換で生じた連続スペースをまとめる
    current = re.sub(r"\s{2,}", " ", current)
    return current.strip(), applied
