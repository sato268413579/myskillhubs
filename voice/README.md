# キャラクター音声対話（TTS / ASR 学習用）

2次元キャラクターと声で会話する機能を、MySkillHubs に1サービスとして追加しました。
音声合成（TTS）と音声認識（ASR）の処理を段階ごとに画面で確認できるように作っています。

- サービス一覧のカード: 「🎙 キャラクター音声対話」
- URL: `/service/voice-character`

## 画面と機能

| タブ | できること | 学べること |
| --- | --- | --- |
| キャラクターと会話 | マイクで話す → 文字起こし → 返答生成 → 読み上げ（口パク付き） | 全体の流れ、各段の待ち時間、話している途中での割り込み |
| TTS: 読み・アクセント・波形 | テキストから読み・アクセントを解析し、編集してから波形を生成 | 「読み方を決める処理」と「声の波形を作る処理」の分かれ目 |
| ASR: 音声認識 | 録音またはファイルを文字起こしし、セグメントごとの信頼度を表示 | VAD、固有名詞のヒント、無音からの誤認識の出方 |
| ユーザー辞書 | 単語の読みとアクセントを登録・削除 | 読み間違いを運用で直す方法 |

## 構成

```
ブラウザ (React)
  │  録音: MediaRecorder / 再生・波形: Web Audio API + Canvas / キャラクター: SVG
  ▼
api (既存 Flask)  /api/voice/*   … ログイン確認・入力チェック・中継
  ├─▶ voicevox (VOICEVOX ENGINE 公式イメージ)  :50021   … TTS
  ├─▶ asr      (faster-whisper + FastAPI, 自作)  :8000    … ASR
  └─▶ Gemini API (GEMINI_API_KEY がある場合のみ)          … 返答生成
```

TTS は VOICEVOX の 2 段階 API をそのまま画面に出しています。

1. `POST /audio_query` テキスト → AudioQuery（アクセント句、モーラ、音素の長さ、音高）。**文章の読み方を決める処理**にあたります。
2. `POST /synthesis` AudioQuery → WAV。**声の波形を作る処理**にあたります。

口パクは音量ではなく AudioQuery の音素の長さから「いつ、どの母音を発音するか」の時刻表を作り、再生位置に合わせて口の形（あ・い・う・え・お・閉じ）を切り替えています（`front/src/components/voice/lipsync.ts`）。

### 追加・変更したファイル

| 場所 | 内容 |
| --- | --- |
| `voice/asr/` | ASR コンテナ（Dockerfile, requirements.txt, `app/main.py`） |
| `back/feature/voiceCharacter/routes.py` | `/api/voice/*` の API（VOICEVOX・ASR への中継、入力チェック） |
| `back/feature/voiceCharacter/text_normalizer.py` | TTS に渡す前のテキスト正規化（URL、絵文字、`www`、`〜` など） |
| `back/feature/voiceCharacter/character.py` | キャラクター設定と返答生成（Gemini、使えない場合はルールベース） |
| `back/app.py` / `back/feature/userService/routes.py` / `back/migrations/all_migrations.sql` | Blueprint 登録、サービス一覧への追加 |
| `front/src/pages/VoiceCharacter.tsx`, `front/src/components/voice/*`, `front/src/services/voiceService.ts`, `front/src/css/VoiceCharacter.css` | 画面 |
| `docker-compose.yml` | `voicevox` と `asr` サービス、モデル保存用ボリューム `asr_models` を追加 |

## 起動方法

```bash
docker compose up -d --build
```

- 初回は VOICEVOX イメージの取得と Whisper モデル（`small` で約 500MB）のダウンロードに時間がかかります。画面右上の ASR 表示が「ロード済み」になるまで待ってください。
- VOICEVOX の API ドキュメント: http://localhost:50021/docs
- ASR の API ドキュメント: http://localhost:8001/docs
- マイクはブラウザの仕様上 `localhost` か `https` でしか使えません。

### Docker のマウント

| コンテナ | マウント | 目的 |
| --- | --- | --- |
| `api` | `./back:/app`（既存） | `feature/voiceCharacter` の編集が `--reload` で即反映 |
| `front` | `./front:/app`（既存） | 画面の編集が即反映 |
| `asr` | `./voice/asr/app:/app/app` | ASR のコードを編集すると uvicorn `--reload` で再起動 |
| `asr` | `asr_models:/models`（named volume） | ダウンロードしたモデルを残し、作り直しても再ダウンロードしない |

VOICEVOX は公式イメージをそのまま使っているため、コードのマウントはありません。

本番用の `docker-compose-prd.yml` でも `front` / `api` / `asr` のソースをマウントしています。`git pull` 後の反映方法は次のとおりです。

| 変更した場所 | 反映方法 |
| --- | --- |
| `back/` | 自動（Flask の `--reload`） |
| `voice/asr/app/` | 自動（uvicorn の `--reload`） |
| `front/src/` など | `docker compose -f docker-compose-prd.yml restart front`（起動時にビルドするため、数分間は画面が表示されない） |
| `front/nginx/conf.d/` | `docker compose -f docker-compose-prd.yml restart nginx` |
| `requirements.txt` / `package.json` / Dockerfile | `docker compose -f docker-compose-prd.yml up -d --build -V` |ユーザー辞書はコンテナ内に保存されるので、`docker compose restart` では残り、`docker compose down` でコンテナを消すと消えます。

### 既存の DB で使う場合

`all_migrations.sql` は DB の初回作成時にしか実行されません。既存の DB では、管理者（id=1）で「サービス設定」画面を開き、「キャラクター音声対話」を有効にしてください。

### 環境変数（任意）

| 変数 | 既定値 | 説明 |
| --- | --- | --- |
| `GEMINI_API_KEY` | なし | 既存の AI 情報収集と同じキー。設定すると返答を Gemini で生成。未設定ならルールベース |
| `VOICE_CHAT_MODEL` | `gemini-2.5-flash` | 返答生成に使う Gemini のモデル名 |
| `WHISPER_MODEL` | `small` | `tiny` / `base` / `small` / `medium` / `large-v3`、または `kotoba-tech/kotoba-whisper-v1.0-faster` などの CTranslate2 形式のモデル |

`WHISPER_MODEL` はプロジェクト直下の `.env` に書くと `docker-compose.yml` から読まれます。

### 利用規約について

VOICEVOX の音声を公開する場合はクレジット表記（例: `VOICEVOX:ずんだもん`）が必要です。キャラクターごとに規約があるので、使う前に確認してください（[VOICEVOX ソフトウェア利用規約](https://voicevox.hiroshiba.jp/term/)、[東北ずん子・ずんだもんプロジェクトの音源利用ガイドライン](https://zunko.jp/con_ongen_kiyaku.html)）。画面には選択中の話者のクレジットを常に表示しています。キャラクターのイラストは、この機能のために自作した SVG です。

---

## 1. 選定技術スタック

| 役割 | 採用 | 選んだ理由 |
| --- | --- | --- |
| TTS エンジン | **VOICEVOX ENGINE**（公式 Docker イメージ `voicevox/voicevox_engine:cpu-latest`） | 2次元キャラクターの声が無料で使えます（クレジット表記が条件）。読み・アクセントを決める API（`/audio_query`）と波形を作る API（`/synthesis`）が分かれているので、2 つの処理を個別に観察・編集できます。ユーザー辞書 API もあり、エンジンの実体は HTTP サーバーなのでコンテナで扱いやすいです（[VOICEVOX ENGINE README](https://github.com/VOICEVOX/voicevox_engine)）。 |
| ASR エンジン | **faster-whisper**（CTranslate2 版 Whisper、CPU int8） | 本家 openai/whisper と同じ精度で最大 4 倍速く、メモリ使用量も少ないとされています（[PyPI](https://pypi.org/project/faster-whisper/)）。VAD（無音除去）を内蔵し、音声を外部に送らずローカルで完結します。モデルは環境変数で日本語特化モデルに差し替えられます。 |
| ASR API | **FastAPI + uvicorn**（自作の小さなサービス） | モデルを常駐させるため Flask とは別プロセス・別コンテナにしました。重い依存（CTranslate2 など）を既存 API から切り離せます。 |
| 返答生成 | **Gemini**（既存の `google-genai`）+ ルールベースのフォールバック | 既存の API キーを流用できます。キーが無くても動くよう、定型の返答も用意しました。 |
| API ゲートウェイ | **既存 Flask**（`/api/voice/*`） | 既存のログインをそのまま使えます。VOICEVOX と ASR のポートをブラウザに直接公開せずに済み、入力の長さや値の範囲もここでチェックできます。 |
| 画面 | **既存 React + TypeScript**、MediaRecorder、Web Audio API、Canvas、SVG | 追加ライブラリなしで、録音・波形表示・口パクを実装しました。 |
| 実行環境 | **Docker Compose**（コードの bind mount とモデル用の named volume） | 必須要件。既存の `front` / `api` / `db` に 2 サービスを足しただけです。 |

## 2. 選定しなかった技術スタック候補とその理由

### TTS

| 候補 | 採用しなかった理由 |
| --- | --- |
| Style-Bert-VITS2 / AivisSpeech | 感情表現が豊かで有力です。ただ、音声モデルごとにライセンスや利用条件が違い、最初の 1 本としては確認することが多いと判断しました。AivisSpeech Engine は VOICEVOX ENGINE をベースにしていて API 互換があるので（[AivisSpeech Engine](https://github.com/Aivis-Project/AivisSpeech-Engine)）、次に試す候補です。`VOICEVOX_URL` の向き先を変えれば比較できます（話者 ID は異なります）。 |
| GPT-SoVITS / Coqui XTTS v2 などのボイスクローン | 数秒の音声から声を真似られますが、他人の声を無断で使う問題に直結します。XTTS v2 の重みは非商用ライセンス（CPML）で、Coqui 社が 2024 年 1 月に閉鎖したため商用ライセンスを買う手段もありません（[解説記事](https://localaimaster.com/blog/xtts-coqui-commercial-license)）。日本俳優連合も 2026 年 10 月に、声の学習・再現・利用に本人の書面同意を求めるガイドラインを出しています（[CNET Japan](https://japan.cnet.com/article/35253656/)）。 |
| Open JTalk 単体 | 読みとアクセントの処理は学べますが、HMM 音声合成のため声が機械的で、キャラクターの声もありません。VOICEVOX は Open JTalk 系のテキスト解析を内部で使っているので、このアプリでも同じ処理を観察できます。 |
| クラウド TTS（Google Cloud / Azure / OpenAI / ElevenLabs など） | 従量課金と API キー管理が必要です。また、読み・アクセントの中間結果（AudioQuery 相当）をそのまま見て編集する用途には向きません。 |
| にじボイス | アニメ調キャラクターの声を生成できるサービスとして 2024 年 12 月に正式リリースされましたが（[Algomatic](https://algomatic.jp/news/release_nijivoice_20241204)）、2026 年 2 月 4 日でのサービス終了が告知されました（[note 記事](https://note.com/quirky_lily610/n/n205973506715)）。外部サービスに依存すると、サービス終了で機能ごと失うリスクがある例です。 |
| ブラウザの `speechSynthesis` | OS 付属の声なのでキャラクター性がなく、ブラウザ・OS ごとに声が変わります。 |

### ASR

| 候補 | 採用しなかった理由 |
| --- | --- |
| Web Speech API（`SpeechRecognition`） | 手軽ですが、ブラウザによっては音声をサーバーへ送って認識します（[MDN](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)）。モデルや設定を選べないので、学習には不向きです。 |
| 本家 openai-whisper | 同じモデルで faster-whisper より遅く、メモリも多く使います。 |
| kotoba-whisper | Whisper large-v3 を蒸留した日本語特化モデルで、CTranslate2 版があり faster-whisper で使えます（[Hugging Face](https://huggingface.co/kotoba-tech/kotoba-whisper-v1.0-faster)）。既定の `small` よりダウンロードサイズと CPU 負荷が大きいため既定にはせず、`WHISPER_MODEL` で切り替えられるようにしました。 |
| クラウド ASR（OpenAI / Google / AWS など） | 課金が発生し、音声を外部に送ります。認識の中身（セグメント、信頼度）を確認しながら学ぶ目的には、ローカル実行の方が向いています。 |

### キャラクター表示

| 候補 | 採用しなかった理由 |
| --- | --- |
| Live2D Cubism SDK | 2D キャラクターでは定番ですが、SDK を使ったコンテンツの公開には条件によって出版許諾契約が必要で（[Live2D SDK リリースライセンス](https://www.live2d.com/sdk/license/)）、モデルの制作も別途必要です。今回は口パクの仕組みを理解するのが目的なので、SVG で「母音ごとの口の形」を自作しました。Live2D に置き換える場合も、口の開き・形のパラメーターに同じ値を渡せば動きます。 |

## 3. どのような箇所で主に使われているか（公開済みの事例）

| 分野 | 事例 | TTS / ASR の使われ方 |
| --- | --- | --- |
| 動画の読み上げ | YouTube の解説動画・ゲーム実況での VOICEVOX（ずんだもん、四国めたんなど） | 台本をキャラクターの声で読み上げます。音源の利用ガイドラインには、動画やアプリで使うときのクレジット表記方法が定められています（[音源利用ガイドライン](https://zunko.jp/con_ongen_kiyaku.html)）。 |
| キャラクター召喚デバイス | Gatebox（キャラクター「逢妻ヒカリ」） | 音声認識と音声合成を組み合わせ、キャラクターと会話します。2023 年には ChatGPT と連携して会話するデモ動画が公開されました（[ITmedia](https://www.itmedia.co.jp/news/article/2303/03/1230303183/)）。量産モデルの開発では音声合成を 3 回やり直したと CEO が話しています（[ITmedia](https://www.itmedia.co.jp/news/article/1910/11/1191011031/)）。施設案内にも使われています（[PR TIMES](https://prtimes.jp/main/html/rd/p/000000061.000026497.html)）。 |
| キャラクターとの音声チャット | Character.AI の Character Calls | 2024 年 6 月に、AI キャラクターと双方向の音声で会話できる通話機能を公開しました（[Character.AI 公式ブログ](https://blog.character.ai/introducing-character-calls/)、[Reuters 経由の報道](https://tech.yahoo.com/ai/articles/ai-chatbot-startup-character-ai-143637567.html)）。 |
| AI VTuber | Neuro-sama | 大規模言語モデル、アニメーションするアバター、音声合成を組み合わせて配信しています（[Wikipedia](https://en.wikipedia.org/wiki/Neuro-sama)）。 |
| ゲーム・作品キャラクター | SpiralAI『SaGaラジオ！vol.15』の「AIジョー」 | 作品に登場するキャラクターの会話 AI と音声合成を開発しました（[PR TIMES, 2026年5月](https://prtimes.jp/main/html/rd/p/000000086.000120221.html)）。 |
| 声優が監修した AI キャラクター | 梶裕貴さんの「SOYOGI」（会話アプリ HAPPY RAT とのコラボ） | 声優本人が関わったオリジナルキャラクターと会話できます（[PR TIMES](https://prtimes.jp/main/html/rd/p/000000036.000120221.html)）。権利者の同意を得た上で声を使っている例です。 |

## 4. どういった箇所が大変か

VOICEVOX は、テキスト解析で読みとアクセントを決めたあと、音素の長さ・音の高さ・波形を別々の DNN モデルで順に作る構成です（[解説記事](https://www.negabaro.com/blog/youtube/voicevox-engine)）。このアプリの TTS タブは、この前半と後半を分けて操作できます。

### 4-1. 文章の読み方を決める処理（テキスト解析）

日本語は漢字の読みが文脈で変わり、さらに単語ごとに高低アクセントがあります。Open JTalk 系のテキスト解析は MeCab と辞書（NAIST-JDIC ベース）で単語に分けて読みを決めるため（[nvdajp-jtalk-dic](https://github.com/nvdajp/nvdajp-jtalk-dic)）、辞書にない語や文脈で読みが決まる語でよく間違えます。

| 難しい点 | 例 | このアプリで確認できること・対策 |
| --- | --- | --- |
| 同じ漢字で読みが複数ある語 | 「辛い」（からい／つらい）、「方」（かた／ほう）、「行った」（いった／おこなった）、「今日」（きょう／こんにち） | 例文ボタンで読みを確認します。文脈で決まる語は辞書では直しきれないので、台本側でかな書きにするのが確実です。 |
| 数字・単位・記号 | 「1日」（ついたち／いちにち）、「10分」（じっぷん／じゅっぷん）、「3,000円」、「8:30〜9:00」 | `〜` は「から」と読まれることがあります。正規化ルールでは、かなの後ろの `〜` だけ長音「ー」に変えています。 |
| ネットスラング・絵文字・URL | 「www」、「草」、😊、`https://...` | 正規化ルールで `www`→「わら」、URL→「リンク」、絵文字は削除します。「草」は植物の意味もあるので機械的には置換していません。 |
| 固有名詞・キャラクター名・作品用語 | キャラクター名、技名、「推し活」 | ユーザー辞書タブで読みとアクセント型を登録します。運用中もずっと辞書の更新作業が残ります。 |
| アクセント | 箸（ハ'シ）／橋（ハシ'）／端（ハシ）、複合語でアクセントが変わる（「東京」+「都」） | アクセント編集でモーラをクリックすると下がり目が移動し、`/mora_data` で音高が再計算されます。 |
| アクセント句の区切り・間 | どこで区切り、どこで息継ぎをするか | AquesTalk 風記法（`kana`）の `/` と `、` を見ると区切りがわかります。 |
| 無声化・疑問文 | 「です」の「す」は母音がほぼ聞こえない／「〜ですか？」の語尾上げ | 無声化したモーラは pitch が 0（灰色の棒）になります。疑問文には VOICEVOX も当初は対応しておらず、語尾を伸ばして音高を上げる調整で疑似的に対応する案が議論されていました（[Issue #222](https://github.com/VOICEVOX/voicevox_engine/issues/222)）。 |
| キャラクターらしい口調 | 語尾「〜なのだ」、「えへへ」などの感動詞 | 辞書は標準的な文章を前提にしているため、口調特有の表現はアクセントが不自然になりがちです。 |
| LLM の出力 | 箇条書き、記号、英単語、絵文字 | `character.py` のプロンプトで「記号・英字を使わない、2 文以内」と指示しています。読み上げる前提で文章を作らせるのも、読みの処理の一部です。 |

### 4-2. 声の波形を作る処理（音響モデル・ボコーダー）

AudioQuery（どの音をどの高さで何秒鳴らすか）から実際の音を作る部分です。

| 難しい点 | 内容 | このアプリで確認できること |
| --- | --- | --- |
| 韻律（長さと高さ）の自然さ | 正しい読みでも、音の長さと高さの付け方が不自然なら棒読みに聞こえます。長文ほど崩れやすくなります。 | 波形タブの赤い線（音高）と、アクセント編集の pitch・母音の長さのスライダー |
| パラメーターを動かしたときの破綻 | 音高や話速を大きく変えると、声がかすれたりこもったりします。モデルが学習していない範囲の音を作らされるためです。 | 「音高」「話速」「抑揚」スライダーを端まで動かして聞き比べ |
| キャラクターらしさと学習データ | 声の個性は収録データの量と質で決まります。権利者の同意がある、ノイズの少ない収録が大量に必要です。 | 話者・スタイルを切り替えて比較 |
| 感情・演技 | 同じ文でも嬉しそうに、悲しそうに言い分ける必要があります。VOICEVOX はスタイル（ノーマル、あまあまなど）単位で切り替えます。 | 話者の選択欄のスタイル |
| 速度と待ち時間 | 会話では「話し終わってから声が出るまで」の時間で体験が決まります。全文を合成してから再生すると遅くなります。 | 会話タブは返答を文ごとに分けて合成を先に依頼し、1 文目が届いた時点で再生します。「最初の音声まで ○ms」を表示しています。 |
| 音質・サンプリングレート | VOICEVOX の標準出力は 24kHz です。44.1kHz / 48kHz を選ぶとリサンプリングされますが、元の情報量が増えるわけではありません。 | サンプリングレートの選択欄と波形の表示 |
| 計算資源 | GPU があれば速くなりますが、サーバー費用が増えます。このアプリは CPU 版で動かしています。 | 合成時間（ms）の表示 |

### 4-3. 参考: 音声認識側の難しさ

- **無音や雑音から文章が作られる**: Whisper は無音区間から存在しない文章を出力することがあります。VAD を有効にし、セグメントの `no_speech_prob`・`avg_logprob` で疑わしいものを見分けます（ASR タブで黄色表示）。
- **キャラクター名・固有名詞**: `initial_prompt` に名前を入れると、その表記で認識されやすくなります。
- **キャラクターの声をマイクが拾う**: ブラウザのエコーキャンセルを有効にしています。話している途中にマイクボタンを押すと、再生を止めて聞き取りに切り替えます。
- **待ち時間**: 会話タブで「ASR」「返答生成」「最初の音声まで」「合計」の時間を表示しています。どこが遅いかを数字で確認できます。

---

## API 一覧（`/api/voice`、すべてログイン必須）

| メソッド | パス | 内容 |
| --- | --- | --- |
| GET | `/health` | VOICEVOX・ASR・返答生成の状態 |
| GET | `/speakers` | 読み上げ用の話者・スタイル一覧 |
| POST | `/tts/query` | テキスト → AudioQuery（正規化結果も返す） |
| POST | `/tts/mora-data` | アクセント位置を変えたアクセント句の音高・長さを再計算 |
| POST | `/tts/synthesize` | AudioQuery → WAV |
| POST | `/tts/speak` | テキスト → AudioQuery + WAV（Base64）。会話用 |
| POST | `/asr/transcribe` | 音声ファイル（multipart）→ 文字起こし |
| POST | `/chat/reply` | キャラクターの返答生成 |
| GET / POST / DELETE | `/dict`、`/dict/<uuid>` | ユーザー辞書 |

## 次に試すとよいこと

- `WHISPER_MODEL=kotoba-tech/kotoba-whisper-v1.0-faster` にして、`small` と認識精度・速度を比べる
- AivisSpeech Engine をコンテナで追加し、同じ文を VOICEVOX と聞き比べる
- 録音をストリーミングで送り、話し終わりを VAD で自動検出する（現在はボタンで開始・終了）
- SVG キャラクターを Live2D / VRM モデルに置き換え、同じ口の形の値を渡す

*外部ソースの内容は、ライセンス上の制約に配慮して要約・言い換えています。*
