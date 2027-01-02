// お手本データでサイトを生成し、主要な部品が出力されることを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { ROOT } from '../scripts/lib.mjs';

const dist = path.join(ROOT, 'dist');
const read = (p) => fs.readFileSync(path.join(dist, p), 'utf8');

test('お手本データでサイトを生成できる', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], {
    env: {
      ...process.env,
      DATA_DIR: path.join(ROOT, 'docs/examples'),
      PHOTO_DIR: path.join(ROOT, 'docs/examples/photos'),
      BUILD_NOW: '2026-12-21T12:00:00+09:00',
      BASE_PATH: '/fukuoka-dokoiku-web',
      SITE_URL: 'https://example.github.io/fukuoka-dokoiku-web',
    },
    stdio: 'pipe',
  });
  for (const f of ['index.html', 'features/index.html', 'p/sample-date/index.html', 'about/index.html', '404.html', 'assets/app.js', 'assets/logo.svg', 'sitemap.xml']) {
    assert.ok(fs.existsSync(path.join(dist, f)), f);
  }
  const top = read('index.html');
  assert.match(top, /今週末、福岡どこいく？/);
  assert.match(top, /もうすぐ終了/);           // end_date 2027-01-11 のスポットがある
  assert.match(top, /あと<span class="num">21<\/span>日/);
  assert.match(top, /class="logo-mark"/);
  assert.match(top, /aria-label="TikTok（/);
  assert.match(top, /action="\/fukuoka-dokoiku-web\/features\/"/);

  const list = read('features/index.html');
  assert.match(list, /data-tags="[^"]*雨の日OK/);
  // エリア（県→市町村→区）とジャンル（大分類→小分類）の絞り込みパネル
  assert.match(list, /data-place="" aria-pressed="true">福岡県すべて/);
  assert.match(list, /data-place="福岡市\/中央区"/);                         // 「中央区・〇〇」→ 福岡市 中央区
  assert.match(list, /data-places="[^"]*福岡市\|[^"]*福岡市\/中央区/);
  assert.match(list, /data-cat-big="観光施設"/);
  assert.match(list, /data-cat="観光施設\/美術館・博物館"/);                   // genre「ミュージアム」→ 美術館・博物館
  assert.match(list, /data-cats="[^"]*自然・風景\/公園/);

  const post = read('p/sample-date/index.html');
  assert.match(post, /スポットを比べる/);
  assert.match(post, /class="compare-list"/);        // 比べる：表ではなく1行ずつのリスト（スポット名が1文字ずつ折り返さない）
  assert.match(post, /class="spot-nav"/);            // スクロールしても上に残る番号ナビ
  assert.match(post, /"@type":"ItemList"/);
  assert.match(post, /屋内派/);
  assert.match(post, /地下鉄〇〇駅から徒歩5分/);
  assert.match(post, /label label-end/);

  // トップ：航空写真のヒーローと、セクションごとの帯
  // ヒーロー：写真は <img> で全体を見せ、文字は写真の外（hero-body）に置く
  assert.match(top, /<div class="hero-photo">\s*<img src="\/fukuoka-dokoiku-web\/assets\/hero-fukuoka\.jpg"/);
  assert.match(top, /<div class="hero-text">\s*<p class="eyebrow eyebrow-light">Weekend in Fukuoka<\/p>\s*<h1 class="hero-title">今週末、福岡どこいく？/);
  assert.match(top, /<div class="hero-body">\s*<form class="search"/);
  assert.ok(fs.existsSync(path.join(dist, 'assets/hero-fukuoka.jpg')));
  assert.doesNotMatch(top, /写真はイメージ/); // トップには写真の注意書きを出さない
  assert.match(top, /class="band band-sand band-ending"/);
  assert.match(top, /class="band band-navy band-videos"/);
  assert.match(top, /class="band band-mint band-new band-full"/);
  // 動画：表紙画像と、サイト内の動画ページ（TikTok 埋め込みプレーヤー）
  assert.match(top, /href="\/fukuoka-dokoiku-web\/p\/sample-date\/video\/" class="video-card"/);
  assert.match(top, /photos\/2026-12-20-sample-date\/cover\.jpg/);
  assert.match(post, /href="\/fukuoka-dokoiku-web\/p\/sample-date\/video\/" class="btn-primary"/);
  const video = read('p/sample-date/video/index.html');
  assert.match(video, /<iframe src="https:\/\/www\.tiktok\.com\/player\/v1\/7000000000000000000\?autoplay=1&rel=0/);
  assert.match(video, /地図・営業時間を見る/);
  assert.ok(fs.existsSync(path.join(dist, 'photos/2026-12-20-sample-date/cover.jpg')));
  assert.match(read('sitemap.xml'), /sample-date\/video\//);

  // 特集ページ：セクションごとの帯（目次＝青、比較＝砂色、詳細＝クリーム、質問＝紺、関連＝ミント）
  for (const [cls, title] of [['band-blue band-toc', '目次'], ['band-sand band-full', 'スポットを比べる'], ['band-cream band-full', 'スポット詳細'], ['band-navy band-full question', '屋内派']]) {
    assert.match(post, new RegExp(`class="band ${cls}"`), cls);
    assert.ok(post.includes(title), title);
  }
  assert.match(list, /class="page-head-main"><span class="band-icon">/);   // 見出し：丸いアイコン＋丸ゴシック
  assert.match(top, /class="band-lead">/);
  // トップ：エリア（写真カード）・ジャンル（丸い写真）・シーン（タブ）の入口
  assert.match(top, /aria-labelledby="h-area"/);
  assert.match(top, /class="area-tile"/);
  assert.match(top, /href="\/fukuoka-dokoiku-web\/area\/fukuoka\/" class="area-tile"/);
  assert.match(top, /aria-labelledby="h-genre"/);
  assert.match(top, /class="genre-item"/);
  // エリア別ページ（/area/<市>/）：区から探す・特集・スポット・パンくずの構造化データ
  const area = read('area/fukuoka/index.html');
  assert.match(area, /<h1 class="area-hero-title">福岡市<\/h1>/);
  assert.match(area, /class="area-stats"/);
  assert.match(area, /aria-labelledby="h-wards"/);
  assert.match(area, /"@type":"BreadcrumbList"/);
  assert.match(read('area/index.html'), /href="\/fukuoka-dokoiku-web\/area\/fukuoka\/"/);
  assert.match(read('sitemap.xml'), /\/area\/fukuoka\//);
  // 保存（ハート）：カードと、スポットページのボタン、保存したスポットのページ
  assert.match(read('spots/index.html'), /class="heart" data-save=/);
  assert.match(read('saved/index.html'), /id="saved-list"/);
  // スポットページ：タップで読み込む地図、構造化データ
  const spotLd = read('s/sample-cafe-b/index.html');
  assert.match(spotLd, /<div class="map-box">\s*<iframe src="https:\/\/maps\.google\.com\/maps\?q=[^"]*&amp;output=embed[^"]*" title="サンプル珈琲店の地図"/);   // 地図はページを開いた時点で表示（タップ不要）
  assert.doesNotMatch(spotLd, /map-load|タップして地図を表示/);
  assert.match(spotLd, /"@type":"TouristAttraction"/);
  // お仕事のご依頼（媒体資料）：数字・PR表記の方針・DMへの導線
  const work = read('work/index.html');
  assert.match(work, /お仕事のご依頼/);
  assert.match(work, /class="work-stats"/);
  assert.match(work, /ステルスマーケティング/);
  assert.match(read('index.html'), /href="\/fukuoka-dokoiku-web\/work\/"/);
  // スポット個別ページ・スポット一覧
  const spotHtml = read('s/sample-cafe-b/index.html');
  assert.match(spotHtml, /<title>サンプル珈琲店 福岡｜WKD FUKUOKA/);                      // SEOタイトル＝スポット名＋福岡
  assert.match(spotHtml, /中央区・〇〇 ・ カフェ/);
  assert.match(spotHtml, /地下鉄〇〇駅から徒歩5分/);
  assert.match(spotHtml, /このスポットが登場する特集/);
  assert.match(spotHtml, /href="\/fukuoka-dokoiku-web\/p\/sample-date\/#spot-2"/);    // 特集の該当スポットへ
  assert.match(spotHtml, /href="\/fukuoka-dokoiku-web\/p\/sample-date\/video\/" class="video-card"/);
  assert.match(spotHtml, /photos\/2026-12-20-sample-date\/02\.jpg/);
  assert.match(post, /<h3 class="spot-name"><a href="\/fukuoka-dokoiku-web\/s\/sample-cafe-b\/">サンプル珈琲店<\/a>/); // 特集→スポット
  const spotsHtml = read('spots/index.html');
  assert.match(spotsHtml, /id="spot-count">7</);
  assert.match(spotsHtml, /data-tags="屋内\|雨の日OK\|駅から近い"/);
  assert.match(read('sitemap.xml'), /\/s\/sample-park-a\//);
  assert.match(top, /href="\/fukuoka-dokoiku-web\/spots\/" class="header-link"/);

  for (const html of [top, list, post, video, spotHtml, spotsHtml]) {
    assert.doesNotMatch(html, /undefined|\[object Object\]|NaN/);
  }
  fs.rmSync(dist, { recursive: true, force: true });
});

test('TikTok URL 未登録の特集も動画ページ（準備中・表紙つき）を作り、表紙はそこへリンクする', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'posts-'));
  const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/examples/2026-12-20-sample-date.json'), 'utf8'));
  sample.sns.tiktok_url = null;
  fs.writeFileSync(path.join(tmp, `${sample.id}.json`), JSON.stringify(sample));
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], {
    env: { ...process.env, DATA_DIR: tmp, PHOTO_DIR: path.join(ROOT, 'docs/examples/photos'), BUILD_NOW: '2026-12-21T12:00:00+09:00', BASE_PATH: '', SITE_URL: 'https://example.github.io' },
    stdio: 'pipe',
  });
  const top = read('index.html');
  assert.match(top, /href="\/p\/sample-date\/video\/" class="video-card"/);   // アカウントではなく動画ページへ
  assert.doesNotMatch(top, /class="video-card"[^>]*tiktok\.com/);
  const video = read('p/sample-date/video/index.html');
  assert.match(video, /動画は準備中です/);
  assert.match(video, /cover\.jpg/);
  assert.match(video, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(video, /<iframe/);
  assert.doesNotMatch(read('sitemap.xml'), /sample-date\/video\//);           // 準備中ページはサイトマップに載せない
  assert.match(read('features/index.html'), /<div class="card-photo"><img src="\/photos\/2026-12-20-sample-date\/cover\.jpg"/); // 一覧は動画の表紙
  assert.match(read('p/sample-date/index.html'), /href="\/p\/sample-date\/video\/" class="btn-primary"/);
  fs.rmSync(dist, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('アクセス解析：コード設定時だけ GoatCounter を全ページに入れ、プレビュー・未設定では入れない', () => {
  const run = (extraEnv, args = []) => execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs'), ...args], {
    env: { ...process.env, DATA_DIR: path.join(ROOT, 'docs/examples'), PHOTO_DIR: path.join(ROOT, 'docs/examples/photos'), BUILD_NOW: '2026-12-21T12:00:00+09:00', BASE_PATH: '', SITE_URL: '', ...extraEnv },
    stdio: 'pipe',
  });
  const tag = '<script data-goatcounter="https://wkd-test.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>';
  run({ GOATCOUNTER_CODE: 'wkd-test' });
  for (const f of ['index.html', 'features/index.html', 'spots/index.html', 'p/sample-date/index.html', 's/sample-cafe-b/index.html', 'about/index.html']) {
    assert.ok(read(f).includes(tag), f);
  }
  assert.match(read('about/index.html'), /アクセス解析について[\s\S]*Cookieは使用せず/);
  run({ GOATCOUNTER_CODE: 'wkd-test' }, ['--preview']);
  assert.ok(!read('index.html').includes('goatcounter'));
  run({ GOATCOUNTER_CODE: '' });
  assert.ok(!read('index.html').includes('goatcounter'));
  assert.ok(!read('about/index.html').includes('アクセス解析について'));
  assert.throws(() => run({ GOATCOUNTER_CODE: 'https://wkd.goatcounter.com' }));   // URL を書いたらビルドを止める
  fs.rmSync(dist, { recursive: true, force: true });
});
