// アフィリエイト（PR）：リンクがあるときだけ box を出す・無料スポットは予約 box なし・PR 表記と rel は自動・URL のチェック
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { ROOT, checkAffiliateUrl, validateAll, validateAreas } from '../scripts/lib.mjs';

const EXAMPLES = path.join(ROOT, 'docs/examples');
const sample = JSON.parse(fs.readFileSync(path.join(EXAMPLES, '2026-12-20-sample-date.json'), 'utf8'));
// テスト用のリンク（本番には出ない。ホストは実在の形にしておく）
const link = (o) => ({ provider: 'アソビュー', type: 'ticket', label: '入場券を予約', url: 'https://www.asoview.com/item/ticket/test-1/', ...o });

function build({ withLinks, areas }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wkd-aff-'));
  const data = path.join(tmp, 'posts');
  const out = path.join(tmp, 'dist');
  fs.mkdirSync(data);
  const post = structuredClone(sample);
  if (withLinks) {
    const cafe = post.spots.find((s) => s.spot_id === 'sample-cafe-b');      // 有料（1人 800円〜）
    cafe.affiliate_links = [
      link({ provider: 'じゃらん遊び体験', label: '席を予約する', url: 'https://www.jalan.net/kankou/test-2/', priority: 2 }),
      link({ priority: 1, note: '前売りで割引あり' }),
      { provider: '食べログ', type: 'restaurant', label: '近くのお店を探す', url: 'https://tabelog.com/fukuoka/test-3/' },
    ];
    const park = post.spots.find((s) => s.spot_id === 'sample-park-a');       // 無料
    park.affiliate_links = [link({ url: 'https://www.asoview.com/item/ticket/test-4/' })];
  }
  fs.writeFileSync(path.join(data, `${post.id}.json`), JSON.stringify(post));
  const areasFile = path.join(tmp, 'areas.json');
  fs.writeFileSync(areasFile, JSON.stringify({ areas: areas || {} }));
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], {
    env: {
      ...process.env, DATA_DIR: data, PHOTO_DIR: path.join(EXAMPLES, 'photos'), AREAS_PATH: areasFile, OUT_DIR: out,
      BUILD_NOW: '2026-12-21T12:00:00+09:00', BASE_PATH: '/fukuoka-dokoiku-web', SITE_URL: 'https://example.github.io/fukuoka-dokoiku-web',
    },
    stdio: 'pipe',
  });
  const read = (p) => fs.readFileSync(path.join(out, p), 'utf8');
  return { read, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

test('リンクが無ければ PR 表記も box も出さない（ダミーを公開しない）', () => {
  const { read, done } = build({ withLinks: false });
  for (const p of ['s/sample-cafe-b/index.html', 's/sample-park-a/index.html', 'p/sample-date/index.html']) {
    assert.doesNotMatch(read(p), /pr-bar|aff-box|aff-mini|badge-book|rel="sponsored/, p);
  }
  done();
});

test('リンクがあると PR 表記・予約 box・泊まる食べる box・特集のバッジ/ミニCTA/まとめが出る', () => {
  const { read, done } = build({
    withLinks: true,
    areas: {
      福岡市: { stay: { provider: '楽天トラベル', type: 'hotel', label: '福岡市の宿を探す', url: 'https://travel.rakuten.co.jp/test-5/' } },
      '福岡市/博多区': { eat: { provider: 'ホットペッパー', type: 'restaurant', label: '博多区のお店を探す', url: 'https://www.hotpepper.jp/test-6/' } },
      福岡県: {
        stay: { provider: '楽天トラベル', type: 'hotel', label: '福岡県の宿', url: 'https://a.r10.to/test-8' },   // 福岡市の宿が優先される
        play: { provider: '楽天トラベル', type: 'activity', label: '遊び・体験を探す', url: 'https://a.r10.to/test-7' },
      },
    },
  });
  const cafe = read('s/sample-cafe-b/index.html');
  assert.match(cafe, /<p class="pr-bar" data-pr="1">PR｜このページにはアフィリエイト広告が含まれています<\/p>/);
  // 料金・営業時間の表の直下に予約 box。priority 1 が主ボタン（大）、2 が副ボタン
  assert.match(cafe, /<\/dl>\s*<section class="aff-box aff-book"/);
  assert.match(cafe, /<a href="https:\/\/www\.asoview\.com\/item\/ticket\/test-1\/" target="_blank" rel="sponsored nofollow noopener" class="aff-btn aff-btn-main"/);
  assert.match(cafe, /class="aff-btn aff-btn-sub"[^>]*><span class="aff-label">席を予約する/);
  assert.match(cafe, /前売りで割引あり/);
  // 写真の直下の予約ボタン：スポットの予約（主ボタンのリンク）→ エリアの宿、の2つ。文言は動詞
  assert.match(cafe, /spot-photo[\s\S]*?<div class="photo-cta" data-pr="1">[\s\S]*?<div class="spot-actions">/);
  assert.match(cafe, /<a href="https:\/\/www\.asoview\.com\/item\/ticket\/test-1\/" target="_blank" rel="sponsored nofollow noopener" class="photo-cta-btn"[^>]*><span class="pr-badge">PR<\/span><span class="photo-cta-text">チケットを予約する/);
  assert.match(cafe, /class="photo-cta-btn photo-cta-btn-2"[^>]*>[\s\S]*?近くの宿を予約する/);
  // 下部：スポットの飲食リンク＋エリア（福岡市）の宿を自動で受け継ぐ
  assert.match(cafe, /近くで泊まる・遊ぶ・食べる/);                                   // 福岡県の「遊ぶ」も受け継ぐ
  assert.match(cafe, /近くのお店を探す/);
  assert.match(cafe, /福岡市の宿を探す/);
  assert.match(cafe, /このページには広告（アフィリエイトリンク・PR）を含みます/);   // フッター
  // 無料スポット：予約 box は出さず、下部の box だけ
  const park = read('s/sample-park-a/index.html');
  assert.doesNotMatch(park, /aff-book|test-4/);
  assert.match(park, /aff-stay/);
  assert.match(park, /pr-bar/);
  assert.doesNotMatch(park, /福岡県の宿/);
  assert.match(park, /近くの宿を予約する[\s\S]*遊び・体験を予約する/);                  // 無料スポットは宿と遊び・体験のボタン                                          // 細かいエリア（福岡市）のものを使う
  // リンクを書いていない博多区のスポットも、区（飲食）と市（宿）のリンクを受け継ぐ
  const shrine = read('s/sample-shrine-g/index.html');
  assert.match(shrine, /博多区のお店を探す/);
  assert.match(shrine, /福岡市の宿を探す/);
  // 福岡県（いちばん広いエリア）の遊び・体験は全スポットへ。見出しは出ている種類に合わせる
  assert.match(shrine, /<span id="h-stay">近くで泊まる・遊ぶ・食べる<\/span>/);
  assert.match(shrine, /<span class="aff-kind aff-kind-play">遊ぶ<\/span><a href="https:\/\/a\.r10\.to\/test-7" target="_blank" rel="sponsored nofollow noopener"/);
  assert.doesNotMatch(shrine, /aff-book/);                                          // エリアのリンクは予約 box には入れない
  // 特集ページ
  const post = read('p/sample-date/index.html');
  assert.match(post, /pr-bar/);
  assert.equal((post.match(/class="badge-book"/g) || []).length, 1);          // 予約できるのは有料のカフェだけ
  assert.match(post, /<div class="aff-mini" data-pr="1">/);
  assert.match(post, /この特集で予約できるスポット/);
  assert.ok(!/rel="sponsored nofollow noopener"/.test(post.replace(/<a [^>]*class="aff-btn[^"]*"[^>]*>/g, '')), 'アフィリエイトリンクは必ず aff-btn');
  done();
});

test('URL のチェック：https 以外・ダミー・空白はエラー', () => {
  assert.deepEqual(checkAffiliateUrl('https://px.a8.net/svt/ejp?a8mat=ABC'), []);
  assert.ok(checkAffiliateUrl('http://px.a8.net/svt/ejp?a8mat=ABC').length);
  assert.ok(checkAffiliateUrl('https://example.com/aff').length);
  assert.ok(checkAffiliateUrl('https://px.a8.net/dummy').length);
  assert.ok(checkAffiliateUrl('いつか書く').length);
});

test('データチェック：affiliate_links の形・URL・priority、無料スポットへの予約リンクは注意', () => {
  const p = structuredClone(sample);
  delete p.cover_photo;
  p.sns.tiktok_url = null;
  p.spots[0].affiliate_links = [link({ type: 'coupon' })];
  let r = validateAll([{ file: `${p.id}.json`, data: p }], { now: new Date('2026-12-21T00:00:00+09:00'), photoDir: path.join(EXAMPLES, 'photos') });
  assert.ok(r.errors.some((e) => e.includes('coupon')));
  p.spots[0].affiliate_links = [link({ url: 'https://example.com/x', priority: 12 })];
  r = validateAll([{ file: `${p.id}.json`, data: p }], { now: new Date('2026-12-21T00:00:00+09:00'), photoDir: path.join(EXAMPLES, 'photos') });
  assert.ok(r.errors.some((e) => e.includes('テスト用')));
  assert.ok(r.errors.some((e) => e.includes('priority')));
  p.spots[0].affiliate_links = [link({})];                                     // spots[0] は無料の海浜公園
  r = validateAll([{ file: `${p.id}.json`, data: p }], { now: new Date('2026-12-21T00:00:00+09:00'), photoDir: path.join(EXAMPLES, 'photos') });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.includes('無料のスポットなので')));
});

test('エリアマスタのチェック：エリア名・type・URL', () => {
  const ok = { provider: '楽天トラベル', type: 'hotel', label: '宿を探す', url: 'https://travel.rakuten.co.jp/x/' };
  assert.deepEqual(validateAreas({ areas: { 福岡市: { stay: ok } } }).errors, []);
  assert.deepEqual(validateAreas({ areas: { 福岡県: { stay: ok, play: { ...ok, type: 'activity' } } } }).errors, []);
  assert.ok(validateAreas({ areas: { 福岡県: { play: { ...ok, type: 'hotel' } } } }).errors.length);
  assert.ok(validateAreas({ areas: { 大阪市: { stay: ok } } }).errors.length);
  assert.ok(validateAreas({ areas: { 福岡市: { stay: { ...ok, type: 'restaurant' } } } }).errors.length);
  assert.ok(validateAreas({ areas: { 福岡市: { stay: { ...ok, url: 'http://x.jp' } } } }).errors.length);
  assert.ok(validateAreas({ areas: { 福岡市: { hotel: ok } } }).errors.length);
  assert.ok(validateAreas({ areas: {}, parseError: 'Unexpected token' }).errors.length);
});
