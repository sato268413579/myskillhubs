import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import ConversationTab from "../components/voice/ConversationTab";
import TtsLabTab from "../components/voice/TtsLabTab";
import AsrLabTab from "../components/voice/AsrLabTab";
import DictTab from "../components/voice/DictTab";
import { SpeakerStyle, VoiceHealth, getSpeakers, getVoiceHealth } from "../services/voiceService";
import "../css/VoiceCharacter.css";

type Tab = "conversation" | "tts" | "asr" | "dict";

const TABS: { id: Tab; label: string }[] = [
  { id: "conversation", label: "キャラクターと会話" },
  { id: "tts", label: "TTS: 読み・アクセント・波形" },
  { id: "asr", label: "ASR: 音声認識" },
  { id: "dict", label: "ユーザー辞書" },
];

const DEFAULT_SPEAKER = 3; // VOICEVOX の「ずんだもん (ノーマル)」

const VoiceCharacter: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("conversation");
  const [health, setHealth] = useState<VoiceHealth | null>(null);
  const [speakers, setSpeakers] = useState<SpeakerStyle[]>([]);
  const [speaker, setSpeaker] = useState<number>(DEFAULT_SPEAKER);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setError(null);
    try {
      const h = await getVoiceHealth();
      setHealth(h);
      if (h.voicevox.ok) {
        const list = await getSpeakers();
        setSpeakers(list);
        if (list.length && !list.some((s) => s.id === speaker)) setSpeaker(list[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = speakers.find((s) => s.id === speaker);
  const characterName = health?.character.name ?? "ソラ";

  return (
    <main className="vc-page">
      <header className="vc-header">
        <div>
          <button type="button" className="vc-btn vc-btn--ghost" onClick={() => navigate("/")}>← サービス一覧</button>
          <h1>キャラクター音声対話</h1>
          <p className="vc-hint">VOICEVOX (TTS) と faster-whisper (ASR) を使った学習用アプリです。</p>
        </div>
        <div className="vc-status">
          <span className={`vc-dot ${health?.voicevox.ok ? "vc-dot--ok" : "vc-dot--ng"}`} />
          TTS: {health?.voicevox.ok ? `VOICEVOX ${health.voicevox.version}` : health?.voicevox.error ?? "確認中"}
          <br />
          <span className={`vc-dot ${health?.asr.ok && health.asr.loaded ? "vc-dot--ok" : health?.asr.ok ? "vc-dot--wait" : "vc-dot--ng"}`} />
          ASR: {health?.asr.ok
            ? `${health.asr.model} (${health.asr.loaded ? "ロード済み" : health.asr.load_error ? `ロード失敗: ${health.asr.load_error}` : "ロード中"})`
            : health?.asr.error ?? "確認中"}
          <br />
          <span className={`vc-dot ${health?.llm.enabled ? "vc-dot--ok" : "vc-dot--wait"}`} />
          返答: {health?.llm.enabled ? "Gemini" : "ルールベース (GEMINI_API_KEY 未設定)"}
          <br />
          <button type="button" className="vc-btn vc-btn--ghost" onClick={refresh}>再確認</button>
        </div>
      </header>

      <div className="vc-toolbar">
        <label className="vc-param">
          声 (VOICEVOX 話者・スタイル)
          <select value={speaker} onChange={(e) => setSpeaker(Number(e.target.value))} disabled={!speakers.length}>
            {speakers.length === 0 && <option value={speaker}>ID {speaker}</option>}
            {speakers.map((s) => (
              <option key={s.id} value={s.id}>{s.speaker_name} ({s.style_name})</option>
            ))}
          </select>
        </label>
        {current && <span className="vc-credit">VOICEVOX:{current.speaker_name}</span>}
      </div>

      <nav className="vc-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`vc-tab ${tab === t.id ? "vc-tab--active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {error && <p className="vc-error">{error}</p>}

      {tab === "conversation" && <ConversationTab speaker={speaker} characterName={characterName} />}
      {tab === "tts" && <TtsLabTab speaker={speaker} />}
      {tab === "asr" && <AsrLabTab />}
      {tab === "dict" && <DictTab speaker={speaker} />}

      <footer className="vc-footer">
        音声: VOICEVOX{current ? `:${current.speaker_name}` : ""}（各キャラクターの利用規約に従ってください） / 音声認識: faster-whisper / キャラクター「{characterName}」のイラストはこのアプリ用の自作 SVG です
      </footer>
    </main>
  );
};

export default VoiceCharacter;
