import React, { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import BarBackground from "../components/voice/BarBackground";
import CharacterStage from "../components/voice/CharacterStage";
import DialogueBox from "../components/voice/DialogueBox";
import ProfileCard from "../components/voice/ProfileCard";
import VoiceTuner from "../components/voice/VoiceTuner";
import CalibrationPanel from "../components/voice/CalibrationPanel";
import TtsLabTab from "../components/voice/TtsLabTab";
import AsrLabTab from "../components/voice/AsrLabTab";
import DictTab from "../components/voice/DictTab";
import { useConversation } from "../components/voice/useConversation";
import {
  CharacterManifest, DEFAULT_MANIFEST, loadManifest, saveOverride,
} from "../components/voice/characterManifest";
import { MouthShape } from "../components/voice/lipsync";
import {
  CharacterInfo, EMOTION_LABELS, Emotion, EngineId, EngineStatus, SpeakerStyle, VoiceHealth, VoiceProfile,
  getCharacter, getSpeakers, getVoiceHealth, getVoiceProfile, saveVoiceProfile, voiceFor,
} from "../services/voiceService";
import "../css/VoiceCharacter.css";

type DevTab = "voice" | "figure" | "tts" | "asr" | "dict";

const DEV_TABS: { id: DevTab; label: string }[] = [
  { id: "voice", label: "声の調整" },
  { id: "figure", label: "立ち絵の調整" },
  { id: "tts", label: "TTS ラボ" },
  { id: "asr", label: "ASR ラボ" },
  { id: "dict", label: "ユーザー辞書" },
];

// 音声認識に「この表記で書いてほしい語」を伝えるヒント
const ASR_HINT = "月城鈴、ウイスキー、シングルモルト、ハイボール、バーボン、スコッチ";

const VoiceCharacter: React.FC = () => {
  const navigate = useNavigate();
  const [health, setHealth] = useState<VoiceHealth | null>(null);
  const [character, setCharacter] = useState<CharacterInfo | null>(null);
  const [profile, setProfile] = useState<VoiceProfile | null>(null);
  const [savedProfile, setSavedProfile] = useState<VoiceProfile | null>(null);
  const [manifest, setManifest] = useState<CharacterManifest>(DEFAULT_MANIFEST);
  const [fileManifest, setFileManifest] = useState<CharacterManifest>(DEFAULT_MANIFEST);
  const [overridden, setOverridden] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showProfile, setShowProfile] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [devTab, setDevTab] = useState<DevTab>("voice");
  const [calibrating, setCalibrating] = useState(false);
  const [previewMouth, setPreviewMouth] = useState<MouthShape | null>(null);
  const [previewEmotion, setPreviewEmotion] = useState<Emotion | null>(null);
  const [text, setText] = useState("");

  const conv = useConversation(savedProfile, ASR_HINT);
  const name = character?.name ?? "月城 鈴";

  const refreshHealth = async () => {
    try {
      setHealth(await getVoiceHealth());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const [c, p, m] = await Promise.all([getCharacter(), getVoiceProfile(), loadManifest()]);
        setCharacter(c);
        setProfile(p);
        setSavedProfile(p);
        setManifest(m.manifest);
        setFileManifest(m.file);
        setOverridden(m.overridden);
        conv.setLine({ speaker: "assistant", text: c.greeting });
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
      refreshHealth();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // クレジット表記用に、会話で使う話者の名前を引く
  const [creditSpeakers, setCreditSpeakers] = useState<SpeakerStyle[]>([]);
  useEffect(() => {
    if (!savedProfile) return;
    getSpeakers(savedProfile.engine).then(setCreditSpeakers).catch(() => setCreditSpeakers([]));
  }, [savedProfile]);
  const creditNames = savedProfile
    ? Array.from(new Set(
      [savedProfile.speaker, ...Object.values(savedProfile.emotion_speakers)]
        .map((id) => creditSpeakers.find((sp) => sp.id === id)?.speaker_name)
        .filter((n): n is string => Boolean(n)),
    ))
    : [];
  const engineLabel = savedProfile?.engine === "aivis" ? "AivisSpeech" : "VOICEVOX";

  const changeManifest = (next: CharacterManifest) => {
    setManifest(next);
    saveOverride(next);
    setOverridden(true);
  };

  const resetManifest = () => {
    saveOverride(null);
    setManifest(fileManifest);
    setOverridden(false);
  };

  const saveProfile = async () => {
    if (!profile) return;
    const result = await saveVoiceProfile(profile);
    setProfile(result);
    setSavedProfile(result);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message) return;
    setText("");
    conv.sendText(message);
  };

  const lastAssistant = [...conv.log].reverse().find((l) => l.role === "assistant");
  const busy = conv.state === "thinking" || conv.state === "speaking";
  const engines: Partial<Record<EngineId, EngineStatus>> = health?.engines ?? {};
  const asrReady = health?.asr.ok && health.asr.loaded;

  return (
    <main className="vc-room">
      <BarBackground />

      <header className="vc-topbar">
        <button type="button" className="vc-icon-btn" onClick={() => navigate("/")} aria-label="サービス一覧に戻る">←</button>
        <div className="vc-topbar__title">
          <span className="vc-topbar__bar">Bar</span> {name}
        </div>
        <div className="vc-topbar__status" title="クリックで再確認" onClick={refreshHealth}>
          <span className={`vc-dot ${engines[savedProfile?.engine ?? "voicevox"]?.ok ? "vc-dot--ok" : "vc-dot--ng"}`} />声
          <span className={`vc-dot ${asrReady ? "vc-dot--ok" : health?.asr.ok ? "vc-dot--wait" : "vc-dot--ng"}`} />聞き取り
          <span className={`vc-dot ${health?.llm.enabled ? "vc-dot--ok" : "vc-dot--wait"}`} />{health?.llm.enabled ? "Gemini" : "定型文"}
        </div>
        <div className="vc-topbar__actions">
          <button type="button" className="vc-btn vc-btn--dark" onClick={() => setShowProfile((v) => !v)}>プロフィール</button>
          <button type="button" className="vc-btn vc-btn--dark" onClick={() => setShowLog((v) => !v)}>会話履歴</button>
          <button type="button" className="vc-icon-btn" onClick={() => setDevOpen((v) => !v)} aria-label="開発者パネル">⚙</button>
        </div>
      </header>

      <section className="vc-scene">
        <CharacterStage
          manifest={manifest}
          mouth={previewMouth ?? conv.player.mouth}
          emotion={previewEmotion ?? conv.emotion}
          state={conv.state}
          name={name}
          calibrating={calibrating}
          onPickMouth={(x, y) => changeManifest({ ...manifest, mouth: { ...manifest.mouth, x, y } })}
        />
        <div className="vc-counter" />
      </section>

      <div className="vc-hud">
        <DialogueBox name={name} line={conv.line} state={conv.state} progress={conv.player.progress} />
        <div className="vc-controls">
          <button
            type="button"
            className={`vc-mic ${conv.recorder.recording ? "vc-mic--on" : ""}`}
            onClick={conv.toggleRecording}
            disabled={conv.state === "thinking" || !savedProfile}
            aria-label={conv.recorder.recording ? "話し終わった" : "話しかける"}
            title={asrReady ? "" : "音声認識のモデルを準備中です"}
          >
            <span className="vc-mic__ring" style={{ transform: `scale(${1 + conv.recorder.level * 0.6})` }} />
            {conv.recorder.recording ? "■" : "🎙"}
          </button>
          <form className="vc-say" onSubmit={submit}>
            <input
              className="vc-say__input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="鈴に話しかける…"
              maxLength={300}
            />
            <button className="vc-btn vc-btn--amber" type="submit" disabled={busy || conv.recorder.recording || !text.trim()}>送る</button>
          </form>
          <button
            type="button"
            className="vc-btn vc-btn--dark"
            disabled={busy || !savedProfile}
            onClick={() => conv.say(lastAssistant?.text ?? character?.greeting ?? "", lastAssistant?.emotion ?? "normal")}
          >
            ▶ もう一度
          </button>
        </div>
        {(conv.error || loadError) && <p className="vc-error vc-error--floating">{conv.error || loadError}</p>}
      </div>

      {showProfile && character && <ProfileCard character={character} onClose={() => setShowProfile(false)} />}

      {showLog && (
        <aside className="vc-history" aria-label="会話履歴">
          <button type="button" className="vc-icon-btn vc-profile__close" onClick={() => setShowLog(false)} aria-label="閉じる">×</button>
          <h4>会話履歴</h4>
          {conv.log.length === 0 && <p className="vc-hint">まだ会話していません。</p>}
          {conv.log.map((item) => (
            <div key={item.id} className={`vc-bubble vc-bubble--${item.role}`}>
              <div>{item.text}</div>
              {item.role === "assistant" && (
                <div className="vc-bubble__meta">
                  {item.emotion && `${EMOTION_LABELS[item.emotion]} / `}
                  {item.source === "gemini" ? "Gemini" : "定型文"}
                  {item.latency?.asr !== undefined && ` / 聞き取り ${item.latency.asr}ms`}
                  {item.latency?.llm !== undefined && ` / 返答 ${item.latency.llm}ms`}
                  {item.latency?.firstAudio !== undefined && ` / 最初の声まで ${item.latency.firstAudio}ms`}
                  {item.latency?.total !== undefined && ` / 合計 ${item.latency.total}ms`}
                </div>
              )}
            </div>
          ))}
        </aside>
      )}

      {devOpen && (
        <aside className="vc-dev" aria-label="開発者パネル">
          <div className="vc-dev__head">
            <strong>開発者パネル</strong>
            <button type="button" className="vc-icon-btn vc-icon-btn--light" onClick={() => { setDevOpen(false); setCalibrating(false); }} aria-label="閉じる">×</button>
          </div>
          <nav className="vc-tabs">
            {DEV_TABS.map((t) => (
              <button key={t.id} type="button" className={`vc-tab ${devTab === t.id ? "vc-tab--active" : ""}`} onClick={() => setDevTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="vc-dev__body">
            {devTab === "voice" && profile && savedProfile && (
              <VoiceTuner
                profile={profile}
                saved={savedProfile}
                engines={engines}
                busy={busy}
                onChange={setProfile}
                onSave={saveProfile}
                onTest={(t, emo) => conv.say(t, emo, profile)}
              />
            )}
            {devTab === "figure" && (
              <CalibrationPanel
                manifest={manifest}
                overridden={overridden}
                calibrating={calibrating}
                previewMouth={previewMouth}
                previewEmotion={previewEmotion}
                onChange={changeManifest}
                onReset={resetManifest}
                onCalibratingChange={setCalibrating}
                onPreviewMouth={setPreviewMouth}
                onPreviewEmotion={setPreviewEmotion}
              />
            )}
            {devTab === "tts" && profile && <TtsLabTab voice={voiceFor(profile)} />}
            {devTab === "asr" && <AsrLabTab />}
            {devTab === "dict" && profile && <DictTab voice={voiceFor(profile)} />}
            <div className="vc-dev__status">
              {Object.entries(engines).map(([id, s]) => (
                <div key={id}>{s?.label}: {s?.ok ? `稼働中 ${s.version ?? ""}` : s?.error}</div>
              ))}
              <div>ASR: {health?.asr.ok ? `${health.asr.model}（${health.asr.loaded ? "ロード済み" : health.asr.load_error ? `ロード失敗: ${health.asr.load_error}` : "ロード中"}）` : health?.asr.error ?? "確認中"}</div>
            </div>
          </div>
        </aside>
      )}

      <footer className="vc-credit-bar">
        音声: {creditNames.length ? creditNames.map((n) => `${engineLabel}:${n}`).join("、") : engineLabel}（話者の利用規約に従ってください） / 音声認識: faster-whisper / キャラクター: {name}
      </footer>
    </main>
  );
};

export default VoiceCharacter;
