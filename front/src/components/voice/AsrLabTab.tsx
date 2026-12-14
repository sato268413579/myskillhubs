import React, { useState } from "react";
import { useRecorder } from "./useRecorder";
import { AsrResult, transcribe } from "../../services/voiceService";

/**
 * 音声認識を単体で試す画面。
 * セグメントごとの信頼度 (avg_logprob) や無音らしさ (no_speech_prob) を見て、
 * 誤認識・幻聴 (無音から文章をでっち上げる現象) の傾向をつかむ。
 */
const AsrLabTab: React.FC = () => {
  const recorder = useRecorder();
  const [language, setLanguage] = useState<"ja" | "en" | "auto">("ja");
  const [vad, setVad] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<AsrResult | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognize = async (blob: Blob) => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(URL.createObjectURL(blob));
    setBusy(true);
    setError(null);
    try {
      setResult(await transcribe(blob, { language, vadFilter: vad, initialPrompt: prompt }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async () => {
    try {
      if (recorder.recording) {
        await recognize(await recorder.stop());
      } else {
        setError(null);
        await recorder.start();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) recognize(file);
  };

  return (
    <div className="vc-lab">
      <section className="vc-card">
        <h3>音声認識 (faster-whisper)</h3>
        <div className="vc-params">
          <label className="vc-param">
            言語
            <select value={language} onChange={(e) => setLanguage(e.target.value as "ja" | "en" | "auto")}>
              <option value="ja">日本語 (ja)</option>
              <option value="en">英語 (en)</option>
              <option value="auto">自動判定</option>
            </select>
          </label>
          <label className="vc-check">
            <input type="checkbox" checked={vad} onChange={(e) => setVad(e.target.checked)} />
            VAD (無音区間を除去)
          </label>
          <label className="vc-param vc-param--wide">
            initial_prompt (固有名詞のヒント)
            <input className="vc-input" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例: ソラ、ずんだもん、推し活" maxLength={200} />
          </label>
        </div>
        <div className="vc-row">
          <button
            type="button"
            className={`vc-btn vc-btn--mic ${recorder.recording ? "vc-btn--recording" : ""}`}
            onClick={toggle}
            disabled={busy}
          >
            {recorder.recording ? "■ 停止して認識" : "🎙 録音開始"}
          </button>
          <label className="vc-btn vc-btn--ghost">
            音声ファイルを選択
            <input type="file" accept="audio/*,video/webm" onChange={onFile} hidden disabled={busy} />
          </label>
          {recorder.recording && (
            <div className="vc-level vc-level--inline"><div className="vc-level__bar" style={{ width: `${Math.round(recorder.level * 100)}%` }} /></div>
          )}
          {busy && <span className="vc-hint">認識中… (初回はモデルのダウンロードで数分かかります)</span>}
        </div>
        {audioUrl && <audio className="vc-audio" controls src={audioUrl} />}
        {error && <p className="vc-error">{error}</p>}
      </section>

      {result && (
        <section className="vc-card">
          <h3>結果</h3>
          <p className="vc-result-text">{result.text || "(認識結果なし)"}</p>
          <dl className="vc-dl">
            <dt>モデル</dt><dd>{result.model}</dd>
            <dt>言語</dt><dd>{result.language} ({Math.round(result.language_probability * 100)}%)</dd>
            <dt>音声長 / 処理時間</dt><dd>{result.duration_sec} 秒 / {result.processing_sec} 秒 (往復 {result.roundtrip_ms} ms)</dd>
            <dt>RTF</dt><dd>{result.rtf ?? "-"} <small>1 未満なら実時間より速い</small></dd>
          </dl>
          <table className="vc-table">
            <thead>
              <tr><th>開始</th><th>終了</th><th>テキスト</th><th>avg_logprob</th><th>no_speech_prob</th></tr>
            </thead>
            <tbody>
              {result.segments.map((s) => (
                <tr key={s.id} className={s.avg_logprob < -1 || s.no_speech_prob > 0.6 ? "vc-table__warn" : ""}>
                  <td>{s.start.toFixed(2)}</td>
                  <td>{s.end.toFixed(2)}</td>
                  <td>{s.text}</td>
                  <td>{s.avg_logprob}</td>
                  <td>{s.no_speech_prob}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="vc-hint">黄色の行は信頼度が低い (avg_logprob &lt; -1) か無音の可能性が高い (no_speech_prob &gt; 0.6) セグメントです。</p>
        </section>
      )}
    </div>
  );
};

export default AsrLabTab;
