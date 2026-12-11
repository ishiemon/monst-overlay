# Cloudflare Workers での TURN 発行所の置き方（手順書）

このフォルダの [worker.js](./worker.js) は、モンスト描画ツールに一時的な TURN 中継クレデンシャル（4時間有効）を発行する小さな中継プログラムです。  
ビルドは不要で、Cloudflare の管理画面にそのまま貼り付けて動かせます。

> **大切な注意**
> 発行した `TURN_TOKEN_ID` / `TURN_API_TOKEN` / 合言葉は、ソースコードやチャットに貼り付けないでください。必ず Cloudflare 管理画面の **Secret（暗号化される環境変数）** にだけ登録してください。

---

## 手順 1：Cloudflare の TURN キーを用意する

1. [Cloudflare ダッシュボード](https://dash.cloudflare.com/) にログインします（アカウントが無ければ無料プランで作成します）。
2. 左メニューの **「Realtime」**（または **「Calls」**）を開き、**「TURN」** を選びます。
3. **「Create TURN key」**（TURN キーを作成）を押して、分かりやすい名前（例：`monst-overlay-turn`）を付けて作成します。
4. 画面に表示される次の 2 つをメモ帳などに控えておきます（このあと手順 4 で使います）。
   - **Token ID**（これが `TURN_TOKEN_ID` です）
   - **API Token**（これが `TURN_API_TOKEN` です。閉じると再表示できない場合があるのでその場で控えてください）

---

## 手順 2：Worker を新規作成する

1. Cloudflare ダッシュボードの左メニューから **「Workers & Pages」** を開きます。
2. **「Create」**（作成）ボタンを押し、**「Start with Hello World!」** を選びます。
3. Worker の名前を入力します（例：`monst-turn-issuer`）。この名前がそのまま URL の一部になります。
4. 右下の **「Deploy」** を押して、いったん初期状態の Worker を公開します。

---

## 手順 3：`worker.js` のコードを貼り付ける

1. 作成完了画面の **「Edit code」**（コードを編集）を押します。
   - 画面右上に URL（例：`https://monst-turn-issuer.あなたのサブドメイン.workers.dev`）が表示されているので、この URL も控えておきます。
2. エディタにもともと書かれているサンプルコードを **すべて消去** します。
3. このリポジトリの [worker/worker.js](./worker.js) の中身を **最初から最後まで全部コピー** し、エディタに貼り付けます。
4. 画面右上の **「Deploy」** を押して保存・公開します。

---

## 手順 4：3つの環境変数を Secret として登録する

左上の戻るボタン（`<-`）で Worker の管理画面に戻り、次の操作を行います。

1. 上部タブの **「Settings」**（設定）を開き、左または下の **「Variables and Secrets」** を開きます。
2. **「+ Add」** を押して、**Type を必ず「Secret」** に選んだうえで、次の 3 つを 1 つずつ登録します。

| 変数名（Variable name） | Type | 入れる値（Value） |
| :--- | :--- | :--- |
| `TURN_TOKEN_ID` | **Secret** | 手順 1 で控えた Token ID |
| `TURN_API_TOKEN` | **Secret** | 手順 1 で控えた API Token |
| `GATE_PASSPHRASE` | **Secret** | 仲間内で決めた合言葉（英数字や日本語など自由） |

3. 3 つすべて追加したら **「Deploy」**（または Save and deploy）を押して反映します。

> **注意**：Type が「Text」のままだと画面上に丸見えになるため、必ず **Secret** を選んでください。

---

## 手順 5：Worker 単体の動作確認

1. 手順 3 で控えた Worker の URL（例：`https://monst-turn-issuer.あなたのサブドメイン.workers.dev/`）をブラウザで開きます。
2. 白い画面に **`ok`** と 2 文字だけ表示されれば、発行所の配置は成功です。

---

## 手順 6：描画ツール側の URL を差し替える

1. リポジトリの [src/config.js](../src/config.js) を開きます。
2. `CREDENTIALS_ENDPOINT` の値を、自分の Worker の URL の末尾に `/issue` を付けたものに書き換えます。
   ```js
   // 例:
   export const CREDENTIALS_ENDPOINT = 'https://monst-turn-issuer.あなたのサブドメイン.workers.dev/issue';
   ```
3. プロジェクトのフォルダで `npm run build` を実行し、生成された `dist/` を GitHub Pages（`https://ishiemon.github.io`）へ公開します。

---

## 運用メモ

- **許可されるアクセス元（CORS）**：セキュリティのため、`https://ishiemon.github.io` から開いたページだけを許可しています。別のドメインやローカル開発 URL（`http://localhost:...`）からそのまま叩くとブラウザの CORS 制限でエラーになります。
- **合言葉を変えたいとき**：コードやツール側を触る必要はありません。Cloudflare ダッシュボードの **「Variables and Secrets」** で `GATE_PASSPHRASE` を新しい合言葉に更新して再デプロイすれば、すぐ切り替わります。
- **有効期限**：発行される TURN クレデンシャルは 4 時間（14400 秒）で自動失効します。
