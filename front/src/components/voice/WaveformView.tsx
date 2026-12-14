import React, { useEffect, useRef, useState } from "react";
import { TimelineFrame } from "./lipsync";

interface Props {
  audio: Blob | null;
  timeline: TimelineFrame[];
}

interface DecodedInfo {
  sampleRate: number;
  duration: number;
  peak: number;
}

const HEIGHT = 220;
const WAVE_H = 140; // 上段: 波形 / 下段: 音高とモーラ

/**
 * 合成結果の WAV 波形と、AudioQuery の音高 (pitch) ・モーラ境界を重ねて描画する。
 * 「読み (モーラ)」→「音の長さ・高さ」→「波形」の対応を目で確認するための部品。
 */
const WaveformView: React.FC<Props> = ({ audio, timeline }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [info, setInfo] = useState<DecodedInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audio) return;
    let cancelled = false;

    (async () => {
      try {
        const ctx = new AudioContext();
        const buffer = await ctx.decodeAudioData(await audio.arrayBuffer());
        ctx.close().catch(() => undefined);
        if (cancelled) return;

        const width = canvas.clientWidth || 800;
        canvas.width = width * window.devicePixelRatio;
        canvas.height = HEIGHT * window.devicePixelRatio;
        const g = canvas.getContext("2d");
        if (!g) return;
        g.scale(window.devicePixelRatio, window.devicePixelRatio);
        g.clearRect(0, 0, width, HEIGHT);

        const data = buffer.getChannelData(0);
        const duration = buffer.duration;
        const x = (sec: number) => (sec / duration) * width;

        // 波形 (1 ピクセルごとの最小値・最大値)
        let peak = 0;
        const step = Math.max(1, Math.floor(data.length / width));
        g.fillStyle = "#6a8ae0";
        for (let px = 0; px < width; px++) {
          let min = 1;
          let max = -1;
          const from = px * step;
          for (let i = from; i < from + step && i < data.length; i++) {
            if (data[i] < min) min = data[i];
            if (data[i] > max) max = data[i];
          }
          peak = Math.max(peak, Math.abs(min), Math.abs(max));
          const mid = WAVE_H / 2;
          g.fillRect(px, mid - max * mid, 1, Math.max(1, (max - min) * mid));
        }

        // モーラ境界 (子音の始まり、子音が無ければ母音の始まり)
        g.strokeStyle = "rgba(0,0,0,0.12)";
        timeline.forEach((f) => {
          if (!f.moraStart) return;
          g.beginPath();
          g.moveTo(x(f.start), 0);
          g.lineTo(x(f.start), HEIGHT);
          g.stroke();
        });

        // 音高 (pitch=0 は無声なので描かない)
        const voiced = timeline.filter((f) => f.pitch > 0);
        if (voiced.length) {
          const pMin = Math.min(...voiced.map((f) => f.pitch));
          const pMax = Math.max(...voiced.map((f) => f.pitch));
          const range = Math.max(0.1, pMax - pMin);
          const y = (p: number) => HEIGHT - 12 - ((p - pMin) / range) * (HEIGHT - WAVE_H - 30);
          g.strokeStyle = "#e0566a";
          g.lineWidth = 3;
          voiced.forEach((f) => {
            g.beginPath();
            g.moveTo(x(f.start), y(f.pitch));
            g.lineTo(x(f.end), y(f.pitch));
            g.stroke();
          });
          g.lineWidth = 1;
        }

        // モーラ文字 (母音フレームの中央に描画)
        g.font = "12px sans-serif";
        g.textAlign = "center";
        g.fillStyle = "#333";
        timeline.forEach((f) => {
          if (f.isPause || !f.isVowel) return;
          g.fillText(f.text, x((f.start + f.end) / 2), WAVE_H + 14);
        });

        setInfo({ sampleRate: buffer.sampleRate, duration, peak });
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "波形を描画できませんでした");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [audio, timeline]);

  if (!audio) return null;

  return (
    <div className="vc-wave">
      <canvas ref={canvasRef} style={{ width: "100%", height: HEIGHT }} />
      <div className="vc-wave__legend">
        <span><i className="vc-swatch vc-swatch--wave" />波形 (振幅)</span>
        <span><i className="vc-swatch vc-swatch--pitch" />音高 (AudioQuery の pitch)</span>
        {info && (
          <span>
            {info.sampleRate.toLocaleString()} Hz / {info.duration.toFixed(2)} 秒 / ピーク {info.peak.toFixed(2)}
          </span>
        )}
      </div>
      {error && <p className="vc-error">{error}</p>}
    </div>
  );
};

export default WaveformView;
