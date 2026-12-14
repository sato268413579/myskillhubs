import { useCallback, useRef, useState } from "react";
import { buildTimeline, splitSentences } from "./lipsync";
import { useLipSyncPlayer } from "./useLipSyncPlayer";
import { useRecorder } from "./useRecorder";
import { StageState } from "./CharacterStage";
import {
  ChatTurn, Emotion, VoiceProfile, chatReply, speak, transcribe, voiceFor,
} from "../../services/voiceService";

export interface Latency {
  asr?: number;
  llm?: number;
  firstAudio?: number;
  total?: number;
}

export interface LogItem extends ChatTurn {
  id: number;
  emotion?: Emotion;
  source?: string;
  latency?: Latency;
}

let nextId = 1;

/**
 * 音声対話の流れ: 録音 → ASR → 返答生成 → TTS → 口パク再生
 * 各段の待ち時間を記録して、どこがボトルネックかを確認できるようにしている。
 */
export function useConversation(profile: VoiceProfile | null, initialPrompt: string) {
  const recorder = useRecorder();
  const player = useLipSyncPlayer();
  const [state, setState] = useState<StageState>("idle");
  const [emotion, setEmotion] = useState<Emotion>("normal");
  const [log, setLog] = useState<LogItem[]>([]);
  /** 台詞ウィンドウに出している文 */
  const [line, setLine] = useState<{ speaker: "user" | "assistant"; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 新しい発話が始まったら古い処理の結果は捨てる (割り込み対応)
  const generationRef = useRef(0);

  const updateLatency = (id: number, latency: Latency) => {
    setLog((prev) => prev.map((l) => (l.id === id ? { ...l, latency: { ...latency } } : l)));
  };

  /** 任意の文をキャラクターに話させる (試聴・挨拶用) */
  const say = useCallback(async (text: string, emo: Emotion = "normal", voiceProfile = profile) => {
    if (!voiceProfile) throw new Error("声の設定を読み込み中です");
    const gen = ++generationRef.current;
    player.stop();
    setError(null);
    setEmotion(emo);
    try {
      const sentences = splitSentences(text);
      const pending = sentences.map((s) => speak(s, voiceFor(voiceProfile, emo)));
      pending.forEach((p) => p.catch(() => undefined));
      setState("thinking");
      for (let i = 0; i < pending.length; i++) {
        const result = await pending[i];
        if (gen !== generationRef.current) return;
        setLine({ speaker: "assistant", text: sentences[i] });
        setState("speaking");
        await player.play(result.audio, buildTimeline(result.query));
        if (gen !== generationRef.current) return;
      }
    } catch (e) {
      if (gen === generationRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (gen === generationRef.current) setState("idle");
    }
  }, [player, profile]);

  const respond = async (message: string, startedAt: number, latency: Latency, gen: number) => {
    if (!profile) throw new Error("声の設定を読み込み中です");
    const history: ChatTurn[] = log.map(({ role, text }) => ({ role, text }));
    setLog((prev) => [...prev, { id: nextId++, role: "user", text: message }]);
    setLine({ speaker: "user", text: message });
    setState("thinking");

    const t0 = performance.now();
    const reply = await chatReply(message, history);
    if (gen !== generationRef.current) return;
    latency.llm = Math.round(performance.now() - t0);
    setEmotion(reply.emotion);

    const id = nextId++;
    setLog((prev) => [...prev, {
      id, role: "assistant", text: reply.reply, emotion: reply.emotion, source: reply.source, latency: { ...latency },
    }]);

    // 文ごとに合成リクエストを先に投げておき、1 文目が届いたらすぐ再生する
    const sentences = splitSentences(reply.reply);
    const voice = voiceFor(profile, reply.emotion);
    const pending = sentences.map((s) => speak(s, voice));
    // 割り込みで途中終了したとき、残りのリクエストの失敗が未処理エラーにならないようにする
    pending.forEach((p) => p.catch(() => undefined));
    for (let i = 0; i < pending.length; i++) {
      const result = await pending[i];
      if (gen !== generationRef.current) return;
      if (i === 0) {
        latency.firstAudio = Math.round(performance.now() - startedAt);
        updateLatency(id, latency);
      }
      setLine({ speaker: "assistant", text: sentences[i] });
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
      if (!message) throw new Error("うまく聞き取れませんでした。もう一度話しかけてください");
      await respond(message, startedAt, latency, gen);
    });
  };

  const sendText = async (message: string) => {
    if (!message.trim() || state === "thinking" || state === "speaking" || recorder.recording) return;
    await run((gen) => respond(message.trim(), performance.now(), {}, gen));
  };

  return {
    state: recorder.recording ? ("listening" as StageState) : state,
    emotion,
    setEmotion,
    log,
    line,
    setLine,
    error,
    recorder,
    player,
    toggleRecording,
    sendText,
    say,
  };
}
