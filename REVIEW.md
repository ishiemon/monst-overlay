# 実装レビュー報告（モンスト ルート相談 描画ツール：TURN対応・合言葉ゲート追加）

## 1. 変更・実装した内容

既存のサーバーなし Trystero 構成をベースに、Cloudflare TURN の一時クレデンシャル発行所（Cloudflare Workers）と、ツール側の合言葉ゲート・TURN 設定受け取り処理を追加しました。秘密鍵（`TURN_TOKEN_ID` / `TURN_API_TOKEN` / `GATE_PASSPHRASE`）はリポジトリやフロントエンドコードには一切持たせず、すべて Worker の Secret 環境変数から読む構成です。

### デプロイ後に差し替える定数
- **[src/config.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/config.js) の `CREDENTIALS_ENDPOINT`**:
  - **デプロイ後に実URLへ差し替える定数**です。
  - 現在の値はプレースホルダ文字列 `CREDENTIALS_ENDPOINT_PLACEHOLDER`（`'https://YOUR-WORKER-SUBDOMAIN.workers.dev/issue'`）になっています。
  - Cloudflare Workers へ [worker/worker.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/worker/worker.js) を配置したあと、発行された URL の末尾に `/issue` を付けた実 URL へ差し替えて `npm run build` を実行してください。

### ファイル構成と変更点

#### 1) 発行所（Cloudflare Worker）
- [worker/worker.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/worker/worker.js): ダッシュボードのエディタにそのまま貼り付けられるビルド不要の単一ファイル Worker。
  - `GET /`: 疎通確認用にプレーンテキスト `ok`（HTTP 200）を返却。
  - `POST /issue`: JSON ボディ `{ "passphrase": "..." }` を受け取り、環境変数 `GATE_PASSPHRASE` と定数時間比較（SHA-256 ダイジェスト比較）で照合。不一致は `401`。
  - 一致時のみ `POST https://rtc.live.cloudflare.com/v1/turn/keys/{TURN_TOKEN_ID}/credentials/generate` へ `Authorization: Bearer {TURN_API_TOKEN}`・`{ "ttl": 14400 }` を送信し、応答に含まれる `iceServers` をそのまま `{ "iceServers": ... }` で返却。
  - CORS：許可する `Origin` は `https://ishiemon.github.io` のみ。`OPTIONS` プリフライトにも応答し、許可外 `Origin` には `Access-Control-Allow-Origin` を付けず `403` を返却。
  - `GATE_PASSPHRASE` / `TURN_TOKEN_ID` / `TURN_API_TOKEN` はすべて `env` から参照。
- [worker/README.md](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/worker/README.md): 非エンジニア向けに、TURN キー作成 → Worker 新規作成 → コード貼り付け → 3つの環境変数を **Secret** として登録 → `GET /` で `ok` 確認 → `src/config.js` の差し替えまでを順番に記載。

#### 2) ツール側の受け取り処理・合言葉ゲート
- [src/config.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/config.js): `CREDENTIALS_ENDPOINT_PLACEHOLDER`、`CREDENTIALS_ENDPOINT`（上記差し替え対象定数）、`PASSPHRASE_STORAGE_KEY`（`'monstOverlayPassphrase'`）を追加。
- [src/session.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/session.js): `sessionStorage` へ合言葉を保持・取得・削除する `getSavedPassphrase` / `savePassphrase` / `clearPassphrase` を追加（既存の `userId`・`room` 解決は維持）。
- [src/turnGate.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/turnGate.js): 発行所との通信・応答解釈・`rtcConfig` 組み立てを純粋関数として切り出し。
  - `isEndpointConfigured`: プレースホルダ未差し替えや不正 URL を検出。
  - `buildCredentialsRequest`: `POST /issue` のリクエスト（`Content-Type: application/json`, `{ passphrase }`）を組み立て。
  - `normalizeIceServers` / `buildRtcConfig`: Cloudflare API が返す単一オブジェクト形式の `iceServers` と配列形式の双方を受け取り、Trystero / `RTCPeerConnection` が要求する `{ iceServers: [...] }` 配列形式へ正規化。
  - `parseCredentialsResponse` / `requestTurnCredentials`: `401`（合言葉不一致）、`4xx` / `5xx`、通信エラー、タイムアウト、未設定、不正応答を判別し、失敗理由 (`reason`) と再試行案内 (`retryHint`) を返却。
- [index.html](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/index.html) / [src/style.css](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/style.css): ネイティブ `<dialog id="gateDialog">` による合言葉入力モーダルと表示切替ボタン・エラー表示領域を追加。初期の参加者表示は `未入室` とし、入室前の背景スクロールや誤操作を遮断。
- [src/main.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/main.js):
  - 起動時に合言葉モーダルを表示し、`sessionStorage` に保存済み合言葉があれば自動で発行所へ問い合わせて入室を試行（成功時は次回以降も入力を省略）。
  - 発行所から取得した `iceServers` を `buildRtcConfig` で整形し、`createRoomClient({ roomId, rtcConfig, handlers })` 経由で `joinRoom` へ `rtcConfig.iceServers` を渡すよう変更。
  - 合言葉不一致・発行所到達不可・未設定・不正応答時は `joinRoom` を一切呼ばず（素通し入室なし）、モーダル内に理由と再試行案内を表示して再入力・再試行できる構成（保存済み合言葉が `401` で弾かれた場合は `sessionStorage` から自動削除して入力欄へ戻す）。
  - 招待リンクの生成・コピー、描画、Undo/Clear、`getDisplayMedia` による画面取り込み・縦横比追従は現行のまま維持。
- テストファイル:
  - [test/drawingStore.test.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/test/drawingStore.test.js): 既存 11 件（変更なし）。
  - [test/turnGate.test.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/test/turnGate.test.js): 発行所リクエスト組み立て・応答解釈・`iceServers` 正規化・`sessionStorage` 合言葉保持まわり 7 件を追加。
  - [test/worker.test.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/test/worker.test.js): Worker の `GET /`、`OPTIONS /issue`、`POST /issue`（合言葉一致/不一致・CORS・環境変数欠落・上流失敗）5 件を追加。

---

## 2. 単体テスト結果

- 実行コマンド: `npm test` (`node --test test/*.test.js`)
- 実行結果: **成功（終了コード 0）**
- 件数:
  - 総テスト数: **23 件**（既存 11 件 + 新規 12 件）
  - 成功: **23 件**
  - 失敗: **0 件**
  - スキップ: **0 件**
  - 所要時間: `198.7342ms`
- 検証した主な項目:
  - 既存 11 件（`validateShape` / `addShape` / `undoByUser` / `clearByUser` / `mergeSync` / `createDrawingStore` / `getOrCreateUserId` / `resolveRoomId` / `computeStageSize`）がすべて継続成功。
  - `turnGate.test.js`（7 件）: `CREDENTIALS_ENDPOINT` 初期値確認、`getSavedPassphrase` / `savePassphrase` / `clearPassphrase`、`isEndpointConfigured`、`buildCredentialsRequest`、`normalizeIceServers` / `buildRtcConfig`（単一オブジェクト・配列両対応）、`parseCredentialsResponse`、`requestTurnCredentials`（モック `fetch` による成功・401・ネットワークエラー・タイムアウト・未設定・空入力）。
  - `worker.test.js`（5 件）: ダミー環境変数とモック `fetch` を用いた `GET /` (`ok`)、CORS 許可/拒否（`https://ishiemon.github.io` のみ許可）、`OPTIONS` プリフライト、`POST /issue` の 401（上流 API 未呼出）・200（`ttl: 14400` 送信と `{ iceServers }` 透過返却）・403・500・400・502。

---

## 3. ビルド結果

- 実行コマンド: `npm run build` (`vite build`)
- 実行結果: **成功（終了コード 0）**
- 変換モジュール数: **46 モジュール**
- ビルド時間: **710ms**
- `dist/` 出力ファイル一覧と実サイズ:
  - `dist/index.html`: **3,486 bytes** (`3.49 kB` / gzip `1.32 kB`)
  - `dist/assets/index-mBJF-418.css`: **4,753 bytes** (`4.75 kB` / gzip `1.45 kB`)
  - `dist/assets/index-BTmhWMfr.js`: **181,700 bytes** (`181.70 kB` / gzip `65.90 kB`)
- 確認事項: `dist/index.html` のアセット参照は相対パス（`./assets/...`）になっており、実キー・合言葉等の秘密情報は含まれていません。

---

## 4. 未確認項目（実機・実デプロイ環境での確認が必要）

以下はローカルの Node 単体テスト（モック通信）および静的ビルドのみでは検証できないため、**未確認**です。

1. **Worker の実デプロイと Cloudflare TURN 発行 API との実疎通**:
   - Cloudflare Workers ダッシュボードへ [worker/worker.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/worker/worker.js) を貼り付け、Secret 3種を設定した状態で `GET /` が `ok` を返すこと。
   - `POST /issue` で実際の Cloudflare TURN キーに対して `rtc.live.cloudflare.com` から有効な `iceServers`（`username` / `credential` / `urls`）が返ること。
2. **GitHub Pages（`https://ishiemon.github.io`）上での CORS と合言葉ゲート実機動作**:
   - `src/config.js` の `CREDENTIALS_ENDPOINT` を実 URL に差し替えてビルド・公開後、合言葉入力 → 入室 → リロード時に `sessionStorage` で入力省略されること。
   - 誤った合言葉や発行所停止時に部屋へ入らず、エラーメッセージと再試行案内が表示されること。
3. **別々の自宅回線同士での TURN 経由 WebRTC 実接続**:
   - 発行所から受け取った `iceServers` を Trystero の `rtcConfig` に渡した状態で、別回線同士のピアが接続でき、描画同期（`add` / `undo` / `clear` / `sync`）および `getDisplayMedia` 映像送受信が成立すること。
4. **ブラウザ実機固有の UI / 映像挙動（前回から継続の未確認項目）**:
   - Discord ポップアウト窓の取り込み直し、窓閉じ時の `ended` リカバリ、映像縦横比追従、4人同時接続時の負荷と操作感。

---

## 5. 判断に迷う点・確認事項

1. **Cloudflare API の `iceServers` 形式（単一オブジェクト vs 配列）への対処**
   - Worker 側は指示どおり発行 API 応答の `iceServers` をそのまま `{ "iceServers": ... }` で返していますが、Cloudflare の `/credentials/generate` 応答は `iceServers` が `{ urls: [...], username, credential }` の**単一オブジェクト**で返る場合があり、Trystero（`[...rtcConfig?.iceServers]`）および標準 `RTCPeerConnection` は**配列**を要求します。
   - このためツール側 [src/turnGate.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/turnGate.js) の `normalizeIceServers()` で「単一オブジェクトなら 1 要素配列へ包む、配列ならそのまま検証して使う」両対応を入れました。実機デプロイ時の応答形を確認したうえで、この両対応のままで問題ないかご確認ください。
2. **ローカル開発環境（`http://localhost` / `vite dev`）での動作確認方法**
   - 要件どおり Worker の許可 `Origin` を `https://ishiemon.github.io` のみに絞っているため、ローカルの `npm run dev`（`http://localhost:5173` 等）から本番 Worker を直接叩くと CORS で拒否されます。本番デプロイ前のローカル確認用に `localhost` を一時許可する必要があるか（セキュリティ上 `ishiemon.github.io` のみに固定して本番確認する運用でよいか）をご確認ください。
3. **TURN クレデンシャルの TTL（4時間 = `14400` 秒）を超えた後の挙動**
   - 初回入室時に取得した `iceServers` は 4 時間で失効します。1 セッションが 4 時間を超えることは稀な想定ですが、4 時間経過後に途中参加するピアや再接続が発生した場合、現状はページをリロードして `sessionStorage` の合言葉で再取得する運用になります。自動リフレッシュが必要かご確認ください。
4. **合言葉の再入力（ログアウト／切替）ボタンの要否**
   - 一度正しい合言葉で入室すると `sessionStorage` に保持され、同じタブでリロードした際は自動入室します（`401` が返った場合は自動消去して再入力画面へ戻ります）。タブを閉じずに手動で合言葉を入れ直す UI ボタンが必要かご確認ください。
5. **既存仕様の確認事項（前回から継続）**
   - `maxUsers: 4` を `joinRoom` 側で強制するか、Trystero の `identity: 'none'` 設定を維持するか、複数人が同時に「画面を取り込む」を押した場合の排他制御が必要かについても、あわせてご確認ください。

---

# 追記レビュー報告（映像のフレームレート上限 15fps 化）

## 1. 変更した内容

ショットの相談中に止まっている盤面が中心という利用実態に合わせて、画面取り込み時の解像度はネイティブのまま維持しつつ、フレームレート上限のみを `15fps` に抑える変更を行いました。

- [src/config.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/config.js):
  - 定数 `VIDEO_MAX_FPS = 15` を追加しました。
- [src/mediaConstraints.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/mediaConstraints.js)（新規作成）:
  - `buildVideoTrackConstraints(maxFps = VIDEO_MAX_FPS)`: `{ frameRate: { max: maxFps } }` のみを返す純粋関数（`width` / `height` 等の解像度制約や `min` / `exact` は含めない）。正の有限数以外は `RangeError` を送出します。
  - `buildDisplayMediaConstraints(maxFps = VIDEO_MAX_FPS)`: `getDisplayMedia` 向けに `{ video: buildVideoTrackConstraints(maxFps) }` を返す純粋関数。
  - `applyVideoTrackFrameRateLimit(videoTrack, maxFps = VIDEO_MAX_FPS)`: `videoTrack.applyConstraints(constraints)` を呼び出し、ブラウザが制約を拒否して失敗（Promise reject や同期例外、メソッド未対応）しても例外を投げず `{ applied: false, constraints, error }` を返して取り込み続行できるヘルパー関数。
- [src/main.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/main.js):
  - `startCapture()` 内の `navigator.mediaDevices.getDisplayMedia(...)` に `buildDisplayMediaConstraints(VIDEO_MAX_FPS)` を渡すよう変更しました。
  - 取り込み後に先頭の video track（`localStream.getVideoTracks()[0]`）が取得できた場合、`ended` リスナー登録後に `applyVideoTrackFrameRateLimit(vTrack, VIDEO_MAX_FPS)` を実行します。`applyConstraints` が失敗しても警告ログのみ出してフォールバックし、取り込みおよび `roomClient.addStream(localStream)` を継続します。
- [test/mediaConstraints.test.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/test/mediaConstraints.test.js)（新規作成）:
  - `VIDEO_MAX_FPS`、`buildVideoTrackConstraints`、`buildDisplayMediaConstraints`、`applyVideoTrackFrameRateLimit` に対する単体テスト 4 件を追加しました。

---

## 2. 単体テスト結果

- 実行コマンド: `npm test` (`node --test test/*.test.js`)
- 実行結果: **成功（終了コード 0）**
- 件数:
  - 総テスト数: **27 件**（既存 23 件 + 新規 4 件）
  - 成功: **27 件**
  - 失敗: **0 件**
  - スキップ: **0 件**
  - 所要時間: `195.4552ms`
- 追加テストで検証した項目:
  - `VIDEO_MAX_FPS` が `15` であること。
  - `buildVideoTrackConstraints` が `{ frameRate: { max: 15 } }` を返し、解像度キー（`width` / `height` 等）や `min` / `exact` を含まず、呼び出しごとに独立したオブジェクトを返し、不正値（`0` / 負数 / `NaN` / `Infinity` / 非数値）で `RangeError` を投げること。
  - `buildDisplayMediaConstraints` が `{ video: { frameRate: { max: 15 } } }` のみを返し、解像度制約や `audio` を勝手に付けないこと。
  - `applyVideoTrackFrameRateLimit` が成功時に `applied: true` を返し、`applyConstraints` の Promise reject・同期例外・`track` 欠落や未対応時にも例外を投げず `applied: false` でフォールバック続行できること。

---

## 3. ビルド結果

- 実行コマンド: `npm run build` (`vite build`)
- 実行結果: **成功（終了コード 0）**
- 変換モジュール数: **47 モジュール**
- ビルド時間: **628ms**
- `dist/` 出力ファイル一覧と実サイズ:
  - `dist/index.html`: **3,486 bytes** (`3.49 kB` / gzip `1.32 kB`)
  - `dist/assets/index-mBJF-418.css`: **4,753 bytes** (`4.75 kB` / gzip `1.45 kB`)
  - `dist/assets/index-NWueVu_S.js`: **182,324 bytes** (`182.32 kB` / gzip `66.17 kB`)

---

## 4. 未確認項目（実機・実ブラウザ環境での確認が必要）

- 実際のブラウザ（Chrome / Edge 等）で `getDisplayMedia({ video: { frameRate: { max: 15 } } })` および `videoTrack.applyConstraints({ frameRate: { max: 15 } })` を実行した際の実効フレームレート（`videoTrack.getSettings().frameRate` や `chrome://webrtc-internals` での送信 FPS・帯域削減効果）およびブラウザごとの挙動（`OverconstrainedError` 発生時のフォールバック動作を含む）。

---

## 5. 気づいた既存の不具合（参考メモ・今回スコープ外）

- [src/main.js](file:///C:/Users/ishiemon/Projects/Antigravity/Muse/Tools/monst-overlay/src/main.js) の `clearVideoIfMatches` 内（L213–L223）および `syncVideoAspectRatio` 内（L568–L578）に、ファイル末尾と同じ起動時ゲート処理ブロック（`gateDialog.showModal()` 等）が誤って混入しています。今回のフレームレート上限変更とは無関係のため未変更としていますが、映像メタデータ読込時や終了時に不要な初期化処理が走る恐れがあるため、別タスクでの整理・除去をおすすめします。
