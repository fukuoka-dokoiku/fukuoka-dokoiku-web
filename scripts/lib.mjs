// データ読み込みとチェックの共通処理（外部ライブラリなし）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PREF, WARDS, PLACE_KEYWORDS, CATEGORIES, GENRE_KEYWORDS, CITY_SLUGS as CITY_SLUGS_LOCAL } from './taxonomy.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, 'data', 'posts');
export const PHOTO_DIR = process.env.PHOTO_DIR
  ? path.resolve(process.env.PHOTO_DIR)
  : path.join(ROOT, 'photos');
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

/** ファイル先頭のバイト列から画像形式を判定する（拡張子だけ変えた HEIC などを見分けるため） */
export function detectImageType(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
const EXT_TYPE = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp' };

/** 全ファイルをチェックして { errors, warnings } を返す */
export function validateAll(
  entries,
  { now = new Date(), staleDays = CONFIG.stale_days, photoDir = PHOTO_DIR } = {},
) {
  const errors = [];
  const warnings = [];
  const postIds = new Set(entries.filter((e) => e.data && typeof e.data.id === 'string').map((e) => e.data.id));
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
    const usedPhotos = new Set();
    const checkImage = (label, name) => {
      const rel = `photos/${post.id}/${name}`;
      const file = path.join(photoDir, post.id, name);
      if (usedPhotos.has(name)) err(`${label}: 写真 ${name} が別の場所でも使われています`);
      usedPhotos.add(name);
      if (!fs.existsSync(file)) {
        err(`${label}: 写真 ${rel} が見つかりません（フォルダ名・ファイル名・拡張子の大文字小文字を確認）`);
        return;
      }
      const kb = fs.statSync(file).size / 1024;
      const type = detectImageType(file);
      const ext = name.split('.').pop();
      if (!type) err(`${label}: ${rel} は JPEG / PNG / WebP の画像ではありません（HEIC などは JPEG に変換してください）`);
      else if (EXT_TYPE[ext] !== type) err(`${label}: ${rel} の中身は ${type} ですが拡張子が .${ext} です。拡張子を合わせてください`);
      if (kb > CONFIG.photo_max_kb) err(`${label}: ${rel} が ${Math.round(kb)}KB あります。${CONFIG.photo_max_kb}KB 以下に縮小してください（横1080px・画質80程度が目安）`);
      else if (kb > CONFIG.photo_warn_kb) warn(`${label}: ${rel} が ${Math.round(kb)}KB あります。${CONFIG.photo_warn_kb}KB 以下がおすすめです`);
    };
    if (post.cover_photo) checkImage('cover_photo（動画の表紙）', post.cover_photo);
    post.spots.forEach((s, i) => {
      if (s.photo) checkImage(`spots[${i}] ${s.name}`, s.photo);
    });
    if (post.sns.tiktok_url && !tiktokVideoId(post.sns.tiktok_url)) {
      warn('tiktok_url から動画のIDが読み取れないため、サイト内の動画ページで再生できません。短縮URL（vt.tiktok.com など）ではなく https://www.tiktok.com/@fukuoka_dokoiku/video/数字 の形で書いてください');
    }
    const folder = path.join(photoDir, post.id);
    if (fs.existsSync(folder)) {
      for (const f of fs.readdirSync(folder)) {
        if (f.startsWith('.')) continue;
        if (!usedPhotos.has(f)) warn(`photos/${post.id}/${f} はどのスポットの photo にも cover_photo にも書かれていません（不要なら削除してください）`);
      }
    }
    post.spots.forEach((s, i) => {
      const label = `spots[${i}] ${s.name}`;
      if (s.affiliate_links) {
        const r = checkAffiliateLinks(s.affiliate_links, label, { now });
        r.errors.forEach(err);
        r.warnings.forEach(warn);
        if (isFullyFree(s) && s.affiliate_links.some((l) => BOOK_TYPES.includes(l.type))) {
          warn(`${label}: 無料のスポットなので、予約・チケットのリンク（${s.affiliate_links.filter((l) => BOOK_TYPES.includes(l.type)).map((l) => l.type).join('・')}）はサイトに表示されません（宿・飲食のリンクは表示されます）`);
        }
      }
      if (seen.has(s.spot_id)) err(`${label}: spot_id "${s.spot_id}" がこの特集の中で重複しています`);
      seen.add(s.spot_id);
      if (!isRealDate(s.checked_at)) err(`${label}: checked_at ${s.checked_at} が存在しない日付です`);
      else {
        const checked = Date.parse(`${s.checked_at}T00:00:00+09:00`);
        if (checked > now.getTime() + 86400000) err(`${label}: checked_at が未来の日付です`);
        else if ((now.getTime() - checked) / 86400000 > staleDays) warn(`${label}: 情報確認日 ${s.checked_at} から${staleDays}日以上たっています。営業時間などの再確認をおすすめします`);
      }
      if (s.end_date) {
        if (!isRealDate(s.end_date)) err(`${label}: end_date ${s.end_date} が存在しない日付です`);
        else if (s.end_date < post.publish_at.slice(0, 10)) warn(`${label}: end_date ${s.end_date} が公開日より前です。年を確認してください`);
      }
      if (s.ward && !(WARDS[s.city] || []).includes(s.ward)) err(`${label}: ward "${s.ward}" は city "${s.city || '(未記入)'}" の区ではありません（区は福岡市・北九州市のみ。city とセットで書く）`);
      if (placeOf(s).city === 'その他') warn(`${label}: area "${s.area}" から市町村を判定できません。city（例: 福岡市）と ward（例: 中央区）を書いてください`);
      if (categoryOf(s).big === 'その他') warn(`${label}: genre "${s.genre}" からジャンルを判定できません。category を決まった言葉から書いてください`);
      if (s.tags && new Set(s.tags).size !== s.tags.length) err(`${label}: tags に同じタグが重複しています`);
      if (s.tags && s.tags.includes('屋内') && s.tags.includes('屋外')) warn(`${label}: tags に「屋内」と「屋外」の両方があります`);
      const prev = spotNames.get(s.spot_id);
      if (prev && prev.name !== s.name) warn(`${label}: spot_id "${s.spot_id}" は ${prev.file} で「${prev.name}」という名前です。同じスポットなら名前を揃え、別のスポットなら spot_id を変えてください`);
      else if (!prev) spotNames.set(s.spot_id, { name: s.name, file });
    });
  }
  for (const id of CONFIG.popular || []) {
    if (!postIds.has(id)) warnings.push(`site.config.json: popular の "${id}" に対応する特集がありません`);
  }
  if (fs.existsSync(photoDir)) {
    for (const d of fs.readdirSync(photoDir, { withFileTypes: true })) {
      if (d.isDirectory() && !postIds.has(d.name)) {
        warnings.push(`photos/${d.name}/: 同じ id の特集ファイル data/posts/${d.name}.json がありません（フォルダ名を確認してください）`);
      }
    }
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

// ---------- 表示用の小さな関数（build と テストで共通） ----------
export const TAGS = ['無料', '屋内', '屋外', '雨の日OK', '夜遅くまでOK', '駅から近い'];

/** 料金に「無料」を含むか、tags に「無料」があれば無料扱い */
export const isFree = (s) => /無料/.test(s.price) || (s.tags || []).includes('無料');

/** スポットの条件タグ（無料は料金から自動で補う）。TAGS の順に並べる */
export const spotTags = (s) => TAGS.filter((t) => (t === '無料' ? isFree(s) : (s.tags || []).includes(t)));

/** 「中央区・天神中央公園」→「中央区」 */
export const wardOf = (area) => area.split('・')[0].trim();

/** 日本時間の今日（YYYY-MM-DD） */
export const jstYmd = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

/** 2つの YYYY-MM-DD の差（日数） */
export const daysBetween = (fromYmd, toYmd) =>
  Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86400000);

/** 「2027-01-11」→「1/11」 */
export const md = (ymd) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;

/** TikTok の投稿URLから動画IDを取り出す（https://www.tiktok.com/@xxx/video/123… → 123…）。取り出せなければ null */
export const tiktokVideoId = (u) => {
  const m = /^https:\/\/(?:www\.)?tiktok\.com\/@[^/]+\/video\/(\d{5,25})(?:[/?#]|$)/.exec(u || '');
  return m ? m[1] : null;
};

// ---------- スポット個別ページ用の集約 ----------
/** 特集をまたいで変わらない情報。最新の記録に無いときだけ、古い記録の値で補う */
const STABLE_FIELDS = ['official_url', 'address', 'access', 'map_query', 'affiliate_links'];

/**
 * 公開中の特集から spot_id ごとにスポットをまとめる。
 * - 表示する情報は、checked_at が最も新しい記録（同じ日なら新しい特集）を使う
 *   （料金・営業時間・定休日・ポイント・終了日・タグ・写真なども、すべて最新の記録から）
 * - STABLE_FIELDS だけは、最新の記録に無ければ次に新しい記録から補う
 * - appearances：そのスポットが登場する特集（新しい順）と、特集内の番号
 */
export function aggregateSpots(posts) {
  const groups = new Map();
  for (const post of posts) {
    post.spots.forEach((s, i) => {
      if (!groups.has(s.spot_id)) groups.set(s.spot_id, []);
      groups.get(s.spot_id).push({ post, spot: s, index: i });
    });
  }
  const out = [];
  for (const [id, recs] of groups) {
    const byFresh = [...recs].sort(
      (a, b) => b.spot.checked_at.localeCompare(a.spot.checked_at) || Date.parse(b.post.publish_at) - Date.parse(a.post.publish_at),
    );
    const latest = byFresh[0];
    const info = { ...latest.spot };
    for (const f of STABLE_FIELDS) {
      if (info[f] == null || info[f] === '') {
        const r = byFresh.find((x) => x.spot[f] != null && x.spot[f] !== '');
        if (r) info[f] = r.spot[f];
      }
    }
    const photoRec = latest.spot.photo ? latest : byFresh.find((x) => x.spot.photo);
    out.push({
      id,
      info,
      source: latest,                      // 表示に使った記録
      photo: photoRec ? { post: photoRec.post, file: photoRec.spot.photo } : null,
      appearances: [...recs].sort((a, b) => Date.parse(b.post.publish_at) - Date.parse(a.post.publish_at)),
    });
  }
  return out.sort((a, b) => a.info.name.localeCompare(b.info.name, 'ja'));
}

// ---------- 場所（県→市町村→区）とジャンル（大分類→小分類） ----------
export { PREF, WARDS, CATEGORIES };
export { CITY_SLUGS, WARD_SLUGS } from './taxonomy.mjs';
export const CATEGORY_NAMES = CATEGORIES.flatMap(([, smalls]) => smalls);
const BIG_OF = Object.fromEntries(CATEGORIES.flatMap(([big, smalls]) => smalls.map((s) => [s, big])));
const firstMatch = (table, text) => {
  for (const [kw, val] of table) if (text.includes(kw)) return val;
  return null;
};

/** スポットの場所 { city, ward }。spot.city / spot.ward があれば優先し、なければ area から推定（不明なら city: 'その他'） */
export function placeOf(s) {
  if (s.city) return { city: s.city, ward: s.ward || null };
  const m = firstMatch(PLACE_KEYWORDS, s.area || '');
  return m ? { city: m[0], ward: m[1] } : { city: 'その他', ward: null };
}
/** 絞り込み用の場所キー（"福岡市" と "福岡市/東区"） */
export const placeKeys = (s) => {
  const { city, ward } = placeOf(s);
  return ward ? [city, `${city}/${ward}`] : [city];
};

/** スポットのジャンル { big, small }。spot.category があれば優先し、なければ genre から推定（不明なら その他） */
export function categoryOf(s) {
  if (s.category && BIG_OF[s.category]) return { big: BIG_OF[s.category], small: s.category };
  const m = firstMatch(GENRE_KEYWORDS, s.genre || '');
  return m ? { big: m[0], small: m[1] } : { big: 'その他', small: 'その他' };
}
export const categoryKey = (s) => {
  const { big, small } = categoryOf(s);
  return `${big}/${small}`;
};


// ---------- アフィリエイト（予約・チケット・宿・飲食） ----------
/** 予約・チケットの box に出す種類 */
export const BOOK_TYPES = ['ticket', 'activity', 'tour', 'rental', 'other'];
/** 「近くで泊まる・食べる」の box に出す種類 */
export const STAY_TYPES = ['hotel', 'restaurant'];
/** エリアマスタ（エリアごとの宿・飲食リンク）。市町村（例: 福岡市）か 市町村/区（例: 福岡市/博多区）ごとに書く */
export const AREAS_PATH = process.env.AREAS_PATH ? path.resolve(process.env.AREAS_PATH) : path.join(ROOT, 'data', 'areas.json');
export function loadAreas(file = AREAS_PATH) {
  if (!fs.existsSync(file)) return { areas: {}, parseError: null };
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { areas: (j && j.areas) || {}, raw: j, parseError: null };
  } catch (e) {
    return { areas: {}, parseError: e.message };
  }
}

// 公開してはいけないリンク（テスト用・書きかけ）の目印
const DUMMY_HOSTS = /(^|\.)(example\.(com|org|net)|localhost|test|invalid)$/i;
const DUMMY_WORDS = /dummy|xxxx|your[-_]?id|todo|placeholder|ダミー/i;
/** アフィリエイトリンク1つを確かめる。返り値はエラーの文（無ければ空の配列） */
export function checkAffiliateUrl(url) {
  const out = [];
  let u;
  try {
    u = new URL(url);
  } catch {
    return [`URL として読めません（${JSON.stringify(url)}）`];
  }
  if (u.protocol !== 'https:') out.push('URL は https:// から始めてください');
  if (!u.hostname.includes('.')) out.push(`URL のドメインが正しくありません（${u.hostname}）`);
  if (DUMMY_HOSTS.test(u.hostname) || DUMMY_WORDS.test(url)) out.push('テスト用・書きかけのリンクのようです。アフィリエイトの会社で作った本物のリンクを書いてください（ダミーは公開しません）');
  if (/\s/.test(url)) out.push('URL に空白が入っています');
  return out;
}
/** affiliate_links（配列）の中身を確かめる。schema で形は確認済みの前提 */
export function checkAffiliateLinks(links, label, { now = new Date(), staleDays = 180 } = {}) {
  const errors = [];
  const warnings = [];
  const urls = new Set();
  (links || []).forEach((l, i) => {
    const at = `${label} affiliate_links[${i}]（${l.provider}）`;
    for (const m of checkAffiliateUrl(l.url)) errors.push(`${at}: ${m}`);
    if (urls.has(l.url)) errors.push(`${at}: 同じURLが2回書かれています`);
    urls.add(l.url);
    if (l.priority != null && !(Number.isInteger(l.priority) && l.priority >= 1 && l.priority <= 9)) errors.push(`${at}: priority は 1〜9 の整数にしてください`);
    if (l.checked_at) {
      const t = Date.parse(`${l.checked_at}T00:00:00+09:00`);
      if (Number.isNaN(t)) errors.push(`${at}: checked_at ${l.checked_at} が正しい日付ではありません`);
      else if ((now.getTime() - t) / 86400000 > staleDays) warnings.push(`${at}: リンクの確認日 ${l.checked_at} から${staleDays}日以上たっています。リンク切れ・キャンペーン終了がないか確認してください`);
    }
  });
  return { errors, warnings };
}
/** エリアマスタを確かめる */
export function validateAreas({ areas, raw, parseError }, { now = new Date() } = {}) {
  const errors = [];
  const warnings = [];
  if (parseError) return { errors: [`data/areas.json: JSONとして読めません: ${parseError}`], warnings };
  if (raw && typeof raw !== 'object') return { errors: ['data/areas.json: 中身はオブジェクトにしてください'], warnings };
  for (const [key, v] of Object.entries(areas || {})) {
    const at = `data/areas.json: ${key}`;
    const [city, ward] = key.split('/');
    const known = key === PREF || (CITY_SLUGS_LOCAL[city] && (!ward || (WARDS[city] || []).includes(ward)));
    if (!known) errors.push(`${at}: エリア名が分かりません（「${PREF}」「福岡市」「福岡市/博多区」の形で書いてください）`);
    for (const slot of Object.keys(v || {})) {
      if (!AREA_SLOTS[slot]) errors.push(`${at}.${slot}: 知らない項目です（stay＝宿、play＝遊び・体験、eat＝飲食 だけ書けます）`);
    }
    for (const [slot, types] of Object.entries(AREA_SLOTS)) {
      const l = v && v[slot];
      if (!l) continue;
      const se = checkSchema(l, SCHEMA.$defs.affiliate_link, SCHEMA, `${at}.${slot}`);
      errors.push(...se.map((m) => `data/areas.json: ${m}`));
      if (se.length) continue;
      if (!types.includes(l.type)) errors.push(`${at}.${slot}: type は ${types.map((t) => `"${t}"`).join(' か ')} にしてください`);
      const r = checkAffiliateLinks([l], `${at}.${slot}`, { now });
      errors.push(...r.errors.map((m) => m.replace(/ affiliate_links\[0\]/, '')));
      warnings.push(...r.warnings.map((m) => m.replace(/ affiliate_links\[0\]/, '')));
    }
  }
  return { errors, warnings };
}
/** エリアマスタに書ける項目と、そこに書ける type */
export const AREA_SLOTS = { stay: ['hotel'], play: ['activity', 'tour', 'ticket', 'rental', 'other'], eat: ['restaurant'] };
/** スポットが受け継ぐエリアのリンク（区 → 市町村 → 福岡県の順に、いちばん細かいエリアのものを使う） */
export function areaLinksFor(info, areas) {
  const keys = [PREF, ...placeKeys(info)].reverse();
  const pick = (slot) => {
    for (const k of keys) if (areas[k] && areas[k][slot]) return { ...areas[k][slot], area: k, slot };
    return null;
  };
  return Object.keys(AREA_SLOTS).map(pick).filter(Boolean);
}
/** 予約 box を出さない「完全に無料」のスポット（一部有料・料金の記載があるものは出す） */
export const isFullyFree = (s) => isFree(s) && !/有料|円/.test(String(s.price));
