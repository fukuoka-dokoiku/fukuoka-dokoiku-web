# WKD FUKUOKA（福岡のデート・おでかけスポットまとめ）

TikTok / Instagram「福岡どこいく？」（@fukuoka_dokoiku）の公式まとめサイト「WKD FUKUOKA」です。動画で紹介したスポットの料金・営業時間・定休日・地図をまとめています。

- **データ**：`data/posts/*.json`（1投稿＝1ファイル）と `photos/<id>/01.jpg〜07.jpg`（スポット写真）。SNS投稿担当のMuseが1つのPull Requestで追加します。
- **写真**：投稿で使ったイメージ写真を各スポットに表示します。写真の上には文字を重ねず、ページ末尾に「※写真はイメージです」を記載します。
- **サイト**：上のデータから静的ページを生成し、GitHub Pagesで公開します。外部ライブラリは使っていません（Node.js のみ）。
- **公開タイミング**：`publish_at`（SNSの予約時刻）を過ぎた特集だけがサイトに出ます。

| ドキュメント | 内容 |
|---|---|
| [docs/MUSE_GUIDE.md](docs/MUSE_GUIDE.md) | データ作成ルール（Muse向け：JSONの書き方・PRの作り方・お手本） |
| [docs/ANALYTICS.md](docs/ANALYTICS.md) | アクセス解析（GoatCounter・無料・Cookieなし）の登録手順と見方。`site.config.json` の `goatcounter_code` にコードを書くと全ページで計測開始 |
| [data/schema/post.schema.json](data/schema/post.schema.json) | データ形式の定義（チェックはこの定義に従う） |

## 構成

```
data/posts/          特集データ（Museが追加）
photos/<id>/         動画の表紙 cover.jpg と スポット写真 01.jpg〜07.jpg（Museが追加）
data/schema/         データ形式の定義
docs/                Muse向けガイド・お手本（docs/examples/photos は見本写真）
scripts/validate.mjs データチェック
scripts/build.mjs    サイト生成（dist/ に出力）
scripts/serve.mjs    手元確認用サーバー
site/assets/         CSS・JavaScript
assets/              運用者がアップロードする画像（トップの写真 hero-fukuoka.jpg）。そのまま /assets/ に公開
site.config.json     サイト名・SNSのURLなど
tests/               チェック処理のテスト
.github/workflows/   check.yml（PRごとのチェック）、deploy.yml（自動公開）
```

## 生成されるページ

| URL | 内容 |
|---|---|
| `/` | トップ（検索・条件ボタン・もうすぐ終了・動画で見る・新着／人気の特集）。プロフィールのリンク先 |
| `/features/` | 特集一覧（テーマ・エリア・無料ありで絞り込み、タイル／リスト切替、検索 `?q=`・条件 `?tag=`） |
| `/p/<idの日付より後ろ>/` | 特集ページ（目次・比較表・ラベル・二択質問・関連特集、7スポットの写真と情報、Googleマップ・公式サイトへのリンク、SNS投稿へのボタン、情報確認日） |
| `/p/<idの日付より後ろ>/video/` | 動画ページ（TikTokの公式埋め込みプレーヤーで自動再生）。すべての特集に作られ、`tiktok_url`（`…/video/数字`）が未登録のあいだは表紙つきの「準備中」表示（検索エンジンには載せない） |
| `/spots/` | スポット一覧（キーワード・エリア・条件で絞り込み。`?q=`・`?area=`・`?tag=`） |
| `/s/<spot_id>/` | スポット個別ページ（タイトルは「スポット名 福岡」）。写真・情報・地図・公式サイト、登場する特集と動画、同じ区のほかのスポット。複数の特集に出るスポットは checked_at が最新の記録を表示し、公式URL・住所・アクセス・地図検索語だけ古い記録で補う（`aggregateSpots()`） |
| `/about/` | このサイトについて（運営・掲載情報の注意書き） |

## 運用フロー

| タイミング | 担当 | やること |
|---|---|---|
| 毎日・制作時 | Muse | 投稿制作と同時に、特集JSONと写真7枚を1つのPRで出す（`status: approved`） |
| 毎日・承認時 | 本人 | 投稿内容を承認し、PRのチェックが✓ならマージ |
| 毎日・予約時 | Muse | Metricoolで予約投稿 |
| 自動 | GitHub Actions | マージ時と毎日 10:05 / 10:40 / 19:05 / 19:40（日本時間）にサイトを再生成・公開 |
| 公開後 | Muse | 投稿URLを追記するPR（`status: published`）→ 本人がマージ |
| 週1回 | Claude Code | チェックの「注意」（URL未記入など）の確認、サイト改善 |
| 月1回 | Claude Code → Muse | 情報確認日が古いスポットの再確認を依頼 |

## 初期設定（最初に1回）

1. GitHubで **公開（Public）リポジトリ** `fukuoka-dokoiku-web` を作り、このファイル一式をpushする。
2. リポジトリの **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にする。
3. **Actions** タブで「サイト公開」ワークフローを開き、**Run workflow** で1回手動実行する。
   公開URLは `https://<ユーザー名>.github.io/fukuoka-dokoiku-web/` になります。
4. （推奨）**Settings → Rules → Rulesets** で main ブランチに次のルールを設定する。
   - Require a pull request before merging
   - Require status checks to pass → 「check」を追加（データチェックが✗ならマージできなくなる）
5. TikTok / Instagram のプロフィールのリンクに公開URLを設定する。流入元を区別するには、末尾を変えます。
   - TikTok：`https://<ユーザー名>.github.io/fukuoka-dokoiku-web/?utm_source=tiktok`
   - Instagram：`https://<ユーザー名>.github.io/fukuoka-dokoiku-web/?utm_source=instagram`

> 写真の容量：写真は1枚300KB以下（上限500KB）とし、PRのチェックで超過を検出します。1日7枚・1枚300KBで、1年あたり約770MB増えます。GitHub Pagesのサイト容量の上限は1GBなので、1年をめどに、古い特集の写真の縮小か、外部の画像置き場への移行を検討します（`du -sh photos` で確認できます）。

> 注意：GitHubは、公開リポジトリに60日間コミットがないと、定期実行（毎日の自動公開）を止めます。毎日特集を追加していれば問題ありません。

## 手元での確認

Node.js 20 以上が必要です。

```bash
npm run validate   # データチェック
npm test           # チェック処理のテスト
npm run preview    # 下書き・予約前も含めて生成し http://localhost:8080 で表示
```

お手本データで試すには、次のようにします。

```bash
DATA_DIR=docs/examples PHOTO_DIR=docs/examples/photos npm run preview
```

## デザインとロゴ

- 色・フォントは決定版モック（デザインキャンバス「WKD FUKUOKA 画面改善案」の「決定版モック」ページ）どおり。主役の青 `#167DA7`、フッターの深い青 `#235D9B`。本文 Noto Sans JP、小見出し しっぽり明朝、英字・数字 Nunito（Google Fonts）。
- WKD 丸ロゴは `scripts/icons.mjs` の `logo()`（SVG）。ファビコンは `dist/assets/logo.svg` に自動出力。
- TikTok・Instagram のロゴは [simple-icons](https://simpleicons.org/)（CC0）の単色ロゴを使用。各社のブランドガイドラインに従い、形・比率は変えず単色で表示する。
- トップの写真は `assets/hero-fukuoka.jpg`。差し替えるときは同じファイル名で上書きする（横1600px×縦1067px程度の横長・500KB前後が目安）。写真は横いっぱいに切り取らず全体を表示し（ヒーローの高さ＝写真の高さ）、見出し（英字ラベル・タイトル・補足）は左上、検索と条件ボタンは下側に重ねる（上下だけ暗いグラデーション）。PCは最大幅880px。
- セクションは役割ごとに色の帯で分ける（`site/assets/style.css` の `.band-*`）。見出しは全ページ共通で「アイコン付き英字ラベル＋明朝の見出し＋ひと言」（`scripts/build.mjs` の `bandHead()`／`pageHead()`）。

  | 色 | 役割 | 使っている場所 |
  |---|---|---|
  | 淡い青 `band-blue` | 案内 | 特集ページの目次、各ページの見出しラベル |
  | 砂色×朱茶 `band-sand` | 期間・比較 | トップ「もうすぐ終了」、特集ページの比較表、「◯/◯まで」ラベル |
  | クリーム `band-cream` | スポットの詳細 | 特集ページのスポット詳細 |
  | 夜の紺 `band-navy` | 動画・TikTok | トップ「動画で見る」、特集ページの二択質問、動画ページの「ほかの動画」 |
  | 淡いミント×緑がかった青 `band-mint` | ほかの特集への導線 | トップ「新着の特集」、特集ページ「あわせて見たい特集」 |
- トップの「よく見られている特集」は `site.config.json` の `popular` に特集の id を順に並べると表示される（空のあいだは「新着の特集」を表示）。

## 絞り込み（エリア・ジャンル）

- 特集一覧・スポット一覧の「エリア・ジャンルで絞り込む」で、**エリア：福岡県 → 市町村 → 区**（件数つき）と、**ジャンル：大分類 → 小分類**（チェックボックス、複数可）で絞り込める。件数はほかの条件に合わせて数え直す。条件はURL（`?place=福岡市/東区&cat=自然・風景/公園`）に残る。
- 分類の対応表は `scripts/taxonomy.mjs`。スポットの `area`（自由記述）・`genre`（自由記述）から自動で判定する。スポットに `city`・`ward`・`category` を書けば、そちらを優先する。
- 判定できない `area`・`genre` はデータチェックで「注意」が出る（その場合は「その他」に入る）。新しい地名・ジャンルが増えたら `taxonomy.mjs` に追記するか、データに `city`・`ward`・`category` を書く。
