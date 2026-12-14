import API_BASE_URL from "../config/api";

// ---------------------------------------------------------------------------
// VOICEVOX の AudioQuery 型 (必要な項目のみ)
// ---------------------------------------------------------------------------
export interface Mora {
  text: string;                    // カタカナ 1 モーラ (例: "コ")
  consonant?: string | null;       // 子音の音素 (例: "k")
  consonant_length?: number | null; // 子音の長さ (秒)
  vowel: string;                   // 母音の音素 (a,i,u,e,o,N,cl,pau。大文字は無声化)
  vowel_length: number;            // 母音の長さ (秒)
  pitch: number;                   // 音高 (対数 F0。0 は無声)
}

export interface AccentPhrase {
  moras: Mora[];
  accent: number;                  // アクセント核の位置 (1 始まり。この直後で音が下がる)
  pause_mora?: Mora | null;        // 句の後ろの無音
  is_interrogative?: boolean;      // 疑問文 (語尾上げ)
}

export interface AudioQuery {
  accent_phrases: AccentPhrase[];
  speedScale: number;
  pitchScale: number;
  intonationScale: number;
  volumeScale: number;
  prePhonemeLength: number;
  postPhonemeLength: number;
  outputSamplingRate: number;
  outputStereo: boolean;
  kana?: string;                   // AquesTalk 風記法の読み
  [key: string]: unknown;
}

export type QueryParams = Partial<Pick<AudioQuery,
  "speedScale" | "pitchScale" | "intonationScale" | "volumeScale" |
  "prePhonemeLength" | "postPhonemeLength" | "outputSamplingRate">>;

export interface AppliedRule {
  rule: string;
  description: string;
  before: string;
  after: string;
}

export interface SpeakerStyle {
  id: number;
  speaker_name: string;
  style_name: string;
  speaker_uuid?: string;
}

export interface VoiceHealth {
  character: { id: string; name: string; profile: string };
  voicevox: { ok: boolean; version?: string; error?: string };
  asr: { ok: boolean; model?: string; loaded?: boolean; load_error?: string | null; error?: string };
  llm: { enabled: boolean };
}

export interface QueryResult {
  input_text: string;
  normalized_text: string;
  applied_rules: AppliedRule[];
  query: AudioQuery;
  elapsed_ms: number;
}

export interface SpeakResult {
  normalized_text: string;
  applied_rules: AppliedRule[];
  query: AudioQuery;
  audio: Blob;
  timings_ms: { audio_query: number; synthesis: number };
}

export interface AsrSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  avg_logprob: number;
  no_speech_prob: number;
}

export interface AsrResult {
  text: string;
  segments: AsrSegment[];
  language: string;
  language_probability: number;
  duration_sec: number;
  processing_sec: number;
  rtf: number | null;
  model: string;
  roundtrip_ms: number;
}

export interface DictWord {
  uuid: string;
  surface: string;
  pronunciation: string;
  accent_type: number;
  priority: number;
  word_type?: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ChatReply {
  reply: string;
  source: "gemini" | "rule";
  elapsed_ms: number;
}

// ---------------------------------------------------------------------------
// 共通
// ---------------------------------------------------------------------------
const BASE = `${API_BASE_URL}/voice`;

async function parseJson<T>(res: Response): Promise<T> {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // JSON 以外 (Flask の 500 HTML など)
  }
  if (!res.ok || !data || data.success === false) {
    throw new Error(data?.error || `リクエストに失敗しました (${res.status})`);
  }
  return data as T;
}

function postJson(path: string, body: unknown): Promise<Response> {
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
export const getVoiceHealth = async (): Promise<VoiceHealth> => {
  const res = await fetch(`${BASE}/health`, { credentials: "include" });
  return parseJson<VoiceHealth>(res);
};

export const getSpeakers = async (): Promise<SpeakerStyle[]> => {
  const res = await fetch(`${BASE}/speakers`, { credentials: "include" });
  const data = await parseJson<{ speakers: SpeakerStyle[] }>(res);
  return data.speakers;
};

/** 読み方を決める処理: テキスト → AudioQuery */
export const createQuery = async (
  text: string, speaker: number, normalize: boolean, params?: QueryParams,
): Promise<QueryResult> => {
  const res = await postJson("/tts/query", { text, speaker, normalize, params });
  return parseJson<QueryResult>(res);
};

/** アクセント位置の変更後に音高・音素長を再計算 */
export const recalcMoraData = async (
  accentPhrases: AccentPhrase[], speaker: number,
): Promise<AccentPhrase[]> => {
  const res = await postJson("/tts/mora-data", { accent_phrases: accentPhrases, speaker });
  const data = await parseJson<{ accent_phrases: AccentPhrase[] }>(res);
  return data.accent_phrases;
};

/** 声の波形を作る処理: AudioQuery → WAV */
export const synthesize = async (
  query: AudioQuery, speaker: number,
): Promise<{ audio: Blob; elapsedMs: number }> => {
  const res = await postJson("/tts/synthesize", { query, speaker });
  if (!res.ok) {
    await parseJson(res); // エラーメッセージを投げる
  }
  return {
    audio: await res.blob(),
    elapsedMs: Number(res.headers.get("X-Synthesis-Ms") || 0),
  };
};

/** テキスト → AudioQuery + WAV を一度に取得 (会話用) */
export const speak = async (
  text: string, speaker: number, params?: QueryParams,
): Promise<SpeakResult> => {
  const res = await postJson("/tts/speak", { text, speaker, normalize: true, params });
  const data = await parseJson<Omit<SpeakResult, "audio"> & { audio_base64: string }>(res);
  return {
    normalized_text: data.normalized_text,
    applied_rules: data.applied_rules,
    query: data.query,
    timings_ms: data.timings_ms,
    audio: base64ToBlob(data.audio_base64, "audio/wav"),
  };
};

export const transcribe = async (
  audio: Blob,
  options: { language?: "ja" | "en" | "auto"; initialPrompt?: string; vadFilter?: boolean } = {},
): Promise<AsrResult> => {
  const form = new FormData();
  const ext = audio.type.includes("mp4") ? "mp4" : audio.type.includes("ogg") ? "ogg" : audio.type.includes("wav") ? "wav" : "webm";
  form.append("file", audio, `recording.${ext}`);
  form.append("language", options.language ?? "ja");
  form.append("initial_prompt", options.initialPrompt ?? "");
  form.append("vad_filter", String(options.vadFilter ?? true));
  const res = await fetch(`${BASE}/asr/transcribe`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  return parseJson<AsrResult>(res);
};

export const chatReply = async (
  message: string, history: ChatTurn[],
): Promise<ChatReply> => {
  const res = await postJson("/chat/reply", { message, history });
  return parseJson<ChatReply>(res);
};

export const listDictWords = async (): Promise<DictWord[]> => {
  const res = await fetch(`${BASE}/dict`, { credentials: "include" });
  const data = await parseJson<{ words: DictWord[] }>(res);
  return data.words;
};

export const addDictWord = async (word: Omit<DictWord, "uuid">): Promise<string> => {
  const res = await postJson("/dict", word);
  const data = await parseJson<{ uuid: string }>(res);
  return data.uuid;
};

export const deleteDictWord = async (uuid: string): Promise<void> => {
  const res = await fetch(`${BASE}/dict/${encodeURIComponent(uuid)}`, {
    method: "DELETE",
    credentials: "include",
  });
  await parseJson(res);
};
