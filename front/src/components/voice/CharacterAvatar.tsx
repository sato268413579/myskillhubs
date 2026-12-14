import React from "react";
import { MouthShape } from "./lipsync";

export type AvatarState = "idle" | "listening" | "thinking" | "speaking";

interface Props {
  mouth: MouthShape;
  state: AvatarState;
  name: string;
  level?: number; // マイク入力レベル (0〜1)
}

// 口の形ごとの SVG パス (顔の中心 x=100, 口の基準 y=142)
const MOUTHS: Record<MouthShape, React.ReactElement> = {
  closed: <path d="M90 142 Q100 146 110 142" stroke="#7a3b3b" strokeWidth="2.5" fill="none" strokeLinecap="round" />,
  a: <ellipse cx="100" cy="143" rx="9" ry="9" fill="#a8464a" />,
  i: <ellipse cx="100" cy="142" rx="11" ry="3.5" fill="#a8464a" />,
  u: <ellipse cx="100" cy="143" rx="5" ry="5" fill="#a8464a" />,
  e: <ellipse cx="100" cy="142.5" rx="10" ry="6" fill="#a8464a" />,
  o: <ellipse cx="100" cy="143" rx="7" ry="8.5" fill="#a8464a" />,
};

const STATE_LABEL: Record<AvatarState, string> = {
  idle: "待機中",
  listening: "聞いています…",
  thinking: "考え中…",
  speaking: "話しています",
};

/**
 * 自作のシンプルな 2D キャラクター (SVG)。
 * 実案件では Live2D / VRM などのモデルのパラメーター (例: ParamMouthOpenY, ParamMouthForm)
 * に同じ値を流し込む形になる。
 */
const CharacterAvatar: React.FC<Props> = ({ mouth, state, name, level = 0 }) => {
  return (
    <div className={`vc-avatar vc-avatar--${state}`}>
      <svg viewBox="0 0 200 220" width="220" height="242" role="img" aria-label={`${name} (${STATE_LABEL[state]})`}>
        {/* 後ろ髪 */}
        <path d="M40 100 Q30 190 60 210 L140 210 Q170 190 160 100 Z" fill="#5b7bd5" />
        {/* 首・体 */}
        <rect x="88" y="165" width="24" height="20" fill="#ffe0cc" />
        <path d="M50 220 Q55 180 100 182 Q145 180 150 220 Z" fill="#ffffff" stroke="#c9d6f2" strokeWidth="2" />
        <path d="M92 184 L100 200 L108 184" fill="#5b7bd5" />
        {/* 顔 */}
        <ellipse cx="100" cy="115" rx="52" ry="56" fill="#ffe8d9" />
        {/* 前髪 */}
        <path d="M46 105 Q50 50 100 48 Q150 50 154 105 Q140 80 120 78 Q110 95 92 80 Q70 92 46 105 Z" fill="#6a8ae0" />
        {/* 頬 */}
        <ellipse cx="72" cy="135" rx="9" ry="5" fill="#ffb3b3" opacity="0.6" />
        <ellipse cx="128" cy="135" rx="9" ry="5" fill="#ffb3b3" opacity="0.6" />
        {/* 目 (まばたきは CSS アニメーション) */}
        <g className="vc-avatar__eyes">
          <ellipse cx="80" cy="115" rx="8" ry="11" fill="#2d3a66" />
          <ellipse cx="120" cy="115" rx="8" ry="11" fill="#2d3a66" />
          <circle cx="83" cy="111" r="3" fill="#ffffff" />
          <circle cx="123" cy="111" r="3" fill="#ffffff" />
        </g>
        {/* 眉 */}
        <path d={state === "thinking" ? "M70 96 Q80 92 90 98" : "M70 97 Q80 93 90 97"} stroke="#4a5fa8" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        <path d={state === "thinking" ? "M110 98 Q120 92 130 96" : "M110 97 Q120 93 130 97"} stroke="#4a5fa8" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        {/* 口 */}
        {MOUTHS[mouth]}
        {/* 髪飾り */}
        <circle cx="140" cy="70" r="7" fill="#ffd166" />
      </svg>
      <div className="vc-avatar__name">{name}</div>
      <div className="vc-avatar__state">{STATE_LABEL[state]}</div>
      {state === "listening" && (
        <div className="vc-level" aria-label="マイク入力レベル">
          <div className="vc-level__bar" style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
      )}
    </div>
  );
};

export default CharacterAvatar;
