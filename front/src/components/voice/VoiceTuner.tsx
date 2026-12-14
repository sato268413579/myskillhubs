import React, { useEffect, useState } from "react";
import {
  EMOTION_LABELS, Emotion, EngineId, EngineStatus, ParamKey, SpeakerStyle, VoiceProfile, getSpeakers,
} from "../../services/voiceService";

interface Props {
  profile: VoiceProfile;
  saved: VoiceProfile;
  engines: Partial<Record<EngineId, EngineStatus>>;
  busy: boolean;
  onChange: (profile: VoiceProfile) => void;
  onSave: () => Promise<void>;
  onTest: (text: string, emotion: Emotion) => void;
}

const PARAMS: { key: ParamKey; label: string; min: number; max: number; step: number; hint: string }[] = [
  { key: "speedScale", label: "話速", min: 0.5, max: 2, step: 0.01, hint: "1 が標準。静かな人物なら少し遅めに" },
  { key: "pitchScale", label: "音高", min: -0.15, max: 0.15, step: 0.005, hint: "0 が標準。大きく動かすと声が崩れやすい" },
  { key: "intonationScale", label: "抑揚", min: 0, max: 2, step: 0.01, hint: "小さいほど平坦で落ち着いた話し方 (AivisSpeech では感情の強さ)" },
  { key: "volumeScale", label: "音量", min: 0, max: 2, step: 0.01, hint: "1 が標準" },
  { key: "prePhonemeLength", label: "話し始めの間", min: 0, max: 1.5, step: 0.01, hint: "秒" },
  { key: "postPhonemeLength", label: "話し終わりの間", min: 0, max: 1.5, step: 0.01, hint: "秒" },
];

const EMOTIONS = Object.keys(EMOTION_LABELS) as Emotion[];

/**
 * 声の調整: エンジン・話者 (スタイル)・パラメーター・感情ごとのスタイルを決めて保存する。
 * 保存した設定は会話で使われる。
 */
const VoiceTuner: React.FC<Props> = ({ profile, saved, engines, busy, onChange, onSave, onTest }) => {
  const [speakers, setSpeakers] = useState<SpeakerStyle[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [testText, setTestText] = useState("……いらっしゃいませ。今夜は、何になさいますか。");
  const [testEmotion, setTestEmotion] = useState<Emotion>("normal");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getSpeakers(profile.engine)
      .then((list) => {
        if (cancelled) return;
        setSpeakers(list);
        // 保存されている話者がこのエンジンに無ければ先頭に合わせる
        if (list.length && !list.some((s) => s.id === profile.speaker)) {
          onChange({ ...profile, speaker: list[0].id, emotion_speakers: {} });
        }
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.engine]);

  const dirty = JSON.stringify(profile) !== JSON.stringify(saved);
  const label = (s: SpeakerStyle) => `${s.speaker_name}（${s.style_name}）`;
  const current = speakers.find((s) => s.id === profile.speaker);

  const setParam = (key: ParamKey, value: number) => onChange({ ...profile, params: { ...profile.params, [key]: value } });
  const setEmotionSpeaker = (emotion: Emotion, value: string) => {
    const next = { ...profile.emotion_speakers };
    if (value === "") delete next[emotion];
    else next[emotion] = Number(value);
    onChange({ ...profile, emotion_speakers: next });
  };

  const save = async () => {
    setMessage(null);
    try {
      await onSave();
      setMessage("保存しました。会話でこの声が使われます。");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="vc-tuner">
      <section className="vc-card">
        <h3>エンジンと声</h3>
        <div className="vc-params">
          <label className="vc-param">
            音声合成エンジン
            <select
              value={profile.engine}
              disabled={busy}
              onChange={(e) => onChange({ ...profile, engine: e.target.value as EngineId, emotion_speakers: {} })}
            >
              {(Object.keys(engines) as EngineId[]).map((id) => (
                <option key={id} value={id} disabled={!engines[id]?.ok}>
                  {engines[id]?.label}{engines[id]?.ok ? "" : "（停止中）"}
                </option>
              ))}
            </select>
          </label>
          <label className="vc-param vc-param--wide">
            基本の声 (話者・スタイル)
            <select value={profile.speaker} disabled={busy || !speakers.length} onChange={(e) => onChange({ ...profile, speaker: Number(e.target.value) })}>
              {speakers.map((s) => <option key={s.id} value={s.id}>{label(s)}</option>)}
            </select>
          </label>
        </div>
        {!engines.aivis && (
          <p className="vc-hint">
            AivisSpeech はローカル環境でだけ使えます（<code>docker compose --profile aivis up -d</code>）。
            自作の音声モデルもこちらで使います。手順は <code>voice/README.md</code> を参照してください。
          </p>
        )}
        {current && <p className="vc-hint">クレジット表記: {profile.engine === "voicevox" ? "VOICEVOX" : "AivisSpeech"}:{current.speaker_name}（話者ごとの利用規約を確認してください）</p>}
      </section>

      <section className="vc-card">
        <h3>話し方</h3>
        <div className="vc-params">
          {PARAMS.map((p) => (
            <label key={p.key} className="vc-param vc-param--slider" title={p.hint}>
              <span>{p.label}: <strong>{profile.params[p.key].toFixed(2)}</strong></span>
              <input
                type="range" min={p.min} max={p.max} step={p.step}
                value={profile.params[p.key]}
                disabled={busy}
                onChange={(e) => setParam(p.key, Number(e.target.value))}
              />
              <small>{p.hint}</small>
            </label>
          ))}
        </div>
      </section>

      <section className="vc-card">
        <h3>感情ごとの声</h3>
        <p className="vc-hint">返答の感情に合わせて、話者のスタイルを切り替えます（例: 照れたときは「ささやき」）。指定しない感情は基本の声で話します。</p>
        <div className="vc-params">
          {EMOTIONS.map((emo) => (
            <label key={emo} className="vc-param">
              {EMOTION_LABELS[emo]}
              <select value={profile.emotion_speakers[emo] ?? ""} disabled={busy} onChange={(e) => setEmotionSpeaker(emo, e.target.value)}>
                <option value="">基本の声</option>
                {speakers.map((s) => <option key={s.id} value={s.id}>{label(s)}</option>)}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="vc-card">
        <h3>試聴と保存</h3>
        <div className="vc-row">
          <input className="vc-input" value={testText} onChange={(e) => setTestText(e.target.value)} maxLength={300} />
          <select value={testEmotion} onChange={(e) => setTestEmotion(e.target.value as Emotion)}>
            {EMOTIONS.map((emo) => <option key={emo} value={emo}>{EMOTION_LABELS[emo]}</option>)}
          </select>
          <button type="button" className="vc-btn" disabled={busy || !testText.trim()} onClick={() => onTest(testText, testEmotion)}>▶ 試聴</button>
        </div>
        <div className="vc-row">
          <button type="button" className="vc-btn vc-btn--primary" disabled={busy || !dirty} onClick={save}>この声で保存</button>
          <button type="button" className="vc-btn" disabled={busy || !dirty} onClick={() => onChange(saved)}>保存した設定に戻す</button>
          {dirty && <span className="vc-hint">未保存の変更があります（試聴には反映されています）</span>}
        </div>
        {message && <p className="vc-ok">{message}</p>}
        {error && <p className="vc-error">{error}</p>}
      </section>
    </div>
  );
};

export default VoiceTuner;
