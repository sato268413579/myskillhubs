import React, { useEffect, useMemo, useState } from "react";
import { Emotion } from "../../services/voiceService";
import { CharacterManifest, MOUTH_SHAPES, assetUrl } from "./characterManifest";
import { MouthShape } from "./lipsync";

export type StageState = "idle" | "listening" | "thinking" | "speaking";

interface Props {
  manifest: CharacterManifest;
  mouth: MouthShape;
  emotion: Emotion;
  state: StageState;
  name: string;
  /** 立ち絵の調整モード: クリックした位置を口の位置にする */
  calibrating?: boolean;
  onPickMouth?: (x: number, y: number) => void;
}

/** 描画で作る口。肌色の楕円で元の口を隠し、その上に口の形を描く (viewBox 100x50) */
const DrawnMouth: React.FC<{ shape: MouthShape; skin: string; lip: string; id: string }> = ({ shape, skin, lip, id }) => {
  const inner = "#4a1820";
  const tongue = "#c96b74";
  return (
    <svg viewBox="0 0 100 50" className="vc-mouth" aria-hidden="true">
      <defs>
        <radialGradient id={id}>
          <stop offset="55%" stopColor={skin} stopOpacity="1" />
          <stop offset="100%" stopColor={skin} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="25" rx="48" ry="23" fill={`url(#${id})`} />
      {shape === "closed" && <path d="M39 25 Q50 29.5 61 25" stroke={lip} strokeWidth="2.4" fill="none" strokeLinecap="round" />}
      {shape === "a" && (
        <g>
          <ellipse cx="50" cy="26" rx="9" ry="10" fill={inner} stroke={lip} strokeWidth="1.2" />
          <ellipse cx="50" cy="32" rx="6" ry="3.5" fill={tongue} />
        </g>
      )}
      {shape === "i" && <ellipse cx="50" cy="25" rx="12.5" ry="3.4" fill={inner} stroke={lip} strokeWidth="1.2" />}
      {shape === "u" && <ellipse cx="50" cy="25.5" rx="5.5" ry="5.5" fill={inner} stroke={lip} strokeWidth="1.2" />}
      {shape === "e" && (
        <g>
          <ellipse cx="50" cy="25.5" rx="10.5" ry="6.5" fill={inner} stroke={lip} strokeWidth="1.2" />
          <ellipse cx="50" cy="29" rx="6" ry="2.5" fill={tongue} />
        </g>
      )}
      {shape === "o" && <ellipse cx="50" cy="26" rx="7.5" ry="9" fill={inner} stroke={lip} strokeWidth="1.2" />}
    </svg>
  );
};

/**
 * 立ち絵の表示。
 * 画像 (立ち絵) の上に、口・瞬き・頬の赤みを重ねる。
 * 実案件の Live2D でも「口の開き」「口の形」「目の開閉」をパラメーターで動かす考え方は同じ。
 */
const CharacterStage: React.FC<Props> = ({ manifest, mouth, emotion, state, name, calibrating, onPickMouth }) => {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [missing, setMissing] = useState(false);
  const [blinking, setBlinking] = useState(false);

  const baseImage = assetUrl(manifest.expressions?.[emotion] || manifest.image);
  const sprites = manifest.mouthSprites;
  const useSprites = Boolean(sprites && MOUTH_SHAPES.every((s) => sprites[s]));

  // 画像を先読みして、口や表情の切り替えでちらつかないようにする
  useEffect(() => {
    const urls = [
      manifest.image,
      manifest.eyesClosed,
      ...Object.values(manifest.expressions || {}),
      ...Object.values(manifest.mouthSprites || {}),
    ].filter((u): u is string => Boolean(u));
    urls.forEach((u) => {
      const img = new Image();
      img.src = assetUrl(u);
    });
  }, [manifest]);

  useEffect(() => {
    setMissing(false);
    setSize(null);
  }, [manifest.image]);

  // 3〜6 秒ごとに瞬き
  useEffect(() => {
    if (!manifest.eyesClosed) return;
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setBlinking(true);
        window.setTimeout(() => setBlinking(false), 130);
        schedule();
      }, 3000 + Math.random() * 3000);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [manifest.eyesClosed]);

  const { top, bottom } = manifest.view;
  const span = Math.max(0.05, bottom - top);
  const frameStyle = useMemo<React.CSSProperties>(() => {
    if (!size) return { aspectRatio: "3 / 4" };
    return { aspectRatio: `${size.w} / ${size.h * span}` };
  }, [size, span]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!calibrating || !onPickMouth) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onPickMouth((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };

  const m = manifest.mouth;

  return (
    <div className={`vc-stage vc-stage--${state}`}>
      <div className="vc-stage__frame" style={frameStyle}>
        {missing ? (
          <div className="vc-stage__missing">
            <div className="vc-stage__silhouette" />
            <p>立ち絵の画像が見つかりません。</p>
            <p><code>front/public/characters/suzu/{manifest.image}</code> を配置してください。</p>
          </div>
        ) : (
          <div
            className={`vc-figure ${calibrating ? "vc-figure--calibrating" : ""}`}
            style={{ top: `${(-top / span) * 100}%` }}
            onClick={handleClick}
          >
            <img
              src={baseImage}
              alt={name}
              className="vc-figure__img"
              draggable={false}
              onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setMissing(true)}
            />
            {manifest.eyesClosed && (
              <img src={assetUrl(manifest.eyesClosed)} alt="" aria-hidden="true" className="vc-figure__img vc-figure__layer" style={{ opacity: blinking ? 1 : 0 }} />
            )}
            {emotion === "shy" && manifest.blush && !manifest.expressions?.shy && (
              <>
                {[manifest.blush.left, manifest.blush.right].map((p, i) => (
                  <span
                    key={i}
                    className="vc-blush"
                    style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${manifest.blush!.size * 100}%` }}
                  />
                ))}
              </>
            )}
            {useSprites ? (
              <img src={assetUrl(sprites![mouth] as string)} alt="" aria-hidden="true" className="vc-figure__img vc-figure__layer" />
            ) : (
              <div
                className="vc-mouth-box"
                style={{
                  left: `${m.x * 100}%`,
                  top: `${m.y * 100}%`,
                  width: `${m.width * 100}%`,
                  transform: `translate(-50%, -50%) rotate(${m.angle || 0}deg)`,
                  outline: calibrating ? "1px dashed #ffd27a" : undefined,
                }}
              >
                <DrawnMouth shape={mouth} skin={m.skin} lip={m.lip} id="vc-mouth-skin" />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default CharacterStage;
