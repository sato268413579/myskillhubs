import { AudioQuery, Mora } from "../../services/voiceService";

/**
 * 口の形 (ビセム)。日本語は母音 5 種 + 閉口でおおむね表現できる。
 * Live2D などの 2D キャラクターでも「あいうえお」の口パクはこの考え方で作られる。
 */
export type MouthShape = "a" | "i" | "u" | "e" | "o" | "closed";

export interface TimelineFrame {
  start: number;   // 秒
  end: number;     // 秒
  text: string;    // モーラ (表示用)
  phoneme: string; // 子音 or 母音の音素
  pitch: number;
  mouth: MouthShape;
  isPause: boolean;
  isVowel: boolean;   // 母音フレームなら true (子音フレームは false)
  moraStart: boolean; // モーラの先頭フレームなら true
}

// 両唇音は口を閉じてから開く
const BILABIAL = new Set(["m", "my", "b", "by", "p", "py"]);

function vowelToMouth(vowel: string): MouthShape {
  switch (vowel) {
    case "a": return "a";
    case "i": return "i";
    case "u": return "u";
    case "e": return "e";
    case "o": return "o";
    // 無声化した母音 (大文字) はほとんど口が動かない
    case "A": case "O": case "E": return "u";
    case "I": case "U": return "closed";
    default: return "closed"; // N(ん) / cl(っ) / pau(無音)
  }
}

function pushMora(frames: TimelineFrame[], mora: Mora, t: number, speed: number, isPause: boolean): number {
  const cLen = (mora.consonant_length || 0) / speed;
  const vLen = (mora.vowel_length || 0) / speed;
  const hasConsonant = Boolean(mora.consonant) && cLen > 0;
  if (hasConsonant) {
    frames.push({
      start: t, end: t + cLen, text: mora.text, phoneme: mora.consonant as string, pitch: mora.pitch,
      mouth: BILABIAL.has(mora.consonant as string) ? "closed" : vowelToMouth(mora.vowel),
      isPause, isVowel: false, moraStart: !isPause,
    });
    t += cLen;
  }
  frames.push({
    start: t, end: t + vLen, text: mora.text, phoneme: mora.vowel, pitch: mora.pitch,
    mouth: vowelToMouth(mora.vowel), isPause, isVowel: true, moraStart: !isPause && !hasConsonant,
  });
  return t + vLen;
}

/**
 * AudioQuery の音素長からタイムラインを作る。
 * 合成音声は「どの音をいつ鳴らすか」が事前にわかるので、音量解析よりも正確に口パクできる。
 * (pauseLength など一部パラメーターは考慮していない近似)
 */
export function buildTimeline(query: AudioQuery): TimelineFrame[] {
  const speed = query.speedScale > 0 ? query.speedScale : 1;
  const frames: TimelineFrame[] = [];
  let t = 0;
  const pre = query.prePhonemeLength / speed;
  const pause = { text: "", phoneme: "pau", pitch: 0, mouth: "closed" as MouthShape, isPause: true, isVowel: false, moraStart: false };
  frames.push({ start: 0, end: pre, ...pause });
  t = pre;
  for (const phrase of query.accent_phrases) {
    for (const mora of phrase.moras) t = pushMora(frames, mora, t, speed, false);
    if (phrase.pause_mora) t = pushMora(frames, phrase.pause_mora, t, speed, true);
  }
  frames.push({ start: t, end: t + query.postPhonemeLength / speed, ...pause });
  return frames;
}

export function mouthAt(frames: TimelineFrame[], time: number): MouthShape {
  for (const f of frames) {
    if (time >= f.start && time < f.end) return f.mouth;
  }
  return "closed";
}

/**
 * 長い返答を文単位に分割する。
 * 全文の合成を待たずに 1 文目から再生を始めると、体感の待ち時間が短くなる。
 */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
