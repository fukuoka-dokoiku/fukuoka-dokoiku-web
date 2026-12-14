# アクセス解析（GoatCounter）の始め方

WKD FUKUOKA の閲覧数・人気ページ・流入元を、**無料・Cookieなし・個人情報なし**で見るための手順です。
サイト側の準備は済んでいるので、運用者がGoatCounterに登録して **コードを1か所に書くだけ** で計測が始まります。

## なぜ GoatCounter か

| 項目 | 内容（公式サイトの記載より） |
|---|---|
| 料金 | goatcounter.com は「reasonable public usage（常識的な範囲の公開利用）」なら無料。個人サイトや中小規模の事業での利用は問題ないと利用規約に明記（1日数百万PVのような大量利用は対象外） |
| Cookie | 使わない。利用者を固有のIDで追跡しないため、GDPRの同意通知も不要とされている |
| 集める情報 | 閲覧されたページ、参照元（どこから来たか）、キャンペーン（`utm_source` など）、ブラウザ・画面サイズ・おおまかな地域。個人を特定する情報は集めない |
| 重さ | 約3.5KBのスクリプト1つ |

参考：[GoatCounter](https://www.goatcounter.com/) ／ [利用規約](https://www.goatcounter.com/help/terms) ／ [GDPRについて](https://www.goatcounter.com/help/gdpr)

> 代わりの候補：Cloudflare Web Analytics（無料・Cookieなし）。ただし Cloudflare アカウントの登録が必要なのは同じで、設定項目が多いため、まずは GoatCounter をおすすめします。

## 1. 登録する（運用者・5分）

1. <https://www.goatcounter.com/signup> を開く
2. 次のように入力して登録する
   - **Code**：英小文字・数字・ハイフンで好きな名前（例：`wkd-fukuoka`）。ダッシュボードのURL `https://wkd-fukuoka.goatcounter.com` になる
   - **Site domain**：`fukuoka-dokoiku.github.io`
   - **Email** と **Password**
3. 届いたメールのリンクでメールアドレスを確認する

> 料金プランの選択画面が出た場合は、無料（Free）のものを選んでください。クレジットカードの登録は不要です。

## 2. サイトにコードを書く

`site.config.json` の `goatcounter_code` に、登録した **Code だけ**を書いて、Pull Request でマージします（URLは書かない）。

```json
"goatcounter_code": "wkd-fukuoka",
```

マージ後の自動公開から、全ページで計測が始まります。あわせて「このサイトについて」ページに、アクセス解析を使っている旨（Cookie不使用・個人を特定する情報は収集しない）が自動で表示されます。

> Claude Code に「GoatCounterのコードは ◯◯◯」と伝えてもらえれば、こちらで設定して公開まで行います。

## 3. 見方

ダッシュボード（`https://<コード>.goatcounter.com`）で次のことがわかります。

| 知りたいこと | 見る場所 |
|---|---|
| 閲覧数（日・週ごと） | トップのグラフ（Pageviews / Visitors） |
| 人気ページ | ページ一覧（Paths）。`/p/…` が特集、`/s/…` がスポット、`/p/…/video/` が動画ページ |
| 流入元 | Referrers（参照元）。TikTok・Instagram・Google など |
| SNSのプロフィールリンクから来た数 | Campaigns。プロフィールのリンクを `…/?utm_source=tiktok`、`…/?utm_source=instagram` にしておくと、ここに分かれて表示される |

### 自分の閲覧を数えないようにする

自分のスマホ・PCで一度だけ、サイトのURLの最後に `#toggle-goatcounter` を付けて開くと、その端末からの閲覧が数えられなくなります（もう一度開くと元に戻ります）。

### 注意

- 広告ブロッカーを使っている人の閲覧は数えられないことがあるため、実際より少なめに出ます。
- 計測は登録とコード設定のあとからです。過去の閲覧数はさかのぼれません。
