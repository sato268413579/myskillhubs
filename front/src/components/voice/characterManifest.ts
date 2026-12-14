import { Emotion } from "../../services/voiceService";
import { MouthShape } from "./lipsync";

/**
 * 立ち絵の設定ファイル (front/public/characters/<id>/manifest.json)
 *
 * 座標はすべて「画像の幅・高さに対する割合 (0〜1)」で書く。
 * 画像の解像度を変えても、同じ設定のまま使える。
 */
export interface Point {
  x: number;
  y: number;
}

export interface CharacterManifest {
  /** 立ち絵 (必須)。manifest.json と同じフォルダからの相対パス */
  image: string;
  /** 画面に表示する範囲 (縦方向)。上半身だけ見せると口パクが見やすい */
  view: { top: number; bottom: number };
  /** 口の位置と大きさ。画像の口を肌色で隠し、その上に口の形を描く */
  mouth: Point & { width: number; skin: string; lip: string; angle?: number };
  /** 照れたときに頬を赤くする位置 (任意) */
  blush?: { left: Point; right: Point; size: number };
  /** 感情ごとの差し替え画像 (任意、立ち絵と同じサイズ) */
  expressions?: Partial<Record<Emotion, string>>;
  /** 目を閉じた画像 (任意、立ち絵と同じサイズ)。あれば瞬きする */
  eyesClosed?: string;
  /**
   * 口の差分画像 (任意)。立ち絵と同じサイズの透過 PNG で、口の部分だけ描いたもの。
   * 全種類そろっていれば、描画した口の代わりにこれを重ねる
   */
  mouthSprites?: Partial<Record<MouthShape, string>>;
}

export const CHARACTER_ID = "suzu";
export const CHARACTER_DIR = `${process.env.PUBLIC_URL || ""}/characters/${CHARACTER_ID}/`;
const STORAGE_KEY = `vc-manifest-override:${CHARACTER_ID}`;

/** manifest.json が無いときの初期値 (設定画の左の立ち絵を切り抜いた画像を想定した目安) */
export const DEFAULT_MANIFEST: CharacterManifest = {
  image: "standing.png",
  view: { top: 0, bottom: 0.55 },
  mouth: { x: 0.41, y: 0.2, width: 0.045, skin: "#f6e3df", lip: "#a85a64", angle: 0 },
  blush: { left: { x: 0.35, y: 0.185 }, right: { x: 0.48, y: 0.185 }, size: 0.06 },
};

export const MOUTH_SHAPES: MouthShape[] = ["closed", "a", "i", "u", "e", "o"];

export function assetUrl(path: string): string {
  if (/^(https?:)?\/\//.test(path) || path.startsWith("/")) return path;
  return CHARACTER_DIR + path;
}

function merge(base: CharacterManifest, extra: Partial<CharacterManifest>): CharacterManifest {
  return {
    ...base,
    ...extra,
    view: { ...base.view, ...(extra.view || {}) },
    mouth: { ...base.mouth, ...(extra.mouth || {}) },
  };
}

/** ファイルの manifest.json を読む (無ければ初期値) */
export async function loadFileManifest(): Promise<CharacterManifest> {
  try {
    const res = await fetch(`${CHARACTER_DIR}manifest.json`, { cache: "no-cache" });
    if (!res.ok) return DEFAULT_MANIFEST;
    return merge(DEFAULT_MANIFEST, await res.json());
  } catch {
    return DEFAULT_MANIFEST;
  }
}

/** 「立ち絵の調整」でブラウザに保存した値 (manifest.json より優先) */
export function loadOverride(): Partial<CharacterManifest> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveOverride(manifest: CharacterManifest | null): void {
  if (manifest) localStorage.setItem(STORAGE_KEY, JSON.stringify(manifest));
  else localStorage.removeItem(STORAGE_KEY);
}

export async function loadManifest(): Promise<{ manifest: CharacterManifest; file: CharacterManifest; overridden: boolean }> {
  const file = await loadFileManifest();
  const override = loadOverride();
  return { manifest: override ? merge(file, override) : file, file, overridden: Boolean(override) };
}
