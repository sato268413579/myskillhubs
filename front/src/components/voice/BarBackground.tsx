import React from "react";

// 棚に並べるボトル (x, 幅, 高さ, 色)
const BOTTLES: [number, number, number, string][] = [
  [40, 22, 70, "#6b3b1c"], [70, 18, 82, "#2f4a2a"], [96, 24, 64, "#8a5a24"], [128, 16, 90, "#3b2a44"],
  [152, 22, 74, "#a0682a"], [184, 20, 68, "#5a2a22"], [212, 26, 60, "#7b5a2e"],
  [1010, 22, 72, "#7a4a1f"], [1040, 18, 86, "#2b3e2c"], [1066, 24, 66, "#93602a"], [1098, 16, 92, "#45304f"],
  [1122, 22, 70, "#a36a2b"], [1154, 20, 64, "#5d2c24"], [1182, 26, 78, "#6e4b25"],
];

const Shelf: React.FC<{ y: number }> = ({ y }) => (
  <g>
    {BOTTLES.map(([x, w, h, c], i) => (
      <g key={i} transform={`translate(${x}, ${y - h})`}>
        <rect x={w * 0.35} y={-14} width={w * 0.3} height={18} fill={c} opacity="0.9" />
        <rect width={w} height={h} rx={w * 0.25} fill={c} opacity="0.85" />
        <rect x={w * 0.15} y={h * 0.35} width={w * 0.7} height={h * 0.3} fill="#e9dcc3" opacity="0.35" />
        <rect x={w * 0.12} y={6} width={3} height={h - 12} fill="#fff" opacity="0.12" />
      </g>
    ))}
    <rect x="0" y={y} width="1240" height="10" fill="#3a2418" />
  </g>
);

/** 夜のバーの背景 (画像を使わず SVG で描画) */
const BarBackground: React.FC = () => (
  <svg className="vc-bar-bg" viewBox="0 0 1240 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="vc-light" cx="50%" cy="20%" r="70%">
        <stop offset="0%" stopColor="#5a3b2c" />
        <stop offset="60%" stopColor="#24160f" />
        <stop offset="100%" stopColor="#120b08" />
      </radialGradient>
      <radialGradient id="vc-lamp" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffcf86" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#ffcf86" stopOpacity="0" />
      </radialGradient>
    </defs>
    <rect width="1240" height="800" fill="url(#vc-light)" />
    <Shelf y={230} />
    <Shelf y={400} />
    {[200, 620, 1040].map((x) => (
      <g key={x}>
        <line x1={x} y1="0" x2={x} y2="60" stroke="#1a100b" strokeWidth="2" />
        <circle cx={x} cy="70" r="10" fill="#ffd79a" />
        <circle cx={x} cy="90" r="130" fill="url(#vc-lamp)" />
      </g>
    ))}
  </svg>
);

export default BarBackground;
