import { useCallback, useEffect, useRef, useState } from "react";
import { MouthShape, TimelineFrame, mouthAt } from "./lipsync";

/**
 * WAV を再生しながら、タイムラインに合わせて口の形を更新するフック。
 */
export function useLipSyncPlayer() {
  const [mouth, setMouth] = useState<MouthShape>("closed");
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const stopResolveRef = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      URL.revokeObjectURL(audioRef.current.src);
      audioRef.current = null;
    }
    setMouth("closed");
    setPlaying(false);
    stopResolveRef.current?.();
    stopResolveRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  /** 再生が終わる (または stop される) と resolve する */
  const play = useCallback((audio: Blob, timeline: TimelineFrame[]): Promise<void> => {
    stop();
    return new Promise((resolve, reject) => {
      const el = new Audio(URL.createObjectURL(audio));
      audioRef.current = el;
      stopResolveRef.current = resolve;

      const tick = () => {
        setMouth(mouthAt(timeline, el.currentTime));
        rafRef.current = requestAnimationFrame(tick);
      };
      el.onended = () => stop();
      const fail = (e: unknown) => {
        stopResolveRef.current = null; // resolve ではなく reject で終わらせる
        stop();
        reject(e instanceof Error ? e : new Error("音声を再生できませんでした"));
      };
      el.onerror = () => fail(null);
      el.play()
        .then(() => {
          setPlaying(true);
          tick();
        })
        .catch(fail);
    });
  }, [stop]);

  return { mouth, playing, play, stop };
}
