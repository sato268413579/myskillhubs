import React from "react";
import { CharacterInfo } from "../../services/voiceService";

interface Props {
  character: CharacterInfo;
  onClose: () => void;
}

/** キャラクター設定画の「基本情報」を元にしたプロフィール */
const ProfileCard: React.FC<Props> = ({ character, onClose }) => (
  <aside className="vc-profile" aria-label="プロフィール">
    <button type="button" className="vc-icon-btn vc-profile__close" onClick={onClose} aria-label="閉じる">×</button>
    <div className="vc-profile__name">{character.name}</div>
    <div className="vc-profile__en">{character.name_en}</div>
    <div className="vc-profile__ribbon">⁂</div>
    <p className="vc-profile__quote">「{character.catchphrase}」</p>
    <h4>◆ 基本情報</h4>
    <dl>
      {Object.entries(character.profile).map(([k, v]) => (
        <React.Fragment key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </React.Fragment>
      ))}
    </dl>
    <p className="vc-profile__story">{character.story}</p>
  </aside>
);

export default ProfileCard;
