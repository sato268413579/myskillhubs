import React, { useState } from "react";
import { AccentPhrase, AudioQuery } from "../../services/voiceService";

interface Props {
  query: AudioQuery;
  busy: boolean;
  /** アクセント位置を変えたときに呼ばれる (親で /mora_data を呼んで音高を再計算する) */
  onAccentChange: (phraseIndex: number, accent: number) => void;
  /** 音高・長さを直接編集したとき */
  onQueryChange: (query: AudioQuery) => void;
}

interface Selected {
  phrase: number;
  mora: number;
}

/**
 * アクセント句とモーラの編集 UI。
 *
 * 日本語の標準語アクセントは「高低アクセント」で、アクセント核 (下がり目) の位置で決まる。
 *   例: 箸 (ハ'シ, 核=1) / 橋 (ハシ', 核=2) / 端 (ハシ, 核なし=平板)
 * VOICEVOX では平板型も accent=モーラ数 として表される。
 */
const AccentEditor: React.FC<Props> = ({ query, busy, onAccentChange, onQueryChange }) => {
  const [selected, setSelected] = useState<Selected | null>(null);

  const voiced = query.accent_phrases.flatMap((p) => p.moras.map((m) => m.pitch)).filter((p) => p > 0);
  const pMin = voiced.length ? Math.min(...voiced) : 0;
  const pMax = voiced.length ? Math.max(...voiced) : 1;
  const barHeight = (pitch: number) => (pitch <= 0 ? 4 : 10 + ((pitch - pMin) / Math.max(0.1, pMax - pMin)) * 40);

  const updateMora = (field: "pitch" | "vowel_length", value: number) => {
    if (!selected) return;
    const phrases: AccentPhrase[] = query.accent_phrases.map((p, pi) =>
      pi !== selected.phrase ? p : {
        ...p,
        moras: p.moras.map((m, mi) => (mi !== selected.mora ? m : { ...m, [field]: value })),
      },
    );
    onQueryChange({ ...query, accent_phrases: phrases });
  };

  const selMora = selected ? query.accent_phrases[selected.phrase]?.moras[selected.mora] : undefined;

  return (
    <div className="vc-accent">
      <p className="vc-hint">
        モーラをクリックすると「そのモーラの直後で音が下がる」ようにアクセント核を移動し、音高を再計算します。
        棒の高さは音高 (pitch)、赤い ▼ がアクセント核です。
      </p>
      <div className="vc-accent__phrases">
        {query.accent_phrases.map((phrase, pi) => (
          <div key={pi} className="vc-accent__phrase">
            <div className="vc-accent__moras">
              {phrase.moras.map((mora, mi) => {
                const isNucleus = phrase.accent === mi + 1 && phrase.accent !== phrase.moras.length;
                const isSelected = selected?.phrase === pi && selected?.mora === mi;
                return (
                  <button
                    key={mi}
                    type="button"
                    disabled={busy}
                    className={`vc-mora ${isSelected ? "vc-mora--selected" : ""} ${mora.pitch <= 0 ? "vc-mora--unvoiced" : ""}`}
                    onClick={() => {
                      setSelected({ phrase: pi, mora: mi });
                      if (phrase.accent !== mi + 1) onAccentChange(pi, mi + 1);
                    }}
                    title={`${mora.consonant ?? ""}${mora.vowel} / pitch ${mora.pitch.toFixed(2)} / ${(((mora.consonant_length ?? 0) + mora.vowel_length) * 1000).toFixed(0)}ms`}
                  >
                    <span className="vc-mora__nucleus">{isNucleus ? "▼" : ""}</span>
                    <span className="vc-mora__bar" style={{ height: barHeight(mora.pitch) }} />
                    <span className="vc-mora__text">{mora.text}</span>
                    <span className="vc-mora__phoneme">{mora.consonant ?? ""}{mora.vowel}</span>
                  </button>
                );
              })}
            </div>
            <div className="vc-accent__meta">
              {phrase.accent === phrase.moras.length ? "句内で下がらない (平板型など)" : `核: ${phrase.accent}`}
              {phrase.is_interrogative ? " / 疑問" : ""}
              {phrase.pause_mora ? " / 句末ポーズ" : ""}
            </div>
          </div>
        ))}
      </div>

      {selMora && (
        <div className="vc-accent__detail">
          <strong>選択中: 「{selMora.text}」</strong>
          <label>
            音高 pitch: {selMora.pitch.toFixed(2)}
            <input
              type="range" min={0} max={6.5} step={0.01}
              value={selMora.pitch}
              disabled={busy}
              onChange={(e) => updateMora("pitch", Number(e.target.value))}
            />
          </label>
          <label>
            母音の長さ: {(selMora.vowel_length * 1000).toFixed(0)} ms
            <input
              type="range" min={0.01} max={0.4} step={0.005}
              value={selMora.vowel_length}
              disabled={busy}
              onChange={(e) => updateMora("vowel_length", Number(e.target.value))}
            />
          </label>
          <small>pitch を 0 にすると無声 (ささやき) になります。値は対数 F0 です。</small>
        </div>
      )}
    </div>
  );
};

export default AccentEditor;
