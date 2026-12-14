import React from "react";
import { StageState } from "./CharacterStage";

interface Props {
  name: string;
  line: { speaker: "user" | "assistant"; text: string } | null;
  state: StageState;
  /** 再生位置 (0〜1)。話している間は、この割合だけ文字を表示する */
  progress: number;
}

/** ノベルゲーム風の台詞ウィンドウ。文字送りは音声の再生位置に合わせる */
const DialogueBox: React.FC<Props> = ({ name, line, state, progress }) => {
  const isUser = line?.speaker === "user";
  let text = line?.text ?? "";
  if (!isUser && state === "speaking") {
    text = text.slice(0, Math.ceil(text.length * Math.min(1, progress * 1.05)));
  }

  return (
    <div className={`vc-dialogue ${isUser ? "vc-dialogue--user" : ""}`}>
      <div className="vc-dialogue__name">{isUser ? "あなた" : name}</div>
      <div className="vc-dialogue__text">
        {state === "listening" && !line ? "……（聞いています）" : text}
        {state === "thinking" && <span className="vc-dialogue__dots"><i /><i /><i /></span>}
      </div>
      {state === "listening" && <div className="vc-dialogue__hint">話し終わったら、もう一度マイクを押してください</div>}
    </div>
  );
};

export default DialogueBox;
