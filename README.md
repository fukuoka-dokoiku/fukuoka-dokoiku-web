# 福岡どこいく？ スポットまとめサイト

TikTok / Instagram「福岡どこいく？」（@fukuoka_dokoiku）で紹介したスポットの料金・営業時間・定休日・地図をまとめるウェブサイトです。

- **データ**：`data/posts/*.json`（1投稿＝1ファイル）。SNS投稿担当のMuseがPull Requestで追加します。
- **サイト**：上のデータから静的ページを生成し、GitHub Pagesで公開します。外部ライブラリは使っていません（Node.js のみ）。
- **公開タイミング**：`publish_at`（SNSの予約時刻）を過ぎた特集だけがサイトに出ます。

| ドキュメント | 内容 |
|---|---|
| [docs/MUSE_GUIDE.md](docs/MUSE_GUIDE.md) | データ作成ルール（Muse向け：JSONの書き方・PRの作り方・お手本） |
| [data/schema/post.schema.json](data/schema/post.schema.json) | データ形式の定義（チェックはこの定義に従う） |

## 構成

```
data/posts/          特集データ（Museが追加）
data/schema/         データ形式の定義
docs/                Muse向けガイド・お手本
scripts/validate.mjs データチェック
scripts/build.mjs    サイト生成（dist/ に出力）
scripts/serve.mjs    手元確認用サーバー
site/assets/         CSS
site.config.json     サイト名・SNSのURLなど
tests/               チェック処理のテスト
.github/workflows/   check.yml（PRごとのチェック）、deploy.yml（自動公開）
```

## 生成されるページ

| URL | 内容 |
|---|---|
| `/` | 特集一覧（プロフィールのリンク先） |
| `/p/<idの日付より後ろ>/` | 特集ページ（7スポットの情報、Googleマップ・公式サイトへのリンク、SNS投稿へのボタン、情報確認日） |
| `/about/` | このサイトについて（運営・掲載情報の注意書き） |

## 運用フロー

| タイミング | 担当 | やること |
|---|---|---|
| 毎日・制作時 | Muse | 投稿制作と同時に特集JSONのPRを作る（`status: approved`） |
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
DATA_DIR=docs/examples npm run preview
```
