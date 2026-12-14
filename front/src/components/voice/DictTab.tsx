import React, { useCallback, useEffect, useState } from "react";
import { DictWord, VoiceSpec, addDictWord, createQuery, deleteDictWord, listDictWords } from "../../services/voiceService";

interface Props {
  voice: VoiceSpec;
}

const WORD_TYPES = [
  { value: "PROPER_NOUN", label: "固有名詞" },
  { value: "COMMON_NOUN", label: "普通名詞" },
  { value: "VERB", label: "動詞" },
  { value: "ADJECTIVE", label: "形容詞" },
  { value: "SUFFIX", label: "接尾辞" },
];

/**
 * ユーザー辞書。キャラクター名・作品固有の用語・スラングの読みを登録する。
 * 実案件でも「辞書のメンテナンス」は運用作業として残り続ける。
 */
const DictTab: React.FC<Props> = ({ voice }) => {
  const [words, setWords] = useState<DictWord[]>([]);
  const [surface, setSurface] = useState("推し活");
  const [pronunciation, setPronunciation] = useState("オシカツ");
  const [accentType, setAccentType] = useState(0);
  const [wordType, setWordType] = useState("COMMON_NOUN");
  const [priority, setPriority] = useState(5);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setWords(await listDictWords(voice.engine));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [voice.engine]);

  useEffect(() => {
    reload();
  }, [reload]);

  const guard = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const checkReading = () => guard(async () => {
    const res = await createQuery(surface, voice, false);
    setPreview(res.query.kana ?? "");
  });

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    guard(async () => {
      await addDictWord(voice.engine, { surface, pronunciation, accent_type: accentType, word_type: wordType, priority });
      await reload();
      const res = await createQuery(surface, voice, false);
      setPreview(res.query.kana ?? "");
    });
  };

  const remove = (uuid: string) => guard(async () => {
    await deleteDictWord(voice.engine, uuid);
    await reload();
  });

  return (
    <div className="vc-lab">
      <section className="vc-card">
        <h3>ユーザー辞書 (読み間違いの修正)</h3>
        <p className="vc-hint">
          登録前に「現在の読みを確認」を押し、登録後にもう一度確認すると変化がわかります。
          アクセント型は「何モーラ目の後で下がるか」(0 は平板型) です。
          辞書は VOICEVOX コンテナ内に保存されるため、コンテナを作り直すと消えます。
        </p>
        <form className="vc-dict-form" onSubmit={add}>
          <label className="vc-param">表記<input className="vc-input" value={surface} onChange={(e) => setSurface(e.target.value)} maxLength={50} /></label>
          <label className="vc-param">読み (全角カタカナ)<input className="vc-input" value={pronunciation} onChange={(e) => setPronunciation(e.target.value)} maxLength={50} /></label>
          <label className="vc-param">アクセント型<input className="vc-input" type="number" min={0} max={20} value={accentType} onChange={(e) => setAccentType(Number(e.target.value))} /></label>
          <label className="vc-param">品詞
            <select value={wordType} onChange={(e) => setWordType(e.target.value)}>
              {WORD_TYPES.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
            </select>
          </label>
          <label className="vc-param">優先度 (0〜10)<input className="vc-input" type="number" min={0} max={10} value={priority} onChange={(e) => setPriority(Number(e.target.value))} /></label>
          <div className="vc-row">
            <button type="button" className="vc-btn" onClick={checkReading} disabled={busy || !surface.trim()}>現在の読みを確認</button>
            <button type="submit" className="vc-btn vc-btn--primary" disabled={busy || !surface.trim() || !pronunciation.trim()}>登録</button>
          </div>
        </form>
        {preview !== null && <p>「{surface}」の読み: <code>{preview}</code></p>}
        {error && <p className="vc-error">{error}</p>}
      </section>

      <section className="vc-card">
        <h3>登録済みの単語 ({words.length})</h3>
        <table className="vc-table">
          <thead><tr><th>表記</th><th>読み</th><th>アクセント型</th><th>優先度</th><th /></tr></thead>
          <tbody>
            {words.map((w) => (
              <tr key={w.uuid}>
                <td>{w.surface}</td>
                <td>{w.pronunciation}</td>
                <td>{w.accent_type}</td>
                <td>{w.priority}</td>
                <td><button type="button" className="vc-btn vc-btn--ghost" onClick={() => remove(w.uuid)} disabled={busy}>削除</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

export default DictTab;
