import React, { useMemo, useState } from "react";
import AccentEditor from "./AccentEditor";
import WaveformView from "./WaveformView";
import { buildTimeline } from "./lipsync";
import {
  AppliedRule, AudioQuery, QueryParams, VoiceSpec, createQuery, recalcMoraData, synthesize,
} from "../../services/voiceService";

interface Props {
  voice: VoiceSpec;
}

// 読み間違いが起きやすい例文
const SAMPLES = [
  "今日は辛いカレーを食べたけど、仕事が辛いわけじゃない。",
  "1日に3,000円使った。10分後に出発するね。",
  "明日は8:30〜9:00に集合だよ〜！！",
  "その方は東京都に行ったらしい。",
  "推し活たのしいwww 😊 https://example.com",
  "AIでTTSとASRを試すのだ。",
];

const PARAM_DEFS: { key: keyof QueryParams; label: string; min: number; max: number; step: number }[] = [
  { key: "speedScale", label: "話速", min: 0.5, max: 2.0, step: 0.05 },
  { key: "pitchScale", label: "音高", min: -0.15, max: 0.15, step: 0.01 },
  { key: "intonationScale", label: "抑揚", min: 0, max: 2, step: 0.05 },
  { key: "volumeScale", label: "音量", min: 0, max: 2, step: 0.05 },
  { key: "prePhonemeLength", label: "開始無音(秒)", min: 0, max: 1.5, step: 0.05 },
  { key: "postPhonemeLength", label: "終了無音(秒)", min: 0, max: 1.5, step: 0.05 },
];

/**
 * TTS の 2 段階を分けて体験する画面
 *   ステップ 1: 読み方を決める処理 (テキスト解析) … /audio_query
 *   ステップ 2: 声の波形を作る処理 (音響モデル + ボコーダー) … /synthesis
 */
const TtsLabTab: React.FC<Props> = ({ voice }) => {
  const [text, setText] = useState(SAMPLES[0]);
  const [normalize, setNormalize] = useState(true);
  const [query, setQuery] = useState<AudioQuery | null>(null);
  const [normalizedText, setNormalizedText] = useState("");
  const [rules, setRules] = useState<AppliedRule[]>([]);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [timings, setTimings] = useState<{ query?: number; synthesis?: number }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timeline = useMemo(() => (query ? buildTimeline(query) : []), [query]);

  const guard = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const setAudioBlob = (blob: Blob | null) => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudio(blob);
    setAudioUrl(blob ? URL.createObjectURL(blob) : null);
  };

  const analyze = () => guard(async () => {
    const res = await createQuery(text, voice, normalize);
    setQuery(res.query);
    setNormalizedText(res.normalized_text);
    setRules(res.applied_rules);
    setTimings({ query: res.elapsed_ms });
    setAudioBlob(null);
  });

  const generate = () => guard(async () => {
    if (!query) return;
    const res = await synthesize(query, voice);
    setTimings((t) => ({ ...t, synthesis: res.elapsedMs }));
    setAudioBlob(res.audio);
  });

  const changeAccent = (phraseIndex: number, accent: number) => guard(async () => {
    if (!query) return;
    const phrases = query.accent_phrases.map((p, i) => (i === phraseIndex ? { ...p, accent } : p));
    const updated = await recalcMoraData(phrases, voice);
    setQuery({ ...query, accent_phrases: updated });
    setAudioBlob(null);
  });

  const changeParam = (key: keyof QueryParams, value: number) => {
    if (!query) return;
    setQuery({ ...query, [key]: value });
    setAudioBlob(null);
  };

  return (
    <div className="vc-lab">
      <section className="vc-card">
        <h3>ステップ 1: 読み方を決める (テキスト解析 → AudioQuery)</h3>
        <div className="vc-samples">
          {SAMPLES.map((s) => (
            <button key={s} type="button" className="vc-chip" onClick={() => setText(s)}>{s}</button>
          ))}
        </div>
        <textarea className="vc-textarea" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} />
        <div className="vc-row">
          <label className="vc-check">
            <input type="checkbox" checked={normalize} onChange={(e) => setNormalize(e.target.checked)} />
            アプリ側のテキスト正規化を使う (URL・絵文字・www・〜 など)
          </label>
          <button className="vc-btn vc-btn--primary" type="button" onClick={analyze} disabled={busy || !text.trim()}>
            読みを解析
          </button>
        </div>

        {query && (
          <>
            {rules.length > 0 && (
              <details className="vc-rules" open>
                <summary>適用した正規化ルール ({rules.length})</summary>
                <ul>
                  {rules.map((r, i) => (
                    <li key={i}><code>{r.rule}</code> {r.description}<br /><small>{r.before} → {r.after}</small></li>
                  ))}
                </ul>
              </details>
            )}
            <dl className="vc-dl">
              <dt>エンジンに渡したテキスト</dt><dd>{normalizedText}</dd>
              <dt>読み (AquesTalk 風記法)</dt>
              <dd><code>{query.kana}</code> <small>' がアクセント核、/ と 、 がアクセント句の区切り、_ は無声化</small></dd>
              <dt>解析時間</dt><dd>{timings.query} ms</dd>
            </dl>
            <AccentEditor
              query={query}
              busy={busy}
              onAccentChange={changeAccent}
              onQueryChange={(q) => { setQuery(q); setAudioBlob(null); }}
            />
          </>
        )}
      </section>

      {query && (
        <section className="vc-card">
          <h3>ステップ 2: 声の波形を作る (AudioQuery → WAV)</h3>
          <div className="vc-params">
            {PARAM_DEFS.map((p) => (
              <label key={p.key} className="vc-param">
                {p.label}: {Number(query[p.key] ?? 0).toFixed(2)}
                <input
                  type="range" min={p.min} max={p.max} step={p.step}
                  value={Number(query[p.key] ?? 0)}
                  onChange={(e) => changeParam(p.key, Number(e.target.value))}
                  disabled={busy}
                />
              </label>
            ))}
            <label className="vc-param">
              サンプリングレート
              <select
                value={query.outputSamplingRate}
                onChange={(e) => changeParam("outputSamplingRate", Number(e.target.value))}
                disabled={busy}
              >
                {[24000, 44100, 48000].map((r) => <option key={r} value={r}>{r} Hz</option>)}
              </select>
            </label>
          </div>
          <button className="vc-btn vc-btn--primary" type="button" onClick={generate} disabled={busy}>
            波形を生成
          </button>
          {timings.synthesis !== undefined && audio && <span className="vc-hint"> 合成時間: {timings.synthesis} ms</span>}
          {audioUrl && <audio className="vc-audio" controls src={audioUrl} />}
          <WaveformView audio={audio} timeline={timeline} />
        </section>
      )}

      {error && <p className="vc-error">{error}</p>}
    </div>
  );
};

export default TtsLabTab;
