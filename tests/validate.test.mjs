import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT, validateAll, visiblePosts } from '../scripts/lib.mjs';

const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/examples/2026-12-20-sample-date.json'), 'utf8'));
const NOW = new Date('2026-12-21T00:00:00+09:00');
const clone = () => structuredClone(sample);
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
  assert.ok(run(entry(p)).errors.some((e) => e.includes('別のスポットでも')));
});

test('使われていない写真・特集のない写真フォルダは注意', () => {
  const dir = tempPhotos({ '01.jpg': fs.readFileSync(SAMPLE_JPG), '99.jpg': fs.readFileSync(SAMPLE_JPG) });
  fs.mkdirSync(path.join(dir, '2026-01-01-unknown'));
  const { errors, warnings } = validateAll([entry(onlyFirstPhoto())], { now: NOW, photoDir: dir });
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => w.includes('99.jpg')));
  assert.ok(warnings.some((w) => w.includes('2026-01-01-unknown')));
});
