import React, { useState } from "react";
import { EMOTION_LABELS, Emotion } from "../../services/voiceService";
import { CharacterManifest, MOUTH_SHAPES } from "./characterManifest";
import { MouthShape } from "./lipsync";

interface Props {
  manifest: CharacterManifest;
  overridden: boolean;
  calibrating: boolean;
  previewMouth: MouthShape | null;
  previewEmotion: Emotion | null;
  onChange: (manifest: CharacterManifest) => void;
  onReset: () => void;
  onCalibratingChange: (value: boolean) => void;
  onPreviewMouth: (shape: MouthShape | null) => void;
  onPreviewEmotion: (emotion: Emotion | null) => void;
}

const MOUTH_LABELS: Record<MouthShape, string> = { closed: "閉", a: "あ", i: "い", u: "う", e: "え", o: "お" };

/**
 * 立ち絵の調整: 口の位置・大きさ・色、表示範囲を画面上で合わせる。
 * 調整結果はこのブラウザに保存され、JSON を manifest.json に貼れば全員に反映される。
 */
const CalibrationPanel: React.FC<Props> = ({
  manifest, overridden, calibrating, previewMouth, previewEmotion,
  onChange, onReset, onCalibratingChange, onPreviewMouth, onPreviewEmotion,
}) => {
  const [copied, setCopied] = useState(false);
  const m = manifest.mouth;
  const setMouth = (patch: Partial<CharacterManifest["mouth"]>) => onChange({ ...manifest, mouth: { ...m, ...patch } });
  const setView = (patch: Partial<CharacterManifest["view"]>) => onChange({ ...manifest, view: { ...manifest.view, ...patch } });
  const json = JSON.stringify(manifest, null, 2);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="vc-lab">
      <section className="vc-card">
        <h3>口の位置</h3>
        <p className="vc-hint">
          「クリックで口の位置を指定」を押してから、立ち絵の口をクリックしてください。
          口の形のボタンで、それぞれの見え方を確認できます。
        </p>
        <div className="vc-row">
          <button type="button" className={`vc-btn ${calibrating ? "vc-btn--primary" : ""}`} onClick={() => onCalibratingChange(!calibrating)}>
            {calibrating ? "指定中…（立ち絵をクリック）" : "クリックで口の位置を指定"}
          </button>
          {MOUTH_SHAPES.map((s) => (
            <button key={s} type="button" className={`vc-chip ${previewMouth === s ? "vc-chip--active" : ""}`} onClick={() => onPreviewMouth(previewMouth === s ? null : s)}>
              {MOUTH_LABELS[s]}
            </button>
          ))}
        </div>
        <div className="vc-params">
          <label className="vc-param vc-param--slider">
            <span>横位置: {m.x.toFixed(3)}</span>
            <input type="range" min={0} max={1} step={0.001} value={m.x} onChange={(e) => setMouth({ x: Number(e.target.value) })} />
          </label>
          <label className="vc-param vc-param--slider">
            <span>縦位置: {m.y.toFixed(3)}</span>
            <input type="range" min={0} max={1} step={0.001} value={m.y} onChange={(e) => setMouth({ y: Number(e.target.value) })} />
          </label>
          <label className="vc-param vc-param--slider">
            <span>大きさ: {m.width.toFixed(3)}</span>
            <input type="range" min={0.01} max={0.2} step={0.001} value={m.width} onChange={(e) => setMouth({ width: Number(e.target.value) })} />
          </label>
          <label className="vc-param vc-param--slider">
            <span>傾き: {(m.angle || 0).toFixed(0)}°</span>
            <input type="range" min={-30} max={30} step={1} value={m.angle || 0} onChange={(e) => setMouth({ angle: Number(e.target.value) })} />
          </label>
          <label className="vc-param">
            肌の色 (元の口を隠す色)
            <input type="color" value={m.skin} onChange={(e) => setMouth({ skin: e.target.value })} />
          </label>
          <label className="vc-param">
            唇の色
            <input type="color" value={m.lip} onChange={(e) => setMouth({ lip: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="vc-card">
        <h3>表示範囲と表情</h3>
        <div className="vc-params">
          <label className="vc-param vc-param--slider">
            <span>上端: {manifest.view.top.toFixed(2)}</span>
            <input type="range" min={0} max={0.6} step={0.01} value={manifest.view.top} onChange={(e) => setView({ top: Math.min(Number(e.target.value), manifest.view.bottom - 0.1) })} />
          </label>
          <label className="vc-param vc-param--slider">
            <span>下端: {manifest.view.bottom.toFixed(2)}</span>
            <input type="range" min={0.2} max={1} step={0.01} value={manifest.view.bottom} onChange={(e) => setView({ bottom: Math.max(Number(e.target.value), manifest.view.top + 0.1) })} />
          </label>
          <label className="vc-param">
            表情の確認
            <select value={previewEmotion ?? ""} onChange={(e) => onPreviewEmotion((e.target.value || null) as Emotion | null)}>
              <option value="">会話に合わせる</option>
              {(Object.keys(EMOTION_LABELS) as Emotion[]).map((emo) => <option key={emo} value={emo}>{EMOTION_LABELS[emo]}</option>)}
            </select>
          </label>
        </div>
        <p className="vc-hint">
          表情ごとの画像・目を閉じた画像・口の差分画像は、manifest.json の <code>expressions</code> / <code>eyesClosed</code> / <code>mouthSprites</code> で指定します。
        </p>
      </section>

      <section className="vc-card">
        <h3>保存</h3>
        <p className="vc-hint">
          調整はこのブラウザにだけ自動保存されています{overridden ? "（manifest.json より優先中）" : ""}。
          他の端末やサーバーにも反映するには、下の JSON を <code>front/public/characters/suzu/manifest.json</code> に貼り付けてください。
        </p>
        <textarea className="vc-textarea vc-code" readOnly rows={12} value={json} />
        <div className="vc-row">
          <button type="button" className="vc-btn vc-btn--primary" onClick={copy}>{copied ? "コピーしました" : "JSON をコピー"}</button>
          <button type="button" className="vc-btn" onClick={onReset} disabled={!overridden}>manifest.json の値に戻す</button>
        </div>
      </section>
    </div>
  );
};

export default CalibrationPanel;
