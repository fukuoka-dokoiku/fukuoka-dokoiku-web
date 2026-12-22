import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT, validateAll, visiblePosts } from '../scripts/lib.mjs';

const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/examples/2026-12-20-sample-date.json'), 'utf8'));
const NOW = new Date('2026-12-21T00:00:00+09:00');
// テストの基本形：表紙と TikTok URL はなし（必要なテストで個別に足す）
const clone = () => {
  const p = structuredClone(sample);
  delete p.cover_photo;
  p.sns.tiktok_url = null;
  return p;
};
const entry = (data, file = `${data.id}.json`) => ({ file, data });
const PHOTOS = path.join(ROOT, 'docs/examples/photos');
const run = (...entries) => validateAll(entries, { now: NOW, photoDir: PHOTOS });

test('お手本のサンプルはエラーなし', () => {
  assert.deepEqual(run(entry(clone())).errors, []);
});

test('ファイル名と id の不一致を検出', () => {
  const { errors } = run(entry(clone(), 'wrong-name.json'));
  assert.ok(errors.some((e) => e.includes('ファイル名')));
});

test('id の日付と publish_at の日付の不一致を検出', () => {
  const p = clone();
  p.publish_at = '2026-12-21T19:00:00+09:00';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('publish_at の日付')));
});

test('タイムゾーンなしの publish_at を検出', () => {
  const p = clone();
  p.publish_at = '2026-12-20T19:00:00';
  assert.ok(run(entry(p)).errors.some((e) => e.startsWith(`${p.id}.json: publish_at`)));
});

test('スポットが7件でなければエラー', () => {
  const p = clone();
  p.spots.pop();
  assert.ok(run(entry(p)).errors.some((e) => e.includes('7件必要')));
});

test('必須項目の抜けと項目名のつづり間違いを検出', () => {
  const p = clone();
  delete p.spots[0].hours;
  p.spots[1].hour = '10:00';
  const { errors } = run(entry(p));
  assert.ok(errors.some((e) => e.includes('spots[0].hours: 必須')));
  assert.ok(errors.some((e) => e.includes('spots[1].hour: 知らない項目')));
});

test('published なのにURLがなければエラー', () => {
  const p = clone();
  p.status = 'published';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('published')));
  p.sns.tiktok_url = 'https://www.tiktok.com/@fukuoka_dokoiku/video/123';
  assert.deepEqual(run(entry(p)).errors, []);
});

test('TikTok 以外のURLを tiktok_url に入れたらエラー', () => {
  const p = clone();
  p.sns.tiktok_url = 'https://example.com/video';
  assert.ok(run(entry(p)).errors.length > 0);
});

test('特集の中の spot_id 重複を検出', () => {
  const p = clone();
  p.spots[1].spot_id = p.spots[0].spot_id;
  assert.ok(run(entry(p)).errors.some((e) => e.includes('重複')));
});

test('ページURLの重複を検出', () => {
  const a = clone();
  const b = clone();
  b.id = '2026-12-27-sample-date';
  b.publish_at = '2026-12-27T19:00:00+09:00';
  const { errors } = validateAll([entry(a), entry(b)], { now: new Date('2026-12-28T00:00:00+09:00'), photoDir: PHOTOS });
  assert.ok(errors.some((e) => e.includes('/p/sample-date/')));
});

test('同じ spot_id で名前が違えば注意を出す', () => {
  const a = clone();
  const b = clone();
  b.id = '2026-12-27-other';
  b.publish_at = '2026-12-27T19:00:00+09:00';
  b.spots[0].name = '別の名前';
  const { warnings } = validateAll([entry(a), entry(b)], { now: new Date('2026-12-28T00:00:00+09:00'), photoDir: PHOTOS });
  assert.ok(warnings.some((w) => w.includes('名前を揃え')));
});

test('壊れたJSONを検出', () => {
  const { errors } = validateAll([{ file: 'x.json', parseError: 'Unexpected token' }], { now: NOW });
  assert.ok(errors[0].includes('JSONとして読めません'));
});

test('予約時刻前・下書きはサイトに出さない', () => {
  const p = clone();
  const before = new Date('2026-12-20T18:59:00+09:00');
  const after = new Date('2026-12-20T19:00:00+09:00');
  assert.equal(visiblePosts([entry(p)], { now: before }).length, 0);
  assert.equal(visiblePosts([entry(p)], { now: after }).length, 1);
  p.status = 'draft';
  assert.equal(visiblePosts([entry(p)], { now: after }).length, 0);
  assert.equal(visiblePosts([entry(p)], { now: after, preview: true }).length, 1);
});

// ---------- 写真 ----------
const SAMPLE_JPG = path.join(PHOTOS, '2026-12-20-sample-date', '01.jpg');
function tempPhotos(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
  const folder = path.join(dir, sample.id);
  fs.mkdirSync(folder);
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), content);
  return dir;
}
const onlyFirstPhoto = () => {
  const p = clone();
  p.spots.forEach((s, i) => { if (i > 0) delete s.photo; });
  return p;
};

test('写真なしの特集もエラーなし（photo は任意）', () => {
  const p = clone();
  p.spots.forEach((s) => delete s.photo);
  assert.deepEqual(validateAll([entry(p)], { now: NOW, photoDir: tempPhotos({}) }).errors, []);
});

test('写真ファイルがなければエラー', () => {
  const { errors } = validateAll([entry(onlyFirstPhoto())], { now: NOW, photoDir: tempPhotos({}) });
  assert.ok(errors.some((e) => e.includes('見つかりません')));
});

test('画像でないファイル（HEICを改名したものなど）はエラー', () => {
  const dir = tempPhotos({ '01.jpg': Buffer.from('....ftypheic........') });
  const { errors } = validateAll([entry(onlyFirstPhoto())], { now: NOW, photoDir: dir });
  assert.ok(errors.some((e) => e.includes('画像ではありません')));
});

test('中身と拡張子が違えばエラー', () => {
  const p = onlyFirstPhoto();
  p.spots[0].photo = '01.png';
  const dir = tempPhotos({ '01.png': fs.readFileSync(SAMPLE_JPG) });
  assert.ok(validateAll([entry(p)], { now: NOW, photoDir: dir }).errors.some((e) => e.includes('拡張子')));
});

test('大きすぎる写真はエラー、やや大きい写真は注意', () => {
  const jpg = fs.readFileSync(SAMPLE_JPG);
  const big = tempPhotos({ '01.jpg': Buffer.concat([jpg, Buffer.alloc(600 * 1024)]) });
  assert.ok(validateAll([entry(onlyFirstPhoto())], { now: NOW, photoDir: big }).errors.some((e) => e.includes('縮小')));
  const mid = tempPhotos({ '01.jpg': Buffer.concat([jpg, Buffer.alloc(350 * 1024)]) });
  const r = validateAll([entry(onlyFirstPhoto())], { now: NOW, photoDir: mid });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.includes('おすすめ')));
});

test('ファイル名の書き方違反（大文字・日本語）はエラー', () => {
  const p = clone();
  p.spots[0].photo = 'IMG_0001.JPG';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('photo')));
});

test('同じ写真を2つのスポットに使うとエラー', () => {
  const p = clone();
  p.spots[1].photo = p.spots[0].photo;
  assert.ok(run(entry(p)).errors.some((e) => e.includes('別の場所でも')));
});

test('使われていない写真・特集のない写真フォルダは注意', () => {
  const dir = tempPhotos({ '01.jpg': fs.readFileSync(SAMPLE_JPG), '99.jpg': fs.readFileSync(SAMPLE_JPG) });
  fs.mkdirSync(path.join(dir, '2026-01-01-unknown'));
  const { errors, warnings } = validateAll([entry(onlyFirstPhoto())], { now: NOW, photoDir: dir });
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => w.includes('99.jpg')));
  assert.ok(warnings.some((w) => w.includes('2026-01-01-unknown')));
});

// ---------- 追加項目（終了日・閉店時刻・タグ・質問の選択肢） ----------
import { spotTags, isFree, wardOf, daysBetween, md, jstYmd } from '../scripts/lib.mjs';

test('追加項目つきのお手本はエラーなし', () => {
  const p = structuredClone(sample);
  assert.ok(p.spots[3].end_date && p.question_options);
  assert.deepEqual(run(entry(p)).errors, []);
});

test('end_date の書き方違反・存在しない日付はエラー', () => {
  const p = clone();
  p.spots[0].end_date = '2027/01/11';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('end_date')));
  p.spots[0].end_date = '2027-02-30';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('存在しない日付')));
});

test('close_time は「22:00」「翌1:00」の形だけ', () => {
  const p = clone();
  p.spots[0].close_time = '翌1:00';
  assert.deepEqual(run(entry(p)).errors, []);
  p.spots[0].close_time = '夜10時';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('close_time')));
});

test('tags は決まった言葉だけ・重複はエラー', () => {
  const p = clone();
  p.spots[0].tags = ['デート向き'];
  assert.ok(run(entry(p)).errors.some((e) => e.includes('使える値')));
  p.spots[0].tags = ['屋外', '屋外'];
  assert.ok(run(entry(p)).errors.some((e) => e.includes('重複')));
});

test('question_options は2つ', () => {
  const p = clone();
  p.question_options = ['A'];
  assert.ok(run(entry(p)).errors.some((e) => e.includes('question_options')));
});

test('表示用の関数', () => {
  assert.equal(isFree({ price: '外観は無料' }), true);
  assert.equal(isFree({ price: '大人800円', tags: [] }), false);
  assert.deepEqual(spotTags({ price: '無料', tags: ['駅から近い', '屋外'] }), ['無料', '屋外', '駅から近い']);
  assert.equal(wardOf('中央区・天神中央公園'), '中央区');
  assert.equal(daysBetween('2026-12-14', '2026-12-25'), 11);
  assert.equal(md('2027-01-11'), '1/11');
  assert.equal(jstYmd(new Date('2026-12-13T15:30:00Z')), '2026-12-14');
});

test('cover_photo の確認と、TikTok の短縮URLへの注意', async () => {
  const { tiktokVideoId } = await import('../scripts/lib.mjs');
  assert.equal(tiktokVideoId('https://www.tiktok.com/@fukuoka_dokoiku/video/7450000000000000000?lang=ja'), '7450000000000000000');
  assert.equal(tiktokVideoId('https://vt.tiktok.com/ZSabc/'), null);
  const p = clone();
  p.cover_photo = 'nothing.jpg';
  assert.ok(run(entry(p)).errors.some((e) => e.startsWith(`${p.id}.json: cover_photo`) && e.includes('見つかりません')));
  const q = clone();
  q.sns.tiktok_url = 'https://vt.tiktok.com/ZSabc/';
  assert.ok(run(entry(q)).warnings.some((w) => w.includes('動画のIDが読み取れない')));
});

test('スポットの集約：最新の checked_at を優先し、公式URLなど変わらない情報だけ古い記録で補う', async () => {
  const { aggregateSpots } = await import('../scripts/lib.mjs');
  const older = clone();
  older.id = '2026-12-01-old'; older.publish_at = '2026-12-01T19:00:00+09:00';
  Object.assign(older.spots[0], { hours: '古い営業時間', checked_at: '2026-11-30', official_url: 'https://example.com/official', end_date: '2026-12-25', address: '福岡市古い住所' });
  const newer = clone();
  newer.id = '2026-12-20-new';
  Object.assign(newer.spots[0], { hours: '新しい営業時間', checked_at: '2026-12-18', official_url: null });
  delete newer.spots[0].end_date; delete newer.spots[0].address;
  const all = aggregateSpots([newer, older]);
  const a = all.find((x) => x.id === newer.spots[0].spot_id);
  assert.equal(a.info.hours, '新しい営業時間');                       // 最新の確認日を優先
  assert.equal(a.info.checked_at, '2026-12-18');
  assert.equal(a.info.official_url, 'https://example.com/official'); // 変わらない情報は補う
  assert.equal(a.info.address, '福岡市古い住所');
  assert.equal(a.info.end_date, undefined);                          // 期間（終了日）は引き継がない
  assert.deepEqual(a.appearances.map((x) => x.post.id), ['2026-12-20-new', '2026-12-01-old']);
  assert.equal(all.length, 7);
});

test('場所（県→市町村→区）とジャンル（大分類→小分類）の判定', async () => {
  const { placeKeys, categoryKey } = await import('../scripts/lib.mjs');
  assert.deepEqual(placeKeys({ area: '城南区・片江' }), ['福岡市', '福岡市/城南区']);        // 「南区」と取り違えない
  assert.deepEqual(placeKeys({ area: '北九州市八幡東区' }), ['北九州市', '北九州市/八幡東区']); // 「東区」と取り違えない
  assert.deepEqual(placeKeys({ area: '小倉南区・道原' }), ['北九州市', '北九州市/小倉南区']);
  assert.deepEqual(placeKeys({ area: '天神駅 徒歩10分' }), ['福岡市', '福岡市/中央区']);
  assert.deepEqual(placeKeys({ area: '百道浜' }), ['福岡市', '福岡市/早良区']);
  assert.deepEqual(placeKeys({ area: '糸島市・志摩芥屋' }), ['糸島市']);
  assert.deepEqual(placeKeys({ area: '西鉄五条駅' }), ['太宰府市']);
  assert.deepEqual(placeKeys({ area: 'どこか', city: '福岡市', ward: '西区' }), ['福岡市', '福岡市/西区']); // 書いてあれば優先
  assert.deepEqual(placeKeys({ area: 'どこか' }), ['その他']);
  assert.equal(categoryKey({ genre: '海浜公園' }), '自然・風景/海・ビーチ');
  assert.equal(categoryKey({ genre: 'ミュージアム' }), '観光施設/美術館・博物館');
  assert.equal(categoryKey({ genre: '神社・展望' }), '歴史・文化/神社');
  assert.equal(categoryKey({ genre: 'プラネタリウム・天文台' }), '観光施設/科学館・プラネタリウム');
  assert.equal(categoryKey({ genre: 'なにか', category: '寺院' }), '歴史・文化/寺院');
  assert.equal(categoryKey({ genre: 'なにか' }), 'その他/その他');
});

test('ward は city とセット（福岡市・北九州市の区のみ）、判定できない area / genre は注意', () => {
  const p = clone();
  p.spots[0].ward = '中央区';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('ward')));
  p.spots[0].city = '福岡市';
  assert.deepEqual(run(entry(p)).errors, []);
  p.spots[0].ward = '小倉北区';
  assert.ok(run(entry(p)).errors.some((e) => e.includes('ward')));
  const q = clone();
  q.spots[1].area = 'どこか';
  q.spots[1].genre = 'なにか';
  const w = run(entry(q)).warnings;
  assert.ok(w.some((x) => x.includes('市町村を判定できません')));
  assert.ok(w.some((x) => x.includes('ジャンルを判定できません')));
});
