// データ読み込みとチェックの共通処理（外部ライブラリなし）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, 'data', 'posts');
export const SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'data', 'schema', 'post.schema.json'), 'utf8'),
);
export const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));

/** data/posts/*.json を読み込む。JSONとして読めないファイルは parseError を持つ */
export function loadPosts(dir = DATA_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => {
      const raw = fs.readFileSync(path.join(dir, file), 'utf8');
      try {
        return { file, data: JSON.parse(raw.replace(/^﻿/, '')) };
      } catch (e) {
        return { file, parseError: e.message };
      }
    });
}

// --- 最小限の JSON Schema チェッカー（このリポジトリの schema が使うキーワードだけ対応） ---
const TYPE_LABEL = { string: '文字列', number: '数値', object: 'オブジェクト', array: '配列', null: 'null', boolean: 'true/false' };

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function resolveRef(schema, root) {
  if (!schema.$ref) return schema;
  const parts = schema.$ref.replace(/^#\//, '').split('/');
  return parts.reduce((node, key) => node[key], root);
}

export function checkSchema(value, schema, root = schema, at = '') {
  schema = resolveRef(schema, root);
  const errors = [];
  const where = at || '(ファイル全体)';
  const t = typeOf(value);

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${where}: ${JSON.stringify(value)} は使えません。使える値: ${schema.enum.join(' / ')}`);
    return errors;
  }
  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.includes(t)) {
      errors.push(`${where}: ${allowed.map((a) => TYPE_LABEL[a] || a).join(' か ')} にしてください（今は ${TYPE_LABEL[t] || t}）`);
      return errors;
    }
  }
  if (t === 'string') {
    const len = [...value].length;
    if (schema.minLength != null && len < schema.minLength) errors.push(`${where}: 空にできません`);
    if (schema.maxLength != null && len > schema.maxLength) errors.push(`${where}: ${schema.maxLength}文字以内にしてください（今は${len}文字）`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${where}: 書き方が違います（${JSON.stringify(value)}）。docs/MUSE_GUIDE.md の形式を確認してください`);
  }
  if (t === 'array') {
    if (schema.minItems != null && value.length < schema.minItems) errors.push(`${where}: ${schema.minItems}件必要です（今は${value.length}件）`);
    if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${where}: ${schema.maxItems}件までです（今は${value.length}件）`);
    if (schema.items) value.forEach((item, i) => errors.push(...checkSchema(item, schema.items, root, `${at}[${i}]`)));
  }
  if (t === 'object') {
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push(`${at ? at + '.' : ''}${key}: 必須の項目がありません`);
    }
    const props = schema.properties || {};
    for (const [key, v] of Object.entries(value)) {
      const p = at ? `${at}.${key}` : key;
      if (props[key]) errors.push(...checkSchema(v, props[key], root, p));
      else if (schema.additionalProperties === false) errors.push(`${p}: 知らない項目です（項目名のつづりを確認してください）`);
    }
  }
  return errors;
}

function isRealDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 全ファイルをチェックして { errors, warnings } を返す */
export function validateAll(entries, { now = new Date(), staleDays = CONFIG.stale_days } = {}) {
  const errors = [];
  const warnings = [];
  const slugs = new Map();
  const spotNames = new Map();

  for (const entry of entries) {
    const { file } = entry;
    const err = (m) => errors.push(`${file}: ${m}`);
    const warn = (m) => warnings.push(`${file}: ${m}`);

    if (entry.parseError) {
      err(`JSONとして読めません（カンマ・引用符・括弧を確認）: ${entry.parseError}`);
      continue;
    }
    const post = entry.data;
    const schemaErrors = checkSchema(post, SCHEMA);
    schemaErrors.forEach(err);
    if (schemaErrors.length) continue;

    if (`${post.id}.json` !== file) err(`id "${post.id}" とファイル名 "${file}" を一致させてください`);
    const idDate = post.id.slice(0, 10);
    if (!isRealDate(idDate)) err(`id の日付 ${idDate} が存在しない日付です`);
    if (post.publish_at.slice(0, 10) !== idDate) err(`id の日付 (${idDate}) と publish_at の日付 (${post.publish_at.slice(0, 10)}) を一致させてください`);
    if (Number.isNaN(Date.parse(post.publish_at))) err(`publish_at "${post.publish_at}" が正しい日時ではありません`);

    const slug = post.id.slice(11);
    if (slugs.has(slug)) err(`ページURL /p/${slug}/ が ${slugs.get(slug)} と重複しています。id の日付より後ろの部分を変えてください`);
    else slugs.set(slug, file);

    if (post.status === 'published' && !post.sns.tiktok_url && !post.sns.instagram_url) {
      err('status が published なら tiktok_url か instagram_url の少なくとも一方を書いてください');
    }
    if (post.status !== 'draft' && Date.parse(post.publish_at) < now.getTime() - 2 * 86400000 && !post.sns.tiktok_url) {
      warn('公開から2日以上たっていますが tiktok_url が未記入です');
    }

    const seen = new Set();
    post.spots.forEach((s, i) => {
      const label = `spots[${i}] ${s.name}`;
      if (seen.has(s.spot_id)) err(`${label}: spot_id "${s.spot_id}" がこの特集の中で重複しています`);
      seen.add(s.spot_id);
      if (!isRealDate(s.checked_at)) err(`${label}: checked_at ${s.checked_at} が存在しない日付です`);
      else {
        const checked = Date.parse(`${s.checked_at}T00:00:00+09:00`);
        if (checked > now.getTime() + 86400000) err(`${label}: checked_at が未来の日付です`);
        else if ((now.getTime() - checked) / 86400000 > staleDays) warn(`${label}: 情報確認日 ${s.checked_at} から${staleDays}日以上たっています。営業時間などの再確認をおすすめします`);
      }
      const prev = spotNames.get(s.spot_id);
      if (prev && prev.name !== s.name) warn(`${label}: spot_id "${s.spot_id}" は ${prev.file} で「${prev.name}」という名前です。同じスポットなら名前を揃え、別のスポットなら spot_id を変えてください`);
      else if (!prev) spotNames.set(s.spot_id, { name: s.name, file });
    });
  }
  return { errors, warnings };
}

/** サイトに載せる特集（下書き以外で、予約時刻を過ぎたもの）。新しい順 */
export function visiblePosts(entries, { now = new Date(), preview = false } = {}) {
  return entries
    .filter((e) => e.data)
    .map((e) => e.data)
    .filter((p) => preview || (p.status !== 'draft' && Date.parse(p.publish_at) <= now.getTime()))
    .sort((a, b) => Date.parse(b.publish_at) - Date.parse(a.publish_at));
}
