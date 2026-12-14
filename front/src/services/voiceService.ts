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

export type ParamKey =
  | "speedScale" | "pitchScale" | "intonationScale" | "volumeScale"
  | "prePhonemeLength" | "postPhonemeLength";

export type QueryParams = Partial<Record<ParamKey | "outputSamplingRate", number>>;

/** 音声合成エンジン。aivis はローカルで AIVIS_URL を設定したときだけ使える */
export type EngineId = "voicevox" | "aivis";

/** 話す声の指定 (エンジン + 話者スタイル + パラメーター) */
export interface VoiceSpec {
  engine: EngineId;
  speaker: number;
  params?: QueryParams;
}

export type Emotion = "normal" | "smile" | "shy" | "sad" | "serious";

export const EMOTION_LABELS: Record<Emotion, string> = {
  normal: "ふだん",
  smile: "微笑み",
  shy: "照れ",
  sad: "悲しみ",
  serious: "真剣",
};

export interface VoiceProfile {
  engine: EngineId;
  speaker: number;
  params: Record<ParamKey, number>;
  emotion_speakers: Partial<Record<Emotion, number>>;
}

export interface CharacterInfo {
  id: string;
  name: string;
  name_kana: string;
  name_en: string;
  catchphrase: string;
  profile: Record<string, string>;
  story: string;
  greeting: string;
}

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

export interface EngineStatus {
  ok: boolean;
  label: string;
  version?: string;
  error?: string;
}

export interface VoiceHealth {
  character: CharacterInfo;
  engines: Partial<Record<EngineId, EngineStatus>>;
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
  emotion: Emotion;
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

function send(method: "POST" | "PUT", path: string, body: unknown): Promise<Response> {
  return fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
}

const postJson = (path: string, body: unknown) => send("POST", path, body);

function get(path: string): Promise<Response> {
  return fetch(`${BASE}${path}`, { credentials: "include" });
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// ---------------------------------------------------------------------------
// 状態・キャラクター・声の設定
// ---------------------------------------------------------------------------
export const getVoiceHealth = async (): Promise<VoiceHealth> => parseJson<VoiceHealth>(await get("/health"));

export const getCharacter = async (): Promise<CharacterInfo> =>
  (await parseJson<{ character: CharacterInfo }>(await get("/character"))).character;

export const getSpeakers = async (engine: EngineId): Promise<SpeakerStyle[]> =>
  (await parseJson<{ speakers: SpeakerStyle[] }>(await get(`/speakers?engine=${engine}`))).speakers;

export const getVoiceProfile = async (): Promise<VoiceProfile> =>
  (await parseJson<{ profile: VoiceProfile }>(await get("/voice-profile"))).profile;

export const saveVoiceProfile = async (profile: VoiceProfile): Promise<VoiceProfile> =>
  (await parseJson<{ profile: VoiceProfile }>(await send("PUT", "/voice-profile", profile))).profile;

/** プロファイルと感情から、実際に話す声を決める */
export function voiceFor(profile: VoiceProfile, emotion: Emotion = "normal"): VoiceSpec {
  return {
    engine: profile.engine,
    speaker: profile.emotion_speakers[emotion] ?? profile.speaker,
    params: profile.params,
  };
}

// ---------------------------------------------------------------------------
// TTS
// ---------------------------------------------------------------------------
/** 読み方を決める処理: テキスト → AudioQuery */
export const createQuery = async (text: string, voice: VoiceSpec, normalize: boolean): Promise<QueryResult> =>
  parseJson<QueryResult>(await postJson("/tts/query", { text, normalize, ...voice }));

/** アクセント位置の変更後に音高・音素長を再計算 */
export const recalcMoraData = async (accentPhrases: AccentPhrase[], voice: VoiceSpec): Promise<AccentPhrase[]> => {
  const res = await postJson("/tts/mora-data", { accent_phrases: accentPhrases, engine: voice.engine, speaker: voice.speaker });
  return (await parseJson<{ accent_phrases: AccentPhrase[] }>(res)).accent_phrases;
};

/** 声の波形を作る処理: AudioQuery → WAV */
export const synthesize = async (query: AudioQuery, voice: VoiceSpec): Promise<{ audio: Blob; elapsedMs: number }> => {
  const res = await postJson("/tts/synthesize", { query, engine: voice.engine, speaker: voice.speaker });
  if (!res.ok) {
    await parseJson(res); // エラーメッセージを投げる
  }
  return {
    audio: await res.blob(),
    elapsedMs: Number(res.headers.get("X-Synthesis-Ms") || 0),
  };
};

/** テキスト → AudioQuery + WAV を一度に取得 (会話用) */
export const speak = async (text: string, voice: VoiceSpec): Promise<SpeakResult> => {
  const data = await parseJson<Omit<SpeakResult, "audio"> & { audio_base64: string }>(
    await postJson("/tts/speak", { text, normalize: true, ...voice }),
  );
  return {
    normalized_text: data.normalized_text,
    applied_rules: data.applied_rules,
    query: data.query,
    timings_ms: data.timings_ms,
    audio: base64ToBlob(data.audio_base64, "audio/wav"),
  };
};

// ---------------------------------------------------------------------------
// ASR・会話
// ---------------------------------------------------------------------------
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

export const chatReply = async (message: string, history: ChatTurn[]): Promise<ChatReply> =>
  parseJson<ChatReply>(await postJson("/chat/reply", { message, history }));

// ---------------------------------------------------------------------------
// ユーザー辞書 (エンジンごとに別)
// ---------------------------------------------------------------------------
export const listDictWords = async (engine: EngineId): Promise<DictWord[]> =>
  (await parseJson<{ words: DictWord[] }>(await get(`/dict?engine=${engine}`))).words;

export const addDictWord = async (engine: EngineId, word: Omit<DictWord, "uuid">): Promise<string> =>
  (await parseJson<{ uuid: string }>(await postJson("/dict", { ...word, engine }))).uuid;

export const deleteDictWord = async (engine: EngineId, uuid: string): Promise<void> => {
  const res = await fetch(`${BASE}/dict/${encodeURIComponent(uuid)}?engine=${engine}`, {
    method: "DELETE",
    credentials: "include",
  });
  await parseJson(res);
};
