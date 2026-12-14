import React, { useRef, useState } from "react";
import CharacterAvatar, { AvatarState } from "./CharacterAvatar";
import { buildTimeline, splitSentences } from "./lipsync";
import { useLipSyncPlayer } from "./useLipSyncPlayer";
import { useRecorder } from "./useRecorder";
import { ChatTurn, chatReply, speak, transcribe } from "../../services/voiceService";

interface Props {
  speaker: number;
  characterName: string;
}

interface Latency {
  asr?: number;
  llm?: number;
  firstAudio?: number;
  total?: number;
}

interface LogItem extends ChatTurn {
  id: number;
  source?: string;
  latency?: Latency;
}

let nextId = 1;

/**
 * 音声対話: 録音 → ASR → 返答生成 → TTS → 口パク再生
 * 各段の待ち時間を表示して、どこがボトルネックかを確認できるようにしている。
 */
const ConversationTab: React.FC<Props> = ({ speaker, characterName }) => {
  const recorder = useRecorder();
  const player = useLipSyncPlayer();
  const [state, setState] = useState<AvatarState>("idle");
  const [log, setLog] = useState<LogItem[]>([]);
  const [text, setText] = useState("");
  const [initialPrompt, setInitialPrompt] = useState(characterName);
  const [error, setError] = useState<string | null>(null);
  // 新しい発話が始まったら古い処理の結果は捨てる (割り込み対応)
  const generationRef = useRef(0);

  const busy = state === "thinking" || state === "speaking";

  const updateLatency = (id: number, latency: Latency) => {
    setLog((prev) => prev.map((l) => (l.id === id ? { ...l, latency: { ...latency } } : l)));
  };

  const respond = async (message: string, startedAt: number, latency: Latency, gen: number) => {
    const history: ChatTurn[] = log.map(({ role, text: t }) => ({ role, text: t }));
    setLog((prev) => [...prev, { id: nextId++, role: "user", text: message }]);
    setState("thinking");

    const t0 = performance.now();
    const reply = await chatReply(message, history);
    if (gen !== generationRef.current) return;
    latency.llm = Math.round(performance.now() - t0);

    const id = nextId++;
    setLog((prev) => [...prev, { id, role: "assistant", text: reply.reply, source: reply.source, latency: { ...latency } }]);

    // 文ごとに合成リクエストを先に投げておき、1 文目が届いたらすぐ再生する
    const pending = splitSentences(reply.reply).map((s) => speak(s, speaker));
    // 割り込みで途中終了したとき、残りのリクエストの失敗が未処理エラーにならないようにする
    pending.forEach((p) => p.catch(() => undefined));
    for (let i = 0; i < pending.length; i++) {
      const result = await pending[i];
      if (gen !== generationRef.current) return;
      if (i === 0) {
        latency.firstAudio = Math.round(performance.now() - startedAt);
        updateLatency(id, latency);
      }
      setState("speaking");
      await player.play(result.audio, buildTimeline(result.query));
      if (gen !== generationRef.current) return;
    }
    latency.total = Math.round(performance.now() - startedAt);
    updateLatency(id, latency);
  };

  const run = async (task: (gen: number) => Promise<void>) => {
    const gen = ++generationRef.current;
    setError(null);
    try {
      await task(gen);
    } catch (e) {
      if (gen === generationRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (gen === generationRef.current) setState("idle");
    }
  };

  const toggleRecording = async () => {
    if (!recorder.recording) {
      setError(null);
      // 話している途中でも割り込めるようにする (バージイン)
      generationRef.current++;
      player.stop();
      try {
        await recorder.start();
        setState("listening");
      } catch (e) {
        setState("idle");
        setError(e instanceof Error ? e.message : "マイクを使用できません");
      }
      return;
    }
    const blob = await recorder.stop();
    await run(async (gen) => {
      const startedAt = performance.now();
      setState("thinking");
      const asr = await transcribe(blob, { initialPrompt });
      if (gen !== generationRef.current) return;
      const latency: Latency = { asr: Math.round(performance.now() - startedAt) };
      const message = asr.text.trim();
      if (!message) throw new Error("音声を認識できませんでした。もう一度話しかけてください");
      await respond(message, startedAt, latency, gen);
    });
  };

  const sendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText("");
    await run((gen) => respond(message, performance.now(), {}, gen));
  };

  return (
    <div className="vc-conversation">
      <div className="vc-conversation__stage">
        <CharacterAvatar
          mouth={player.mouth}
          state={recorder.recording ? "listening" : state}
          name={characterName}
          level={recorder.level}
        />
        <button
          type="button"
          className={`vc-btn vc-btn--mic ${recorder.recording ? "vc-btn--recording" : ""}`}
          onClick={toggleRecording}
          disabled={state === "thinking"}
        >
          {recorder.recording ? "■ 話し終わったらクリック" : "🎙 クリックして話しかける"}
        </button>
        <form className="vc-row" onSubmit={sendText}>
          <input
            className="vc-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="マイクが使えない場合はテキストで"
            maxLength={300}
          />
          <button className="vc-btn" type="submit" disabled={busy || recorder.recording || !text.trim()}>送信</button>
        </form>
        <label className="vc-field">
          ASR ヒント (initial_prompt)
          <input className="vc-input" value={initialPrompt} onChange={(e) => setInitialPrompt(e.target.value)} maxLength={200} />
          <small>キャラクター名や固有名詞を入れると、その表記で認識されやすくなります</small>
        </label>
        {error && <p className="vc-error">{error}</p>}
      </div>

      <div className="vc-conversation__log">
        {log.length === 0 && <p className="vc-hint">マイクボタンを押して話しかけてみてください。</p>}
        {log.map((item) => (
          <div key={item.id} className={`vc-bubble vc-bubble--${item.role}`}>
            <div>{item.text}</div>
            {item.role === "assistant" && (
              <div className="vc-bubble__meta">
                返答: {item.source === "gemini" ? "Gemini" : "ルールベース"}
                {item.latency?.asr !== undefined && ` / ASR ${item.latency.asr}ms`}
                {item.latency?.llm !== undefined && ` / 返答生成 ${item.latency.llm}ms`}
                {item.latency?.firstAudio !== undefined && ` / 最初の音声まで ${item.latency.firstAudio}ms`}
                {item.latency?.total !== undefined && ` / 合計 ${item.latency.total}ms`}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default ConversationTab;
