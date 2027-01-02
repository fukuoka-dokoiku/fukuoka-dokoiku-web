// 使い方: node scripts/build.mjs [--preview]
//   --preview  下書き・予約前の特集も含めて出力する（確認用。公開には使わない）
// 環境変数:
//   BASE_PATH  公開先のパス（例: /fukuoka-dokoiku-web）。GitHub Actions が自動で渡す
//   SITE_URL   公開先のURL（例: https://xxxx.github.io/fukuoka-dokoiku-web）。OGP・サイトマップ用
//   BUILD_NOW  この日時として公開判定する（テスト用。例: 2026-12-20T00:00:00+09:00）
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, CONFIG, PHOTO_DIR, loadPosts, validateAll, visiblePosts,
  spotTags, isFree, wardOf, jstYmd, daysBetween, md, tiktokVideoId, aggregateSpots,
  placeKeys, placeOf, categoryKey, categoryOf, PREF, WARDS, CATEGORIES, CITY_SLUGS, WARD_SLUGS,
  BOOK_TYPES, STAY_TYPES, loadAreas, validateAreas, areaLinksFor, isFullyFree,
} from './lib.mjs';
import * as icon from './icons.mjs';

const preview = process.argv.includes('--preview');
const now = process.env.BUILD_NOW ? new Date(process.env.BUILD_NOW) : new Date();
const today = jstYmd(now);
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/+$/, '');
const OUT = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : path.join(ROOT, 'dist'); // テストでは別のフォルダに出す
// アクセス解析（GoatCounter・Cookie不使用）。site.config.json の goatcounter_code が空なら読み込まない。プレビューでは読み込まない
const GC = (process.env.GOATCOUNTER_CODE ?? CONFIG.goatcounter_code ?? '').trim(); // テスト用に環境変数でも指定可
if (GC && !/^[a-z0-9][a-z0-9-]{1,48}$/.test(GC)) {
  console.error(`✗ site.config.json の goatcounter_code "${GC}" が正しくありません（英小文字・数字・ハイフンのみ。URLではなくコードだけを書く）`);
  process.exit(1);
}
const analyticsTag = GC && !preview
  ? `<script data-goatcounter="https://${GC}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>`
  : '';

const entries = loadPosts();
const { errors } = validateAll(entries, { now });
const AREA_DATA = loadAreas();
errors.push(...validateAreas(AREA_DATA, { now }).errors);
if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  console.error('データにエラーがあるためビルドを中止しました（node scripts/validate.mjs で詳細を確認）');
  process.exit(1);
}
const posts = visiblePosts(entries, { now, preview });

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const url = (p) => `${BASE}${p}`;
const abs = (p) => (SITE_URL ? `${SITE_URL}${p}` : url(p));
const slugOf = (post) => post.id.slice(11);
const postPath = (post) => `/p/${slugOf(post)}/`;
const LIST_PATH = '/features/';
const SPOTS_PATH = '/spots/';
const spotPath = (id) => `/s/${id}/`;
const THEME = { date: 'デート', spot: 'おでかけ', seasonal: '季節・期間限定', other: 'その他' };
const dotDate = (iso) => jstYmd(new Date(iso)).replaceAll('-', '.');
const ymdJa = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};
const photoPath = (post, s) => `/photos/${post.id}/${s.photo}`;
// ---------- 写真の小さい版（scripts/thumbs.py が .thumbs/ に作る。無ければ元の写真だけ） ----------
const THUMB_DIR = path.join(ROOT, '.thumbs');
const THUMB_W = [360, 720];
const usedThumbs = new Set();
const THUMB_WIDTHS = fs.existsSync(path.join(THUMB_DIR, 'widths.json')) ? JSON.parse(fs.readFileSync(path.join(THUMB_DIR, 'widths.json'), 'utf8')) : {};
/** 表示される大きさ（CSS の幅）。srcset から端末に合う大きさを選ばせる */
const SIZES = {
  'toc-photo': '110px', 'rank-photo': '56px', 'related-photo': '140px', 'end-photo': '150px', 'video-photo': '140px',
  'genre-img': '96px', 'spot-tile-photo': '(min-width: 720px) 220px, 45vw', 'area-tile-img': '(min-width: 720px) 220px, 45vw',
  'spot-photo': '(min-width: 720px) 640px, 100vw', 'post-hero': '100vw', 'area-hero-img': '100vw', 'hero': '100vw',
};
/** 元の写真のパス（サイト内の /photos/... /assets/...）から srcset を作る */
function srcsetOf(sitePath, cls = '') {
  const rel = sitePath.replace(/^\//, '').replace(/\.jpg$/, '');
  const have = THUMB_W.filter((w) => fs.existsSync(path.join(THUMB_DIR, `${rel}-w${w}.jpg`)));
  if (!have.length) return '';
  have.forEach((w) => usedThumbs.add(`${rel}-w${w}.jpg`));
  const key = Object.keys(SIZES).find((k) => cls.split(/\s+/).includes(k));
  const orig = THUMB_WIDTHS[rel] || 1080;
  const set = [...have.filter((w) => w < orig).map((w) => `${url(`/t/${rel}-w${w}.jpg`)} ${w}w`), `${url(sitePath)} ${orig}w`].join(', ');
  return ` srcset="${set}" sizes="${SIZES[key] || '(min-width: 720px) 33vw, 50vw'}"`;
}
const firstPhoto = (post) => post.spots.find((s) => s.photo);
const wardsOf = (post) => [...new Set(post.spots.map((s) => placeLabel(s)))]; // 区（福岡市・北九州市）または市町村
const mapUrl = (s) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.map_query || `${s.name} 福岡`)}`;
const tiktokOf = (post) => post.sns.tiktok_url || CONFIG.tiktok_profile;
const videoIdOf = (post) => tiktokVideoId(post.sns.tiktok_url);
const videoPath = (post) => `${postPath(post)}video/`;
/** 動画の表紙（cover_photo）。なければ1番目のスポット写真 */
const coverOf = (post) => (post.cover_photo ? { photo: post.cover_photo } : firstPhoto(post));
/** 「動画を見る」のリンク先：サイト内の動画ページ（IDがあれば）／TikTok */
/** 「動画を見る」・表紙のリンク先は、TikTok URL の有無にかかわらず常にその特集の動画ページ */
const videoLink = (post) => ({ href: url(videoPath(post)), attrs: '' });
const playerSrc = (id) =>
  `https://www.tiktok.com/player/v1/${id}?autoplay=1&rel=0&description=1&music_info=1`;
const instagramOf = (post) => post.sns.instagram_url || CONFIG.instagram_profile;
const ext = 'rel="noopener" target="_blank"';
const num = (s) => `<span class="num">${esc(s)}</span>`;

/** 写真（なければ色付きの枠）。cls で大きさを決める */
/** 写真がないときのカード：ジャンルの色の地に WKD のロゴとスポット名 */
function noImg(cls, s) {
  const color = s ? GENRE_COLORS[categoryOf(s).big] || '#167da7' : '#167da7';
  return `<div class="${cls} noimg" style="--dot: ${color}" aria-hidden="true">
        <span class="noimg-logo">${icon.logo(34)}</span>${s ? `<span class="noimg-name">${esc(s.name)}</span>` : ''}<span class="noimg-note">Photo coming soon</span>
      </div>`;
}
function photo(post, s, cls, { eager = false, alt = '' } = {}) {
  if (!s || !s.photo) return noImg(cls, s && s.name ? s : null);
  return `<div class="${cls}"><img src="${url(photoPath(post, s))}"${srcsetOf(photoPath(post, s), cls)} alt="${esc(alt)}" ${eager ? '' : 'loading="lazy" '}decoding="async"></div>`;
}

// ---------- 共通パーツ ----------
/** 見出しの上の「問いかけ」（id ごとの既定。bandHead の lead で上書きできる） */
const LEADS = {
  'h-area': 'どこに行く？', 'h-genre': 'なにをする？', 'h-scene': 'いつ・どんなとき？', 'h-ending': '期間限定',
  'h-videos': 'TikTokで見る', 'h-new': '新しく公開', 'h-toc': 'どこから見る？', 'h-compare': 'どれにする？',
  'h-spots': 'くわしく見る', 'h-related': 'もっと見る', 'h-in-features': '紹介した特集', 'h-spot-videos': 'TikTokで見る',
  'h-nearby': '近くも行く？', 'h-others': 'ほかの動画も', 'h-wards': 'どの区へ行く？', 'h-filter': 'なにをする？',
  'h-area-features': '特集で探す', 'h-area-spots': 'スポットで探す', 'h-faq': 'よくある質問',
};
/** セクション見出し（全ページ共通）：丸いアイコン＋問いかけ＋丸ゴシックの見出し＋英字 */
function bandHead({ ic, label, title, id, desc = '', more = '', tag = 'h2', lead }) {
  const q = lead ?? LEADS[id] ?? '';
  return `<div class="band-head">
    <div class="band-head-main"><span class="band-icon">${ic}</span><div>${q ? `<p class="band-lead">${esc(q)}</p>` : ''}<${tag} class="band-title" id="${id}">${title}<span class="band-en">${esc(label)}</span></${tag}>${desc ? `<p class="band-desc">${desc}</p>` : ''}</div></div>
    ${more}
  </div>`;
}
/** ページ見出し（特集一覧・スポット一覧・このサイトについて・動画・404） */
function pageHead({ crumbs, label, ic, title, aside = '', lead = '' }) {
  return `<div class="page-head">
  ${crumbs ? `<nav class="breadcrumb" aria-label="現在地">${crumbs}</nav>` : ''}
  <div class="page-head-main"><span class="band-icon">${ic}</span><div class="page-head-text">${lead ? `<p class="band-lead">${esc(lead)}</p>` : ''}<h1 class="page-title">${title}<span class="band-en">${esc(label)}</span></h1></div>${aside}</div>
</div>`;
}
function brand(size, cls) {
  return `<span class="${cls}">${icon.logo(size)}<span class="brand-sub">FUKUOKA</span></span>`;
}

function header(current) {
  return `<header class="site-header">
  <a class="brand-link" href="${url('/')}" aria-label="${esc(CONFIG.site_name)} トップへ">${brand(40, 'brand')}</a>
  <nav class="header-nav" aria-label="メニュー">
    <a href="${url(LIST_PATH)}" class="header-link"${current === 'list' ? ' aria-current="page"' : ''}>特集</a>
    <a href="${url(SPOTS_PATH)}" class="header-link"${current === 'spots' ? ' aria-current="page"' : ''}>スポット</a>
    <a href="${esc(CONFIG.tiktok_profile)}" ${ext} class="icon-link" aria-label="TikTok（${esc(CONFIG.sns_name)}）">${icon.tiktok(20)}</a>
    <a href="${esc(CONFIG.instagram_profile)}" ${ext} class="icon-link" aria-label="Instagram（${esc(CONFIG.sns_name)}）">${icon.instagram(20)}</a>
  </nav>
</header>`;
}

function footer(hasPhotos, hasAd = false) {
  return `<footer class="site-footer">
  ${brand(44, 'brand brand-footer')}
  <p class="footer-text">「${esc(CONFIG.sns_name)}」で毎日、<br>福岡のおでかけ先を紹介しています</p>
  <div class="footer-sns">
    <a href="${esc(CONFIG.tiktok_profile)}" ${ext} class="sns-circle" aria-label="TikTokをフォロー">${icon.tiktok(24)}</a>
    <a href="${esc(CONFIG.instagram_profile)}" ${ext} class="sns-circle" aria-label="Instagramをフォロー">${icon.instagram(24)}</a>
  </div>
  <p class="footer-handle">${esc(CONFIG.handle)}</p>
  <p class="footer-links"><a href="${url(LIST_PATH)}">特集一覧</a><a href="${url(SPOTS_PATH)}">スポット一覧</a><a href="${url('/about/')}">このサイトについて</a><a href="${url(SAVED_PATH)}">保存したスポット</a><a href="${url(WORK_PATH)}">お仕事のご依頼</a></p>
  ${hasPhotos ? `<p class="footer-note">${esc(CONFIG.photo_notice)}。</p>` : ''}
  ${hasAd ? '<p class="footer-note">※このページには広告（アフィリエイトリンク・PR）を含みます。</p>' : ''}
  <p class="footer-copy">© ${esc(CONFIG.site_name)}</p>
</footer>`;
}

function layout({ title, description, pathName, body, current = '', ogType = 'website', ogImage = '', hasPhotos = false, noindex = false }) {
  const fullTitle = title
    ? `${title}｜${CONFIG.site_name}（${CONFIG.title_keywords}）`
    : `${CONFIG.site_name}｜${CONFIG.title_keywords}`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${ogType}">
<meta property="og:url" content="${esc(abs(pathName))}">
<meta property="og:site_name" content="${esc(CONFIG.site_name)}">
${ogImage ? `<meta property="og:image" content="${esc(abs(ogImage))}">` : ''}
<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">
<meta name="theme-color" content="#167da7">
${CONFIG.google_site_verification ? `<meta name="google-site-verification" content="${esc(CONFIG.google_site_verification)}">` : ''}
${SITE_URL ? `<link rel="canonical" href="${esc(abs(pathName))}">` : ''}
${preview || noindex ? '<meta name="robots" content="noindex">' : ''}
<link rel="icon" href="${url('/assets/logo.svg')}" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&amp;family=Nunito:wght@600;700;800&amp;family=Zen+Maru+Gothic:wght@500;700&amp;display=swap">
<link rel="stylesheet" href="${url('/assets/style.css')}">
<script src="${url('/assets/app.js')}" defer></script>
</head>
<body>
${preview ? '<div class="preview-bar">プレビュー表示（下書き・予約前の特集も表示中）</div>' : ''}
${header(current)}
<main>
${body}
</main>
${footer(hasPhotos, body.includes('data-pr="1"'))}
${analyticsTag}
</body>
</html>
`;
}

// ---------- エリア・ジャンル（トップ・エリア別ページで共通） ----------
const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
const crumbLd = (items) => jsonLd({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(p) })),
});

const AREA_PATH = '/area/';
const areaPath = (city) => `${AREA_PATH}${CITY_SLUGS[city]}/`;
const spotsQuery = (q) => `${url(SPOTS_PATH)}?${new URLSearchParams(q).toString()}`;
/** place キー（"福岡市" / "福岡市/東区"）ごとのスポット。多く紹介した順 */
function spotsIn(key) {
  return spots.filter((sp) => placeKeys(sp.info).includes(key))
    .sort((a, b) => b.appearances.length - a.appearances.length || a.info.name.localeCompare(b.info.name, 'ja'));
}
/** 紹介しているスポットが多い市町村（その他を除く・URL のあるものだけ） */
function citiesByCount() {
  const m = new Map();
  for (const sp of spots) {
    const { city } = placeOf(sp.info);
    if (city !== 'その他' && CITY_SLUGS[city]) m.set(city, (m.get(city) || 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([city, n]) => ({ city, n }));
}
const wardsOf2 = (city) => (WARDS[city] || []).map((w) => ({ ward: w, n: spotsIn(`${city}/${w}`).length })).filter((x) => x.n > 0)
  .sort((a, b) => b.n - a.n);
/** エリア・ジャンルの写真：site.config.json で決めた写真 → なければ、そのエリアでいちばん多く紹介したスポットの写真 */
function placePhoto(key, configKey = 'area_photos') {
  const fixed = (CONFIG[configKey] || {})[key];
  if (fixed && fs.existsSync(path.join(ROOT, fixed))) return url(`/${fixed}`);
  const sp = spotsIn(key).find((x) => x.photo);
  return sp ? url(photoPath(sp.photo.post, { photo: sp.photo.file })) : '';
}
function genrePhoto(big) {
  const fixed = (CONFIG.genre_photos || {})[big];
  if (fixed && fs.existsSync(path.join(ROOT, fixed))) return url(`/${fixed}`);
  const sp = spots.find((x) => x.photo && categoryOf(x.info).big === big);
  return sp ? url(photoPath(sp.photo.post, { photo: sp.photo.file })) : '';
}
const BIG_LIST = CATEGORIES.map(([big]) => big);
const genreCount = (big, pool = spots) => pool.filter((sp) => categoryOf(sp.info).big === big).length;
const genreQuery = (big, extra = {}) => spotsQuery({ ...extra, cat: (CATEGORIES.find(([b]) => b === big)?.[1] || []).map((s) => `${big}/${s}`).join(',') });
const img = (src, alt = '', cls = '', lazy = true) =>
  src ? `<img src="${src}"${srcsetOf(src.slice(BASE.length), cls)} alt="${esc(alt)}"${cls ? ` class="${cls}"` : ''}${lazy ? ' loading="lazy"' : ''} decoding="async">` : '';

/** 写真の上にラベルを重ねたエリアのカード */
function areaTile({ href, photoSrc, name, en, n, small = false }) {
  return `<a href="${href}" class="area-tile${small ? ' area-tile-s' : ''}">
      ${img(photoSrc, '', 'area-tile-img')}<span class="area-tile-shade" aria-hidden="true"></span>
      ${en ? `<span class="area-tile-en">${esc(en)}</span>` : ''}
      <span class="area-tile-label"><span class="area-tile-name">${esc(name)}</span><span class="area-tile-n">${n}</span></span>
    </a>`;
}
const GENRE_COLORS = { '自然・風景': '#1f6e5f', '歴史・文化': '#8a3f0a', '観光施設': '#167da7', 'ショッピング・グルメ': '#9c3d22', '温泉・リラックス': '#6b3f8a', 'アウトドア・体験': '#4e6b1f' };
const SCENES = [['雨の日OK', '雨の日'], ['夜遅くまでOK', '夜'], ['無料', '無料'], ['駅から近い', '駅近']];

// ---------- トップページ（案B） ----------
const CHIPS = ['無料', '夜遅くまでOK', '雨の日OK', '駅から近い'];

function endingSoon() {
  const items = [];
  for (const p of posts) {
    p.spots.forEach((s, i) => {
      if (s.end_date && s.end_date >= today) items.push({ p, s, i, days: daysBetween(today, s.end_date) });
    });
  }
  // 同じスポットが複数の特集にあれば、新しい特集の方だけ
  const seen = new Set();
  return items
    .sort((a, b) => a.days - b.days || Date.parse(b.p.publish_at) - Date.parse(a.p.publish_at))
    .filter((x) => (seen.has(x.s.spot_id) ? false : seen.add(x.s.spot_id)))
    .slice(0, 10);
}

/** トップ：エリアから探す・ジャンルから探す・シーンで探す */
function topDiscover() {
  const cities = citiesByCount();
  const fk = wardsOf2('福岡市');
  const area = `<section class="band band-blue band-full" aria-labelledby="h-area">
  ${bandHead({ ic: icon.pin(20), label: 'Area', title: 'エリアから探す', id: 'h-area' })}
  <div class="area-grid">
    ${cities.slice(0, 6).map(({ city, n }) => areaTile({ href: url(areaPath(city)), photoSrc: placePhoto(city), name: city, en: CITY_SLUGS[city], n })).join('\n    ')}
  </div>
  ${fk.length ? `<p class="sub-head">福岡市の区から</p>
  <div class="ward-chips">
    ${fk.map(({ ward, n }) => `<a href="${spotsQuery({ place: `福岡市/${ward}` })}" class="ward-chip">${esc(ward)}<span class="num">${n}</span></a>`).join('\n    ')}
  </div>` : ''}
  <p class="band-link"><a href="${url(AREA_PATH)}" class="btn-band">すべてのエリアを見る${icon.arrow(14)}</a></p>
</section>`;
  const genres = BIG_LIST.map((big) => ({ big, n: genreCount(big) })).filter((g) => g.n > 0);
  const genre = `<section class="band band-mustard band-full" aria-labelledby="h-genre">
  ${bandHead({ ic: icon.grid(20), label: 'Genre', title: 'ジャンルから探す', id: 'h-genre' })}
  <div class="genre-grid">
    ${genres.map(({ big, n }) => `<a href="${genreQuery(big)}" class="genre-item">
      <span class="genre-photo">${img(genrePhoto(big), '', 'genre-img')}</span>
      <span class="genre-name">${esc(big)}</span><span class="genre-n"><span class="num">${n}</span> spots</span>
    </a>`).join('\n    ')}
  </div>
</section>`;
  const scenes = SCENES.map(([tag, label]) => ({ tag, label, list: spots.filter((sp) => spotTags(sp.info).includes(tag)) })).filter((x) => x.list.length);
  const scene = scenes.length ? `<section class="band band-scene" aria-labelledby="h-scene">
  ${bandHead({ ic: icon.clock(20), label: 'Scene', title: 'シーンで探す', id: 'h-scene' })}
  <div class="scene-tabs" role="tablist" aria-label="シーン">
    ${scenes.map((x, i) => `<button type="button" role="tab" id="scene-tab-${i}" aria-controls="scene-panel-${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(x.label)}</button>`).join('\n    ')}
  </div>
  ${scenes.map((x, i) => `<div class="scene-panel" role="tabpanel" id="scene-panel-${i}" aria-labelledby="scene-tab-${i}"${i ? ' hidden' : ''}>
    <div class="hscroll">
      ${x.list.slice(0, 8).map((sp) => spotTile(sp)).join('\n      ')}
    </div>
    <p class="scene-more"><a href="${spotsQuery({ tag: x.tag })}">「${esc(x.tag)}」のスポットをすべて見る（${x.list.length}件）${icon.arrow(14)}</a></p>
  </div>`).join('\n  ')}
</section>` : '';
  return area + '\n\n' + genre + '\n\n' + scene;
}

function topPage() {
  const ending = endingSoon();
  const popular = (CONFIG.popular || []).map((id) => posts.find((p) => p.id === id)).filter(Boolean);
  const rankList = popular.length ? popular : posts.slice(0, 5);
  const body = `<section class="hero">
  <div class="hero-photo">
    <img src="${url('/assets/hero-fukuoka.jpg')}"${srcsetOf('/assets/hero-fukuoka.jpg', 'hero')} alt="福岡の街と博多湾を空から見た景色" width="1600" height="1067" fetchpriority="high" decoding="async">
  </div>
  <div class="hero-text">
    <p class="eyebrow eyebrow-light">Weekend in Fukuoka</p>
    <h1 class="hero-title">今週末、福岡どこいく？</h1>
    <p class="hero-sub">${esc(CONFIG.title_keywords)}</p>
  </div>
  <div class="hero-body">
    <form class="search" action="${url(LIST_PATH)}" method="get" role="search">
      <label for="q" class="visually-hidden">スポット名・エリアで探す</label>
      ${icon.search(18)}
      <input id="q" name="q" type="search" placeholder="スポット名・エリアで探す" autocomplete="off">
    </form>
    <div class="hero-chips">
      ${CHIPS.map((c) => `<a href="${url(LIST_PATH)}?tag=${encodeURIComponent(c)}" class="chip-outline">${esc(c)}</a>`).join('\n      ')}
    </div>
  </div>
</section>

${topDiscover()}

${ending.length ? `<section class="band band-sand band-ending" aria-labelledby="h-ending">
  ${bandHead({ ic: icon.clock(14), label: 'Ending soon', title: 'もうすぐ終了', id: 'h-ending', desc: '期間限定のスポットを、終了日が近い順に' })}
  <div class="hscroll">
    ${ending.map(({ p, s, i, days }) => `<a href="${url(postPath(p))}#spot-${i + 1}" class="end-card">
      <div class="end-photo-wrap">${photo(p, s, 'end-photo', { alt: '' })}<span class="badge-days">${days === 0 ? '今日まで' : `あと${num(days)}日`}</span></div>
      <p class="end-name">${esc(s.name)}</p>
      <p class="end-meta">${num(md(s.end_date))}まで ・ ${esc(s.price)}</p>
    </a>`).join('\n    ')}
  </div>
</section>` : ''}

${posts.length ? `<section class="band band-navy band-videos" aria-labelledby="h-videos">
  ${bandHead({ ic: icon.film(14), label: 'Videos', title: '動画で見る', id: 'h-videos', desc: '表紙をタップすると動画が流れます', more: `<a href="${esc(CONFIG.tiktok_profile)}" ${ext} class="band-more">${icon.tiktok(14)}もっと見る</a>` })}
  <div class="hscroll">
    ${posts.slice(0, 6).map((p) => { const v = videoLink(p); return `<a href="${v.href}"${v.attrs} class="video-card" aria-label="${esc(p.title)}の動画を見る">
      <div class="video-photo-wrap">${photo(p, coverOf(p), 'video-photo')}<span class="play">${icon.play(14)}</span></div>
      <p class="video-title">${esc(p.title)}</p>
    </a>`; }).join('\n    ')}
  </div>
</section>` : ''}

<section class="band band-mint band-new band-full" aria-labelledby="h-new">
  ${bandHead({ ic: icon.sparkle(14), label: popular.length ? 'Popular' : 'New', title: popular.length ? 'よく見られている特集' : '新着の特集', id: 'h-new', desc: popular.length ? 'いま読まれている特集' : '新しく公開した特集' })}
  ${rankList.length ? `<ol class="rank-list">
    ${rankList.map((p, i) => `<li><a href="${url(postPath(p))}" class="rank-item">
      ${popular.length ? `<span class="rank-num">${i + 1}</span>` : ''}
      ${photo(p, firstPhoto(p), 'rank-photo')}
      <span class="rank-body"><span class="rank-title">${esc(p.title)}</span><span class="rank-meta">${esc(THEME[p.theme])} ・ ${num(dotDate(p.publish_at))}</span></span>
    </a></li>`).join('\n    ')}
  </ol>
  <p class="band-link"><a href="${url(LIST_PATH)}" class="btn-band">特集一覧を見る${icon.arrow(14)}</a></p>` : '<p class="empty">特集はまもなく公開します。TikTok・Instagramをフォローしてお待ちください。</p>'}
</section>`;
  const og = posts[0] && firstPhoto(posts[0]);
  const ld = jsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: CONFIG.site_name, alternateName: CONFIG.sns_name, url: abs('/'), inLanguage: 'ja' },
      { '@type': 'Organization', name: CONFIG.site_name, url: abs('/'), logo: abs('/assets/logo.svg'), sameAs: [CONFIG.tiktok_profile, CONFIG.instagram_profile] },
    ],
  });
  return layout({
    title: '', description: CONFIG.description, pathName: '/', body: body + ld,
    ogImage: og ? photoPath(posts[0], og) : '', hasPhotos: false, // トップには「写真はイメージです」を出さない（運用者の指示）
  });
}

// ---------- 特集一覧 ----------
function postTags(p) {
  const tags = [];
  if (p.spots.some(isFree)) tags.push('無料あり');
  const ends = p.spots.map((s) => s.end_date).filter((d) => d && d >= today).sort();
  if (ends.length) tags.push(`〜${md(ends[ends.length - 1])}`);
  return tags;
}

// ---------- 絞り込みパネル（エリア：県→市町村→区、ジャンル：大分類→小分類） ----------
/** items: [{ places: string[], cats: string[] }]。件数は最初の表示用（ほかの条件に合わせた件数は app.js が数え直す） */
function filterPanel(items, unit) {
  const countPlace = (k) => items.filter((it) => it.places.includes(k)).length;
  const countCat = (k) => items.filter((it) => it.cats.includes(k)).length;
  const cities = [...new Set(items.flatMap((it) => it.places.filter((k) => !k.includes('/'))))]
    .sort((a, b) => (WARDS[b] ? 1 : 0) - (WARDS[a] ? 1 : 0) || (a === 'その他') - (b === 'その他') || countPlace(b) - countPlace(a) || a.localeCompare(b, 'ja'));
  const cnt = (n, key, kind) => `<span class="fp-count" data-count-${kind}="${esc(key)}">${n}</span>`;
  const placeBtn = (key, label, n) =>
    `<button type="button" class="fp-place" data-place="${esc(key)}" aria-pressed="false">${esc(label)}${cnt(n, key, 'place')}</button>`;
  const cityItems = cities.map((c) => {
    const wards = (WARDS[c] || []).filter((w) => countPlace(`${c}/${w}`) > 0);
    if (!wards.length) return `<li>${placeBtn(c, c, countPlace(c))}</li>`;
    return `<li class="fp-has-sub">
          <div class="fp-row">${placeBtn(c, c, countPlace(c))}<button type="button" class="fp-toggle" aria-expanded="false" aria-label="${esc(c)}の区を表示">${icon.chevron(14)}</button></div>
          <ul class="fp-sub" hidden>
            ${wards.map((w) => `<li>${placeBtn(`${c}/${w}`, w, countPlace(`${c}/${w}`))}</li>`).join('\n            ')}
          </ul>
        </li>`;
  });
  const groups = CATEGORIES.concat([['その他', ['その他']]]).map(([big, smalls]) => {
    const present = smalls.filter((sm) => countCat(`${big}/${sm}`) > 0);
    if (!present.length) return '';
    const total = items.filter((it) => it.cats.some((k) => k.startsWith(`${big}/`))).length;
    return `<div class="fp-group">
        <label class="fp-big"><input type="checkbox" data-cat-big="${esc(big)}">${esc(big)}<span class="fp-count" data-count-big="${esc(big)}">${total}</span></label>
        <div class="fp-smalls">
          ${present.map((sm) => `<label class="fp-small"><input type="checkbox" data-cat="${esc(`${big}/${sm}`)}">${esc(sm)}${cnt(countCat(`${big}/${sm}`), `${big}/${sm}`, 'cat')}</label>`).join('\n          ')}
        </div>
      </div>`;
  }).join('\n      ');
  return `<details class="fpanel" id="fpanel">
  <summary class="fp-summary"><span class="fp-summary-main">${icon.search(15)}エリア・ジャンルで絞り込む</span><span class="fp-chosen" id="fp-chosen"></span>${icon.chevron(14)}</summary>
  <div class="fp-body">
    <section class="fp-sec" aria-label="エリア">
      <p class="fp-title">エリア<span class="fp-hint">県 → 市町村 → 区の順に選べます（数字は${esc(unit)}の数）</span></p>
      <ul class="fp-tree">
        <li>${placeBtn('', `${PREF}すべて`, items.length).replace('aria-pressed="false"', 'aria-pressed="true"')}
          <ul class="fp-cities">
        ${cityItems.join('\n        ')}
          </ul>
        </li>
      </ul>
    </section>
    <section class="fp-sec" aria-label="ジャンル">
      <p class="fp-title">ジャンル<span class="fp-hint">複数選べます</span></p>
      ${groups}
    </section>
    <div class="fp-actions"><button type="button" class="fp-clear" id="fp-clear">条件をクリア</button><button type="button" class="fp-close" id="fp-close">結果を見る（<span id="fp-result">${items.length}</span>${esc(unit)}）</button></div>
  </div>
</details>`;
}
const postFilterKeys = (p) => ({
  places: [...new Set(p.spots.flatMap(placeKeys))],
  cats: [...new Set(p.spots.map(categoryKey))],
});
/** カードの短い場所表示（市町村、福岡市・北九州市は区） */
const placeLabel = (s) => { const { city, ward } = placeOf(s); return ward || (city === 'その他' ? String(s.area).replace(/^福岡県/, '') : city); };

function listPage() {
  const themes = Object.keys(THEME).filter((t) => posts.some((p) => p.theme === t));
  const cards = posts.map((p) => {
    const keys = postFilterKeys(p);
    const places = [...new Set(p.spots.map(placeLabel))];
    const tagSet = [...new Set(p.spots.flatMap(spotTags))];
    const text = [p.title, p.lead, ...p.spots.flatMap((s) => [s.name, s.area, s.genre])].join(' ').toLowerCase();
    return `<li class="card" data-theme="${p.theme}" data-places="${esc(keys.places.join('|'))}" data-cats="${esc(keys.cats.join('|'))}" data-tags="${esc(tagSet.join('|'))}" data-text="${esc(text)}">
      <a href="${url(postPath(p))}" class="card-link">
        <div class="card-photo-wrap">${photo(p, coverOf(p), 'card-photo')}<span class="card-theme">${esc(THEME[p.theme])}</span></div>
        <div class="card-body">
          <p class="card-title">${esc(p.title)}</p>
          <p class="card-meta">${num(md(jstYmd(new Date(p.publish_at))))} ・ ${esc(places.slice(0, 3).join('／'))}${places.length > 3 ? 'ほか' : ''}</p>
          <p class="card-tags">${postTags(p).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</p>
        </div>
      </a>
    </li>`;
  });
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>特集一覧</span>`,
    ic: icon.book(14), label: 'Features', title: '特集一覧',
    aside: `<span class="count"><span class="num count-num" id="result-count">${posts.length}</span>件</span>`,
  })}

<section class="filters" aria-label="絞り込み">
  <div class="tabs" role="group" aria-label="テーマ">
    <button type="button" class="tab" data-theme="" aria-pressed="true">すべて</button>
    ${themes.map((t) => `<button type="button" class="tab" data-theme="${t}" aria-pressed="false">${esc(THEME[t])}</button>`).join('\n    ')}
  </div>
  <div class="filter-row">
    <label class="check"><input type="checkbox" id="free">無料あり</label>
    <div class="view-toggle" role="group" aria-label="表示切替">
      <button type="button" data-view="tile" aria-pressed="true" aria-label="タイル表示">${icon.grid(16)}</button>
      <button type="button" data-view="list" aria-pressed="false" aria-label="リスト表示">${icon.list(16)}</button>
    </div>
  </div>
  ${filterPanel(posts.map(postFilterKeys), '件')}
  <p class="active-filter" id="active-filter" hidden></p>
</section>

<section class="cards-sec">
  ${posts.length ? `<ul class="cards cards-tile" id="cards">
    ${cards.join('\n    ')}
  </ul>
  <p class="empty" id="no-result" hidden>条件に合う特集がありません。条件を変えてお試しください。</p>
  <nav class="pager" id="pager" aria-label="ページ" hidden></nav>` : '<p class="empty">特集はまもなく公開します。</p>'}
</section>`;
  return layout({
    title: '特集一覧', description: `${CONFIG.site_name}の特集一覧。${CONFIG.description}`, pathName: LIST_PATH,
    body, current: 'list', hasPhotos: posts.some(firstPhoto),
  });
}

// ---------- 特集ページ（案A） ----------
function related(post) {
  const others = posts.filter((p) => p.id !== post.id);
  const out = [];
  const sameTheme = others.find((p) => p.theme === post.theme);
  if (sameTheme) out.push({ p: sameTheme, why: '同じテーマの特集' });
  const wards = new Set(wardsOf(post));
  const sameArea = others.find((p) => !out.some((o) => o.p.id === p.id) && wardsOf(p).some((w) => wards.has(w)));
  if (sameArea) out.push({ p: sameArea, why: '同じエリアの特集' });
  for (const p of others) if (out.length < 2 && !out.some((o) => o.p.id === p.id)) out.push({ p, why: '新着の特集' });
  return out;
}

function spotCard(post, s, i, info = s) {
  const labels = spotTags(s).map((t) => `<span class="label${t === '無料' ? ' label-free' : ''}">${esc(t)}</span>`);
  if (s.end_date && s.end_date >= today) labels.push(`<span class="label label-end">${num(md(s.end_date))}まで</span>`);
  const more = [
    ['定休日', esc(s.closed)],
    s.access && ['アクセス', esc(s.access)],
    s.address && ['住所', esc(s.address)],
  ].filter(Boolean);
  return `<article class="spot" id="spot-${i + 1}">
  <a href="${url(spotPath(s.spot_id))}" class="spot-photo-link" tabindex="-1" aria-hidden="true">${photo(post, s, 'spot-photo', { alt: '' })}<span class="spot-photo-num">${i + 1}</span></a>
  <div class="spot-body">
    <h3 class="spot-name"><a href="${url(spotPath(s.spot_id))}">${esc(s.name)}</a></h3>
    <p class="spot-area">${icon.pin(12)}${esc(placeLabel(s))} ・ ${esc(s.genre)}</p>
    ${labels.length ? `<div class="labels">${labels.join('')}</div>` : ''}
    <p class="spot-point">${esc(s.point)}</p>
    <dl class="spot-info spot-info-key">
      <div><dt>料金目安</dt><dd${isFree(s) ? ' class="free"' : ''}>${esc(s.price)}</dd></div>
      <div><dt>営業時間</dt><dd>${esc(s.hours)}</dd></div>
    </dl>
    <details class="spot-more-info">
      <summary>定休日・アクセスなど</summary>
      <dl class="spot-info">
        ${more.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('\n        ')}
      </dl>
      ${s.note ? `<p class="spot-note">※${esc(s.note)}</p>` : ''}
      <p class="checked">情報確認日：${ymdJa(s.checked_at)}</p>
    </details>
    <div class="spot-links">
      <a href="${esc(mapUrl(s))}" ${ext} class="btn-outline">${icon.pin(15)}地図</a>
      ${s.official_url ? `<a href="${esc(s.official_url)}" ${ext} class="btn-outline">公式サイト</a>` : ''}
      <a href="${url(spotPath(s.spot_id))}" class="btn-outline">詳しく${icon.arrow(13)}</a>
    </div>
    ${miniCta(info, s.spot_id)}
  </div>
</article>`;
}

// ---------- アフィリエイト（予約・チケット・宿・飲食）。リンクが無ければ何も出さない ----------
const AREAS = AREA_DATA.areas;
// PR 表記と rel はビルドで必ず付ける（データ側では書かない）
const AFF_ATTRS = 'target="_blank" rel="sponsored nofollow noopener"';
const PR_BAR = '<p class="pr-bar" data-pr="1">PR｜このページにはアフィリエイト広告が含まれています</p>';
const AFF_TYPE = { ticket: 'チケット', activity: '体験', tour: 'ツアー', rental: 'レンタル', other: '予約', hotel: '泊まる', restaurant: '食べる' };
const prio = (l) => (Number.isInteger(l.priority) ? l.priority : 5);
const byPrio = (ls) => ls.map((l, i) => ({ l, i })).sort((a, b) => prio(a.l) - prio(b.l) || a.i - b.i).map((x) => x.l);
/** スポットのリンクを { book: 予約・チケット, stay: 泊まる・食べる（スポットのもの＋エリアから受け継ぐもの） } に分ける */
function affOf(info) {
  const all = (info.affiliate_links || []).filter((l) => l && /^https:\/\//.test(l.url || ''));
  const book = isFullyFree(info) ? [] : byPrio(all.filter((l) => BOOK_TYPES.includes(l.type)));
  const seen = new Set();
  const stay = [...byPrio(all.filter((l) => STAY_TYPES.includes(l.type))), ...areaLinksFor(info, AREAS)]   // エリアの宿・遊び・飲食
    .filter((l) => /^https:\/\//.test(l.url || '') && !seen.has(l.url) && seen.add(l.url));
  return { book, stay };
}
function affButton(l, cls, spotId = '') {
  return `<a href="${esc(l.url)}" ${AFF_ATTRS} class="${cls}" data-aff="${esc(`${spotId || l.area || ''}/${l.provider}/${l.type}`)}"><span class="aff-label">${esc(l.label)}</span><span class="aff-provider">${esc(l.provider)}${icon.external(12)}</span></a>`;
}
/** 写真の直下の予約ボタン（最大2つ）。スポットの予約リンク → エリアの宿 → エリアの遊び・体験 の順。文言は行動が分かる動詞にそろえる */
const CTA_VERB = { ticket: 'チケットを予約する', activity: '体験を予約する', tour: 'ツアーを予約する', rental: 'レンタルを予約する', other: '予約する', hotel: '近くの宿を予約する', restaurant: 'お店を予約する' };
const CTA_PLAY_VERB = '遊び・体験を予約する';
function photoCta(info, spotId) {
  const { book, stay } = affOf(info);
  const pick = [];
  if (book[0]) pick.push({ l: book[0], text: CTA_VERB[book[0].type] });
  const hotel = stay.find((l) => l.type === 'hotel');
  if (hotel) pick.push({ l: hotel, text: CTA_VERB.hotel });
  const play = stay.find((l) => l.slot === 'play' || BOOK_TYPES.includes(l.type));
  if (play && pick.length < 2) pick.push({ l: play, text: CTA_PLAY_VERB });
  if (!pick.length) return '';
  return `<div class="photo-cta" data-pr="1">
      ${pick.slice(0, 2).map(({ l, text }, i) => `<a href="${esc(l.url)}" ${AFF_ATTRS} class="photo-cta-btn${i ? ' photo-cta-btn-2' : ''}" data-aff="${esc(`${spotId}/${l.provider}/${l.type}/photo`)}"><span class="pr-badge">PR</span><span class="photo-cta-text">${esc(text)}</span><span class="photo-cta-provider">${esc(l.provider)}${icon.external(12)}</span></a>`).join('\n      ')}
    </div>`;
}
/** 予約・チケットの box（料金・営業時間の表の直下）。主ボタン1つを大きく、ほかは副ボタン */
function bookBox(info, spotId) {
  const { book } = affOf(info);
  if (!book.length) return '';
  const [main, ...rest] = book;
  return `<section class="aff-box aff-book" data-pr="1" aria-label="予約・チケット（広告）">
      <p class="aff-head"><span class="pr-badge">PR</span>予約・チケット</p>
      ${affButton(main, 'aff-btn aff-btn-main', spotId)}
      ${main.note ? `<p class="aff-note">${esc(main.note)}</p>` : ''}
      ${rest.length ? `<div class="aff-sub">${rest.map((l) => affButton(l, 'aff-btn aff-btn-sub', spotId)).join('')}</div>` : ''}
      <p class="aff-disclaimer">外部の予約サイトに移動します。料金・空き状況はリンク先でご確認ください。</p>
    </section>`;
}
/** 近くで泊まる・食べる（ページ下部）。スポットの宿・飲食リンクと、エリアマスタから受け継いだリンク */
const KIND_OF = (l) => (l.type === 'hotel' ? 'stay' : l.type === 'restaurant' ? 'eat' : 'play');
const KIND_LABEL = { stay: '泊まる', play: '遊ぶ', eat: '食べる' };
function stayBox(info, spotId) {
  const order = ['stay', 'play', 'eat'];
  const stay = affOf(info).stay.map((l, i) => ({ l, i, k: KIND_OF(l) }))
    .sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k) || a.i - b.i);
  if (!stay.length) return '';
  const title = `近くで${order.filter((k) => stay.some((x) => x.k === k)).map((k) => KIND_LABEL[k]).join('・')}`;
  return `<section class="sec" aria-labelledby="h-stay">
  <div class="aff-box aff-stay" data-pr="1">
    <p class="aff-head"><span class="pr-badge">PR</span><span id="h-stay">${title}</span></p>
    <div class="aff-stay-list">
      ${stay.map(({ l, k }) => `<div class="aff-stay-item"><span class="aff-kind aff-kind-${k}">${KIND_LABEL[k]}</span>${affButton(l, 'aff-btn aff-btn-sub', spotId)}${l.note ? `<p class="aff-note">${esc(l.note)}</p>` : ''}</div>`).join('\n      ')}
    </div>
    <p class="aff-disclaimer">外部の予約サイトに移動します。</p>
  </div>
</section>`;
}
/** 特集の各スポット詳細の末尾に置く小さな予約ボタン */
function miniCta(info, spotId) {
  const { book } = affOf(info);
  if (!book.length) return '';
  return `<div class="aff-mini" data-pr="1"><span class="pr-badge">PR</span>${affButton(book[0], 'aff-btn aff-btn-mini', spotId)}</div>`;
}
/** スポットの詳細（ラベル・ポイント・料金などの表・地図／公式サイト・確認日）。特集ページとスポットページで共通 */
function spotDetails(s) {
  const labels = spotTags(s).map((t) => `<span class="label${t === '無料' ? ' label-free' : ''}">${esc(t)}</span>`);
  if (s.end_date && s.end_date >= today) labels.push(`<span class="label label-end">${num(md(s.end_date))}まで</span>`);
  const rows = [
    ['料金目安', esc(s.price)],
    ['営業時間', esc(s.hours)],
    ['定休日', esc(s.closed)],
    s.access && ['アクセス', esc(s.access)],
    s.address && ['住所', esc(s.address)],
  ].filter(Boolean);
  return `${labels.length ? `<div class="labels">${labels.join('')}</div>` : ''}
    <p class="spot-point">${esc(s.point)}</p>
    <dl class="spot-info">
      ${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('\n      ')}
    </dl>
    ${bookBox(s, s.spot_id)}
    ${s.note ? `<p class="spot-note">※${esc(s.note)}</p>` : ''}
    <div class="spot-links">
      <a href="${esc(mapUrl(s))}" ${ext} class="btn-outline">${icon.pin(15)}地図で開く</a>
      ${s.official_url ? `<a href="${esc(s.official_url)}" ${ext} class="btn-outline">公式サイト</a>` : ''}
    </div>
    <p class="checked">情報確認日：${ymdJa(s.checked_at)}</p>`;
}

function postPage(post) {
  const hero = firstPhoto(post);
  const checked = [...new Set(post.spots.map((s) => s.checked_at))].sort();
  const checkedText = checked.length > 1 ? `${md(checked[0])}–${md(checked[checked.length - 1])}` : md(checked[0]);
  const description = post.lead || `${post.title}。${wardsOf(post).join('・')}のスポットの料金目安・営業時間・定休日・地図をまとめました。`;
  const isDraftView = post.status === 'draft' || Date.parse(post.publish_at) > now.getTime();
  const rel = related(post);
  const answerUrl = esc(tiktokOf(post));
  const spotIndex = new Map(spots.map((sp) => [sp.id, sp]));
  const infoOf = (s) => (spotIndex.get(s.spot_id) || { info: s }).info;   // 別の特集で登録したリンクも使う
  const bookable = post.spots.map((s, i) => ({ s, i, book: affOf(infoOf(s)).book })).filter((x) => x.book.length);
  const body = `${photo(post, hero, 'post-hero', { eager: true, alt: '' })}
<section class="post-card">
  ${isDraftView ? `<p class="draft-flag">未公開（status: ${esc(post.status)} / 公開予定 ${esc(post.publish_at)}）</p>` : ''}
  <nav class="breadcrumb" aria-label="現在地"><a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><a href="${url(LIST_PATH)}?theme=${post.theme}">${esc(THEME[post.theme])}</a></nav>
  <h1 class="post-title">${esc(post.title)}</h1>
  ${bookable.length ? PR_BAR : ''}
  ${post.lead ? `<p class="post-lead">${esc(post.lead)}</p>` : ''}
  <p class="post-meta">${num(dotDate(post.publish_at))} 公開 ・ ${post.spots.length}スポット ・ 情報確認 ${num(checkedText)}</p>
  <div class="post-actions">
    <a href="${videoLink(post).href}"${videoLink(post).attrs} class="btn-primary">${icon.tiktok(18)}動画を見る</a>
    <a href="${esc(instagramOf(post))}" ${ext} class="btn-circle" aria-label="Instagramで見る">${icon.instagram(20)}</a>
    <button type="button" class="btn-circle" data-share aria-label="このページを共有">${icon.share(18)}</button>
  </div>
  <p class="share-done" role="status" hidden>URLをコピーしました</p>
</section>

<section class="band band-blue band-toc" aria-labelledby="h-toc">
  ${bandHead({ ic: icon.toc(14), label: 'Contents', title: '目次', id: 'h-toc', desc: 'タップすると各スポットの詳細へ移動します' })}
  <div class="hscroll toc">
    ${post.spots.map((s, i) => `<a href="#spot-${i + 1}" class="toc-item">
      <div class="toc-photo-wrap">${photo(post, s, 'toc-photo')}<span class="toc-num">${i + 1}</span></div>
      <span class="toc-name">${esc(s.name)}</span>
    </a>`).join('\n    ')}
  </div>
</section>

<section class="band band-sand band-full" aria-labelledby="h-compare">
  ${bandHead({ ic: icon.scale(14), label: 'Compare', title: `${post.spots.length}スポットを比べる`, id: 'h-compare', desc: '料金・何時まで・終了日をひと目で' })}
  <ol class="compare-list">
    ${post.spots.map((s, i) => `<li><a href="#spot-${i + 1}" class="compare-row">
      <span class="compare-num">${i + 1}</span>
      <span class="compare-main"><span class="compare-name">${esc(s.name)}</span><span class="compare-area">${esc(placeLabel(s))}${affOf(infoOf(s)).book.length ? '<span class="badge-book">予約可</span>' : ''}</span></span>
      <span class="compare-side"><span class="compare-price${isFree(s) ? ' free' : ''}">${esc(s.price)}</span>${s.close_time || s.end_date ? `<span class="compare-time">${s.close_time ? `${num(s.close_time)}まで` : ''}${s.close_time && s.end_date ? ' ・ ' : ''}${s.end_date ? `${num(md(s.end_date))}終了` : ''}</span>` : ''}</span>
    </a></li>`).join('\n    ')}
  </ol>
</section>

<section class="band band-cream band-full" aria-labelledby="h-spots">
  ${bandHead({ ic: icon.spot(14), label: 'Spots', title: 'スポット詳細', id: 'h-spots', desc: '料金・営業時間・定休日・地図' })}
  <nav class="spot-nav" aria-label="スポットの番号">
    ${post.spots.map((s, i) => `<a href="#spot-${i + 1}" data-spot-nav="${i + 1}"><span class="num">${i + 1}</span>${esc(s.name.length > 7 ? `${s.name.slice(0, 7)}…` : s.name)}</a>`).join('\n    ')}
  </nav>
  <div class="spots">
  ${post.spots.map((s, i) => spotCard(post, s, i, infoOf(s))).join('\n  ')}
  </div>
</section>

${bookable.length ? `<section class="sec" aria-labelledby="h-book-sum">
  <div class="aff-box aff-summary" data-pr="1">
    <p class="aff-head"><span class="pr-badge">PR</span><span id="h-book-sum">この特集で予約できるスポット</span></p>
    <ul class="aff-sum-list">
      ${bookable.map(({ s, i, book }) => `<li><span class="aff-sum-num">${i + 1}</span><span class="aff-sum-name">${esc(s.name)}</span>${affButton(book[0], 'aff-btn aff-btn-mini', s.spot_id)}</li>`).join('\n      ')}
    </ul>
    <p class="aff-disclaimer">外部の予約サイトに移動します。料金・空き状況はリンク先でご確認ください。</p>
  </div>
</section>` : ''}

${post.question ? `<section class="band band-navy band-full question" aria-labelledby="h-question">
  ${bandHead({ ic: icon.chat(14), label: 'Question', title: esc(post.question), id: 'h-question', desc: 'あなたはどっち？' })}
  <div class="question-options">
    ${(post.question_options || ['コメントで答える']).map((o) => `<a href="${answerUrl}" ${ext} class="option">${esc(o)}</a>`).join('\n    ')}
  </div>
  <p class="question-note">押すとTikTokの投稿が開きます。コメントで教えてね</p>
</section>` : ''}

${rel.length ? `<section class="band band-mint band-full" aria-labelledby="h-related">
  ${bandHead({ ic: icon.book(14), label: 'More', title: 'あわせて見たい特集', id: 'h-related', desc: '同じテーマ・同じエリアの特集' })}
  <div class="related">
    ${rel.map(({ p, why }) => `<a href="${url(postPath(p))}" class="related-item">${photo(p, firstPhoto(p), 'related-photo')}<span class="related-why">${why}</span><span class="related-title">${esc(p.title)}</span></a>`).join('\n    ')}
  </div>
</section>` : ''}

<section class="sec notes">
  <p class="notes-label">${icon.info(13)}ご利用にあたって</p>
  ${hero ? `<p>${esc(CONFIG.photo_notice)}。実際の様子とは異なる場合があります。</p>` : ''}
  <p>掲載情報は各スポットの情報確認日時点のものです。料金・営業時間・定休日は変更されることがあるため、お出かけ前に公式サイト等で最新情報をご確認ください。</p>
</section>
${crumbLd([['トップ', '/'], ['特集', LIST_PATH], [post.title, postPath(post)]])}
${jsonLd({
    '@context': 'https://schema.org', '@type': 'ItemList', name: post.title, numberOfItems: post.spots.length,
    itemListElement: post.spots.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.name, url: abs(spotPath(s.spot_id)) })),
  })}`;
  return layout({
    title: post.title, description, pathName: postPath(post), body, ogType: 'article',
    ogImage: hero ? photoPath(post, hero) : '',
  });
}

// ---------- スポット個別ページ・スポット一覧 ----------
const spots = aggregateSpots(posts);
/** スポットの写真。写真がないときは、ジャンルの色の地に WKD のロゴとスポット名を置いたカード（灰色の空箱にしない） */
const spotPhoto = (sp, cls, opts) => (sp.photo ? photo(sp.photo.post, { photo: sp.photo.file }, cls, opts) : noImg(cls, sp.info));

function spotPage(sp) {
  const s = sp.info;
  const ward = placeLabel(s);
  const nearKey = placeKeys(s).at(-1);
  const nearby = spots.filter((o) => o.id !== sp.id && placeKeys(o.info).includes(nearKey)).slice(0, 8);
  const videos = [...new Map(sp.appearances.map((a) => [a.post.id, a.post])).values()];
  const myCat = categoryKey(s);
  const sameGenre = spots.filter((o) => o.id !== sp.id && categoryKey(o.info) === myCat && !nearby.includes(o))
    .sort((a, b) => Number(!!b.photo) - Number(!!a.photo)).slice(0, 8);
  const imgPath = sp.photo ? photoPath(sp.photo.post, { photo: sp.photo.file }) : '';
  const description = `${s.name}（${s.area}）の料金目安・営業時間・定休日・地図。${s.point}。${CONFIG.site_name}で紹介した福岡のおでかけスポットです。`;
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><a href="${url(SPOTS_PATH)}">スポット一覧</a><span aria-hidden="true">›</span><span>${esc(s.name)}</span>`,
    ic: icon.spot(14), label: 'Spot', title: esc(s.name),
  })}
${affOf(s).book.length || affOf(s).stay.length ? PR_BAR : ''}
<p class="spot-page-area">${icon.pin(13)}${esc(s.area)} ・ ${esc(s.genre)}</p>
<section class="sec spot-page">
  <article class="spot spot-single">
    ${spotPhoto(sp, 'spot-photo', { eager: true, alt: `${s.name}のイメージ写真` })}
    ${photoCta(s, sp.id)}
    <div class="spot-actions">
      ${saveButton(sp, 'btn-action')}
      <button type="button" class="btn-action" data-share>${icon.share(18)}<span>共有</span></button>
      <a href="${esc(mapUrl(s))}" ${ext} class="btn-action">${icon.pin(18)}<span>地図アプリ</span></a>
    </div>
    <p class="share-done" role="status" hidden>URLをコピーしました</p>
    <div class="spot-body">
      ${spotDetails(s)}
    </div>
  </article>
  <div class="map-box">
    <iframe src="${esc(`https://maps.google.com/maps?q=${encodeURIComponent(s.map_query || s.name)}&output=embed&hl=ja`)}" title="${esc(s.name)}の地図" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>
  </div>
</section>

<section class="band band-mint band-full" aria-labelledby="h-in-features">
  ${bandHead({ ic: icon.book(14), label: 'Features', title: 'このスポットが登場する特集', id: 'h-in-features', desc: `${sp.appearances.length}件の特集で紹介しています` })}
  <ul class="appear-list">
    ${sp.appearances.map((a) => `<li><a href="${url(postPath(a.post))}#spot-${a.index + 1}" class="rank-item">
      ${photo(a.post, coverOf(a.post), 'rank-photo appear-photo')}
      <span class="rank-body"><span class="rank-title">${esc(a.post.title)}</span><span class="rank-meta">${a.index + 1}番目で紹介 ・ ${num(dotDate(a.post.publish_at))}</span></span>
    </a></li>`).join('\n    ')}
  </ul>
</section>

<section class="band band-navy" aria-labelledby="h-spot-videos">
  ${bandHead({ ic: icon.film(14), label: 'Videos', title: '動画で見る', id: 'h-spot-videos', desc: 'このスポットを紹介した動画' })}
  <div class="hscroll">
    ${videos.map((p) => `<a href="${url(videoPath(p))}" class="video-card" aria-label="${esc(p.title)}の動画を見る">
      <div class="video-photo-wrap">${photo(p, coverOf(p), 'video-photo')}<span class="play">${icon.play(14)}</span></div>
      <p class="video-title">${esc(p.title)}</p>
    </a>`).join('\n    ')}
  </div>
</section>

${sameGenre.length ? `<section class="band band-mustard" aria-labelledby="h-same-genre">
  ${bandHead({ ic: icon.grid(14), label: 'Same genre', title: `ほかの「${esc(categoryOf(s).small || categoryOf(s).big)}」`, id: 'h-same-genre', lead: '似たところも行く？' })}
  <div class="hscroll">
    ${sameGenre.map((o) => spotTile(o)).join('\n    ')}
  </div>
</section>` : ''}

${nearby.length ? `<section class="band band-blue" aria-labelledby="h-nearby">
  ${bandHead({ ic: icon.pin(14), label: 'Nearby', title: `${esc(ward)}のほかのスポット`, id: 'h-nearby' })}
  <div class="hscroll">
    ${nearby.map((o) => spotTile(o)).join('\n    ')}
  </div>
</section>` : ''}

${stayBox(s, sp.id)}

<section class="sec notes">
  <p class="notes-label">${icon.info(13)}ご利用にあたって</p>
  ${sp.photo ? `<p>${esc(CONFIG.photo_notice)}。実際の様子とは異なる場合があります。</p>` : ''}
  <p>掲載情報は情報確認日時点のものです（複数の特集で紹介したスポットは、確認日がいちばん新しい情報を表示しています）。料金・営業時間・定休日は変更されることがあるため、お出かけ前に公式サイト等で最新情報をご確認ください。</p>
</section>
${crumbLd([['トップ', '/'], ['スポット一覧', SPOTS_PATH], [s.name, spotPath(sp.id)]])}
${jsonLd({
    '@context': 'https://schema.org', '@type': 'TouristAttraction', name: s.name, description: s.point, url: abs(spotPath(sp.id)),
    ...(imgPath ? { image: abs(imgPath) } : {}),
    address: { '@type': 'PostalAddress', addressRegion: '福岡県', addressLocality: String(s.area).replace(/^福岡県/, ''), addressCountry: 'JP' },
    isAccessibleForFree: isFree(s),
    ...(s.official_url ? { sameAs: [s.official_url] } : {}),
  })}`;
  return layout({
    title: `${s.name} 福岡`, description, pathName: spotPath(sp.id), body,
    ogImage: sp.photo ? photoPath(sp.photo.post, { photo: sp.photo.file }) : '',
  });
}

/** 保存（ハート）ボタン。保存先はその端末のブラウザだけ（localStorage）。ログイン不要 */
function saveButton(sp, cls = 'heart') {
  const img = sp.photo ? url(photoPath(sp.photo.post, { photo: sp.photo.file })) : '';
  const data = { id: sp.id, name: sp.info.name, place: placeLabel(sp.info), url: url(spotPath(sp.id)), img };
  return `<button type="button" class="${cls}" data-save='${esc(JSON.stringify(data))}' aria-pressed="false" aria-label="${esc(sp.info.name)}を保存">${icon.heart(18)}${cls === 'heart' ? '' : '<span data-save-label>保存</span>'}</button>`;
}
/** スポットの小さなカード（一覧・近くのスポットで共通） */
function spotTile(sp) {
  const s = sp.info;
  const big = categoryOf(s).big;
  return `<div class="spot-tile-wrap"><a href="${url(spotPath(sp.id))}" class="spot-tile">
      <span class="spot-tile-photo-wrap">${spotPhoto(sp, 'spot-tile-photo', { alt: '' })}<span class="spot-tile-cat" style="--dot: ${GENRE_COLORS[big] || '#5c6166'}">${esc(categoryOf(s).small || big)}</span></span>
      <span class="spot-tile-name">${esc(s.name)}</span>
      <span class="spot-tile-meta">${icon.pin(12)}${esc(placeLabel(s))}</span>
      <span class="spot-tile-price${isFree(s) ? ' is-free' : ''}">${esc(s.price)}</span>
    </a>${saveButton(sp)}</div>`;
}

function spotsPage() {
  const latest = (sp) => Math.max(...sp.appearances.map((a) => Date.parse(a.post.publish_at)));
  const TAGS = ['無料', '雨の日OK', '駅から近い', '夜遅くまでOK', '屋内', '屋外'];
  const body = `<section class="spots-head">
  <nav class="breadcrumb breadcrumb-light" aria-label="現在地"><a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>スポット一覧</span></nav>
  <p class="spots-head-en">Spots</p>
  <h1 class="spots-head-title">スポット一覧</h1>
  <p class="spots-head-sub">TikTokで紹介した福岡のおでかけ先 <span class="num">${spots.length}</span>か所</p>
  <a href="${url(SAVED_PATH)}" class="spots-saved-link">${icon.heart(15)}保存したスポット<span class="num" data-saved-count></span></a>
</section>
<section class="spots-search" aria-label="スポットを探す">
  <div class="search-card">
    <form class="search search-line" role="search" onsubmit="return false">
      <label for="spot-q" class="visually-hidden">スポット名・エリア・ジャンルで探す</label>
      ${icon.search(18)}
      <input id="spot-q" type="search" placeholder="スポット名・キーワードで探す" autocomplete="off">
    </form>
    <div class="search-btns">
      <button type="button" class="search-btn" data-open="area" aria-controls="fpanel">${icon.pin(18)}<span>エリア</span></button>
      <button type="button" class="search-btn" data-open="genre" aria-controls="fpanel">${icon.grid(18)}<span>ジャンル</span></button>
      <button type="button" class="search-btn" data-open="tags" aria-controls="spot-tags" aria-expanded="false">${icon.list(18)}<span>条件</span></button>
    </div>
  </div>
  <div class="tabs spot-tags" id="spot-tags" role="group" aria-label="条件" hidden>
    ${TAGS.map((t) => `<button type="button" class="tab" data-tag="${t}" aria-pressed="false">${t}</button>`).join('\n    ')}
  </div>
  <div class="spots-filter">
  ${filterPanel(spots.map((sp) => ({ places: placeKeys(sp.info), cats: [categoryKey(sp.info)] })), 'スポット')}
  </div>
  <div class="chosen-chips" id="chosen-chips" aria-live="polite"></div>
  <div class="list-bar">
    <p class="list-count"><span class="num count-num" id="spot-count">${spots.length}</span>件</p>
    <div class="sort" role="group" aria-label="並び替え">
      <button type="button" data-sort="new" aria-pressed="true">新着</button>
      <button type="button" data-sort="pop" aria-pressed="false">よく紹介</button>
      <button type="button" data-sort="name" aria-pressed="false">名前</button>
    </div>
  </div>
</section>
<section class="cards-sec">
  <ul class="spot-grid" id="spot-cards">
    ${spots.map((sp) => {
      const s = sp.info;
      const text = [s.name, s.area, s.genre, s.point, ...sp.appearances.map((a) => a.post.title)].join(' ').toLowerCase();
      return `<li data-places="${esc(placeKeys(s).join('|'))}" data-cats="${esc(categoryKey(s))}" data-tags="${esc(spotTags(s).join('|'))}" data-text="${esc(text)}" data-new="${latest(sp)}" data-pop="${sp.appearances.length}" data-img="${sp.photo ? 1 : 0}" data-name="${esc(s.name)}">${spotTile(sp)}</li>`;
    }).join('\n    ')}
  </ul>
  <p class="empty" id="spot-none" hidden>条件に合うスポットがありません。</p>
  <div class="more" id="spot-more" hidden>
    <div class="more-bar" aria-hidden="true"><span id="more-fill"></span></div>
    <p class="more-count"><span class="num" id="more-shown">0</span> / <span class="num" id="more-total">0</span></p>
    <button type="button" class="btn-band" id="more-btn">もっと見る</button>
  </div>
</section>
${crumbLd([['トップ', '/'], ['スポット一覧', SPOTS_PATH]])}`;
  return layout({
    title: 'スポット一覧 福岡', description: `福岡のデート・おでかけスポット${spots.length}か所の一覧。福岡市・北九州市・糸島など${citiesByCount().length}市町村から、エリア・ジャンル・無料・雨の日OKなどの条件やキーワードで探せます。料金目安・営業時間・地図つき。`,
    pathName: SPOTS_PATH, body, current: 'spots', hasPhotos: spots.some((sp) => sp.photo),
  });
}

// ---------- エリア別ページ（/area/<市町村>/）とエリア一覧（/area/） ----------
const listNames = (arr, n = 3) => arr.slice(0, n).map((sp) => sp.info.name).join('、');

function areaPage(city) {
  const list = spotsIn(city);
  const feats = posts.map((p) => ({ p, n: p.spots.filter((s) => placeKeys(s).includes(city)).length })).filter((x) => x.n)
    .sort((a, b) => b.n - a.n || Date.parse(b.p.publish_at) - Date.parse(a.p.publish_at));
  const free = list.filter((sp) => isFree(sp.info));
  const wards = wardsOf2(city);
  const hero = (CONFIG.area_hero || {})[city];
  const heroSrc = hero && fs.existsSync(path.join(ROOT, hero)) ? url(`/${hero}`) : placePhoto(city);
  const tagged = (t) => list.filter((sp) => spotTags(sp.info).includes(t));
  const faqs = [
    ['雨の日OK', `${city}で雨の日でも楽しめるスポットは？`, (l) => `${listNames(l)}など${l.length}か所。屋内で過ごせるスポットを紹介しています。`],
    ['無料', `${city}で無料で楽しめるスポットは？`, (l) => `${listNames(l)}など${l.length}か所。`],
    ['夜遅くまでOK', `${city}で夜遅くまで楽しめるスポットは？`, (l) => `${listNames(l)}など${l.length}か所。営業時間はスポットのページで確認できます。`],
  ].map(([t, q, a]) => ({ t, q, l: tagged(t), a })).filter((x) => x.l.length).map((x) => ({ ...x, a: x.a(x.l) }));
  const intro = `${wards.length ? `${wards.slice(0, 3).map((w) => w.ward).join('・')}など、` : ''}${city}内でTikTok「${CONFIG.sns_name}」が紹介した${list.length}か所のスポットをまとめました。${wards.length ? '区や' : ''}ジャンル、雨の日・無料などの条件から探せます。`;
  const genres = BIG_LIST.map((big) => ({ big, n: genreCount(big, list) })).filter((g) => g.n);
  const tags = ['無料', '雨の日OK', '駅から近い', '夜遅くまでOK', '屋内', '屋外'].map((t) => ({ t, n: tagged(t).length })).filter((x) => x.n);
  const body = `<section class="area-hero">
  ${img(heroSrc, `${city}の景色`, 'area-hero-img', false)}<span class="area-hero-shade" aria-hidden="true"></span>
  <nav class="breadcrumb breadcrumb-light" aria-label="現在地"><a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><a href="${url(AREA_PATH)}">エリア</a><span aria-hidden="true">›</span><span>${esc(city)}</span></nav>
  <div class="area-hero-text">
    <p class="area-hero-en">Area ・ ${esc(CITY_SLUGS[city])}</p>
    <h1 class="area-hero-title">${esc(city)}</h1>
    <p class="area-hero-sub">デート・おでかけスポット</p>
  </div>
</section>
<div class="area-stats">
  <span><span class="num">${list.length}</span>スポット</span>
  <span><span class="num">${feats.length}</span>特集</span>
  <span class="area-stats-free"><span class="num">${free.length}</span>無料で楽しめる</span>
</div>
<p class="area-intro">${esc(intro)}</p>

${wards.length ? `<section class="sec" aria-labelledby="h-wards">
  ${bandHead({ ic: icon.pin(20), label: 'Ward', title: '区から探す', id: 'h-wards' })}
  <div class="area-grid">
    ${wards.map(({ ward, n }) => areaTile({ href: spotsQuery({ place: `${city}/${ward}` }), photoSrc: placePhoto(`${city}/${ward}`), name: ward, en: WARD_SLUGS[ward], n, small: true })).join('\n    ')}
  </div>
</section>` : ''}

<section class="sec sec-mustard" aria-labelledby="h-filter">
  ${bandHead({ ic: icon.list(20), label: 'Filter', title: 'ジャンル・条件で絞る', id: 'h-filter' })}
  <div class="dot-chips">
    ${genres.map(({ big, n }) => `<a href="${genreQuery(big, { place: city })}" class="dot-chip" style="--dot: ${GENRE_COLORS[big] || '#5c6166'}">${esc(big)}<span class="num">${n}</span></a>`).join('\n    ')}
    ${tags.map(({ t, n }) => `<a href="${spotsQuery({ place: city, tag: t })}" class="dot-chip" style="--dot: ${t === '無料' ? '#1f6e5f' : '#167da7'}">${esc(t)}<span class="num">${n}</span></a>`).join('\n    ')}
  </div>
</section>

<section class="band band-mint band-full" aria-labelledby="h-area-features">
  ${bandHead({ ic: icon.book(20), label: 'Features', title: `${esc(city)}の特集`, id: 'h-area-features' })}
  <ol class="rank-list">
    ${feats.slice(0, 4).map(({ p, n }) => `<li><a href="${url(postPath(p))}" class="rank-item">
      ${photo(p, coverOf(p), 'rank-photo appear-photo')}
      <span class="rank-body"><span class="rank-title">${esc(p.title)}</span><span class="rank-meta">${esc(city)}のスポット ${n}件</span></span>
    </a></li>`).join('\n    ')}
  </ol>
  ${feats.length > 4 ? `<p class="band-link"><a href="${url(LIST_PATH)}?place=${encodeURIComponent(city)}" class="btn-band">${esc(city)}の特集をすべて見る（${feats.length}件）${icon.arrow(14)}</a></p>` : ''}
</section>

<section class="sec" aria-labelledby="h-area-spots">
  ${bandHead({ ic: icon.spot(20), label: 'Spots', title: `${esc(city)}のスポット`, id: 'h-area-spots' })}
  <div class="spot-grid">
    ${list.slice(0, 8).map((sp) => spotTile(sp)).join('\n    ')}
  </div>
  <p class="band-link"><a href="${spotsQuery({ place: city })}" class="btn-band">${esc(city)}のスポットをすべて見る（${list.length}件）${icon.arrow(14)}</a></p>
</section>

${faqs.length ? `<section class="band band-cream band-full" aria-labelledby="h-faq">
  ${bandHead({ ic: icon.info(20), label: 'FAQ', title: 'よくある質問', id: 'h-faq' })}
  <div class="faq">
    ${faqs.map((f) => `<details class="faq-item"><summary>${esc(f.q)}</summary><p>${esc(f.a)} <a href="${spotsQuery({ place: city, tag: f.t })}">一覧を見る</a></p></details>`).join('\n    ')}
  </div>
</section>` : ''}
${crumbLd([['トップ', '/'], ['エリア', AREA_PATH], [city, areaPath(city)]])}
${faqs.length ? jsonLd({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }) : ''}`;
  return layout({
    title: `${city}のデート・おでかけスポット`,
    description: `${city}のデート・おでかけスポット${list.length}か所をまとめました。${listNames(list)}など。${free.length ? `無料で楽しめる${free.length}か所も。` : ''}`,
    pathName: areaPath(city), body, ogImage: heroSrc ? heroSrc.replace(BASE, '') : '', hasPhotos: true,
  });
}

function areasIndex() {
  const cities = citiesByCount();
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>エリア</span>`,
    ic: icon.pin(20), label: 'Area', title: 'エリアから探す', lead: 'どこに行く？',
  })}
<section class="sec">
  <div class="area-grid">
    ${cities.map(({ city, n }) => areaTile({ href: url(areaPath(city)), photoSrc: placePhoto(city), name: city, en: CITY_SLUGS[city], n, small: true })).join('\n    ')}
  </div>
</section>
${crumbLd([['トップ', '/'], ['エリア', AREA_PATH]])}`;
  return layout({ title: 'エリアから探す', description: `福岡県${cities.length}市町村のデート・おでかけスポットをエリア別に探せます。${cities.slice(0, 4).map((c) => `${c.city}${c.n}か所`).join('、')}など、料金目安・営業時間・地図つきで紹介しています。`, pathName: AREA_PATH, body, current: 'area', hasPhotos: true });
}

// ---------- 動画ページ（TikTok 埋め込みプレーヤー） ----------
function videoPage(post) {
  const id = videoIdOf(post);
  const others = posts.filter((p) => p.id !== post.id).slice(0, 6);
  const cover = coverOf(post);
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><a href="${url(postPath(post))}">${esc(post.title)}</a><span aria-hidden="true">›</span><span>動画</span>`,
    ic: icon.film(14), label: 'Video', title: esc(post.title),
  })}
<section class="sec player-sec">
  ${id ? `<div class="player">
    <iframe src="${playerSrc(id)}" title="${esc(post.title)}（TikTokの動画）" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>
  </div>
  <p class="player-note">再生されないときは、<a href="${esc(post.sns.tiktok_url)}" ${ext}>TikTokで開く</a>からご覧ください。</p>` : `<div class="player player-pending">
    ${cover ? `<img src="${url(photoPath(post, cover))}" alt="${esc(post.title)}の動画の表紙" decoding="async">` : ''}
    <p class="pending-badge">動画は準備中です</p>
  </div>
  <p class="player-note">TikTokで公開されると、このページで再生できるようになります。</p>`}
  <div class="video-actions">
    <a href="${url(postPath(post))}" class="btn-primary">地図・営業時間を見る</a>
    <a href="${esc(tiktokOf(post))}" ${ext} class="btn-circle" aria-label="TikTokで開く">${icon.tiktok(20)}</a>
    <a href="${esc(instagramOf(post))}" ${ext} class="btn-circle" aria-label="Instagramで見る">${icon.instagram(20)}</a>
  </div>
</section>
${others.length ? `<section class="band band-navy" aria-labelledby="h-others">
  ${bandHead({ ic: icon.film(14), label: 'Videos', title: 'ほかの動画', id: 'h-others' })}
  <div class="hscroll">
    ${others.map((p) => `<a href="${url(videoPath(p))}" class="video-card" aria-label="${esc(p.title)}の動画を見る">
      <div class="video-photo-wrap">${photo(p, coverOf(p), 'video-photo')}<span class="play">${icon.play(14)}</span></div>
      <p class="video-title">${esc(p.title)}</p>
    </a>`).join('\n    ')}
  </div>
</section>` : ''}
<section class="sec notes">
  <p>${id ? '動画はTikTokの埋め込みプレーヤーで再生しています。' : ''}${cover ? `${esc(CONFIG.photo_notice)}。` : ''}</p>
</section>`;
  return layout({
    title: `${post.title}（動画）`, description: `${post.title}の動画。${CONFIG.description}`, pathName: videoPath(post),
    body, ogType: 'video.other', ogImage: cover ? photoPath(post, cover) : '', noindex: !id,
  });
}

// ---------- このサイトについて / 404 ----------
function aboutPage() {
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>このサイトについて</span>`,
    ic: icon.info(14), label: 'About', title: 'このサイトについて',
  })}
<section class="sec prose">
  <p>「${esc(CONFIG.site_name)}」は、福岡のデート・おでかけスポットを紹介するTikTok・Instagramアカウント「${esc(CONFIG.sns_name)}」（${esc(CONFIG.handle)}）の公式まとめサイトです。動画で紹介したスポットの料金目安・営業時間・定休日・地図をまとめています。</p>
  <h2 class="sec-title sec-title-s">掲載情報について</h2>
  <p>掲載情報は各スポットに記載の「情報確認日」時点のものです。料金・営業時間・定休日は変更されることがあります。お出かけ前に公式サイト等で最新の情報をご確認ください。</p>
  <h2 class="sec-title sec-title-s">写真について</h2>
  <p>動画およびこのサイトに掲載している写真はイメージです（AI生成画像を含みます）。実際の様子とは異なる場合がありますので、各スポットの公式情報もあわせてご確認ください。</p>
${GC ? `  <h2 class="sec-title sec-title-s">アクセス解析について</h2>
  <p>サイトの改善のため、アクセス解析ツール「<a href="https://www.goatcounter.com/" ${ext}>GoatCounter</a>」で閲覧されたページ数や参照元（どのサイトから来たか）を集計しています。Cookieは使用せず、個人を特定する情報は収集しません。</p>
` : ''}  <h2 class="sec-title sec-title-s">動画の再生について</h2>
  <p>動画ページでは、TikTokが提供する埋め込みプレーヤーで動画を再生しています。プレーヤーの利用には<a href="https://www.tiktok.com/legal/page/global/privacy-policy/ja" ${ext}>TikTokのプライバシーポリシー</a>が適用されます。</p>
  <h2 class="sec-title sec-title-s">掲載内容の修正・掲載のご相談</h2>
  <p>情報の誤りのご指摘や掲載に関するご相談は、TikTokまたはInstagramのDMからご連絡ください。紹介・掲載のご依頼は「<a href="${url(WORK_PATH)}">お仕事のご依頼</a>」をご覧ください。</p>
  <h2 class="sec-title sec-title-s">広告（PR）について</h2>
  <p>ご依頼を受けて紹介する場合は、動画・サイトともに「PR」と明記します。また、一部のページには予約・チケットサイトへのアフィリエイトリンク（「PR」と表示）を掲載することがあり、そこから予約があった場合に紹介料を受け取ることがあります。掲載するスポットや内容は、紹介料の有無にかかわらず編集方針にもとづいて選んでいます。</p>
</section>`;
  return layout({ title: 'このサイトについて', description: CONFIG.description, pathName: '/about/', body });
}

// ---------- 保存したスポット（その端末に保存。中身は app.js が localStorage から描く） ----------
const SAVED_PATH = '/saved/';
function savedPage() {
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>保存したスポット</span>`,
    ic: icon.heart(20), label: 'Saved', title: '保存したスポット', lead: '行きたいところリスト',
  })}
<section class="sec">
  <p class="saved-note">スポットの${icon.heart(14)}を押すと、ここに保存されます。保存はこの端末のブラウザの中だけで、ログインは要りません。</p>
  <ul class="spot-grid" id="saved-list"></ul>
  <div class="saved-empty" id="saved-empty" hidden>
    <p>まだ保存したスポットはありません。</p>
    <p class="band-link"><a href="${url(SPOTS_PATH)}" class="btn-band">スポット一覧を見る${icon.arrow(14)}</a></p>
  </div>
</section>`;
  return layout({ title: '保存したスポット', description: '保存した福岡のおでかけスポットの一覧。', pathName: SAVED_PATH, body, noindex: true });
}

// ---------- お仕事のご依頼（PR）・媒体資料 ----------
const WORK_PATH = '/work/';
function workPage() {
  const mk = CONFIG.media_kit || {};
  const fmt = (n) => Number(n).toLocaleString('ja-JP');
  const stats = [
    mk.tiktok_followers != null && ['TikTok フォロワー', fmt(mk.tiktok_followers), '人'],
    mk.tiktok_likes != null && ['TikTok いいね合計', fmt(mk.tiktok_likes), ''],
    mk.instagram_followers != null && ['Instagram フォロワー', fmt(mk.instagram_followers), '人'],
    ['紹介したスポット', fmt(spots.length), 'か所'],
    ['特集', fmt(posts.length), '本'],
    ['掲載エリア', fmt(citiesByCount().length), '市町村'],
  ].filter(Boolean);
  const ymd = mk.as_of ? ymdJa(mk.as_of) : '';
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>お仕事のご依頼</span>`,
    ic: icon.chat(20), label: 'For business', title: 'お仕事のご依頼', lead: '紹介のご相談はこちら',
  })}
<section class="sec prose work-intro">
  <p>「${esc(CONFIG.sns_name)}」（${esc(CONFIG.handle)}）は、福岡のデート・おでかけ先を毎日紹介しているTikTok・Instagramアカウントです。紹介したスポットは、このサイト「${esc(CONFIG.site_name)}」に料金・営業時間・地図とあわせて掲載し、動画を見たあとに「行く」ための情報まで届けています。</p>
  <p>お店・施設・イベントの紹介のご依頼を受け付けています。</p>
  <p class="work-print"><button type="button" class="btn-band" onclick="window.print()">媒体資料として印刷・PDF保存</button></p>
</section>

<section class="sec" aria-labelledby="h-work-stats">
  ${bandHead({ ic: icon.sparkle(20), label: 'Numbers', title: '数字で見る', id: 'h-work-stats', lead: 'どれくらい届く？', desc: ymd ? `${ymd}時点` : '' })}
  <div class="work-stats">
    ${stats.map(([k, v, u]) => `<div class="work-stat"><span class="num">${v}</span><span class="work-stat-u">${u}</span><span class="work-stat-k">${k}</span></div>`).join('\n    ')}
  </div>
</section>

${(mk.best || []).length ? `<section class="sec" aria-labelledby="h-work-best">
  ${bandHead({ ic: icon.film(20), label: 'Top videos', title: '反応のよかった動画', id: 'h-work-best', lead: 'どんな投稿が見られてる？', desc: '「保存」は、あとで行くために残してくれた人の数です' })}
  <ol class="work-best">
    ${mk.best.map((b) => `<li><span class="work-best-title">${esc(b.title)}</span><span class="work-best-nums">再生 <span class="num">${fmt(b.plays)}</span> ・ 保存 <span class="num">${fmt(b.saves)}</span> ・ いいね <span class="num">${fmt(b.likes)}</span></span></li>`).join('\n    ')}
  </ol>
</section>` : ''}

<section class="band band-mustard band-full" aria-labelledby="h-work-menu">
  ${bandHead({ ic: icon.list(20), label: 'Menu', title: 'できること', id: 'h-work-menu', lead: 'どう紹介する？' })}
  <div class="work-menu">
    ${(mk.menu || []).map((m) => `<div class="work-menu-item"><p class="work-menu-name">${esc(m.name)}</p><p class="work-menu-desc">${esc(m.desc)}</p><p class="work-menu-price">${esc(m.price || 'ご相談ください')}</p></div>`).join('\n    ')}
  </div>
</section>

<section class="sec prose" aria-labelledby="h-work-flow">
  ${bandHead({ ic: icon.clock(20), label: 'Flow', title: 'ご依頼の流れ', id: 'h-work-flow', lead: 'どう進む？' })}
  <ol class="work-flow">
    <li><b>DMでご連絡</b>：TikTokまたはInstagramのDMで、お店・施設の名前と、紹介してほしい内容をお送りください。</li>
    <li><b>内容・日程のご相談</b>：紹介の形（7選の1スポット／単独紹介）と投稿日を決めます。</li>
    <li><b>情報・写真のご提供</b>：料金・営業時間・定休日と、使ってよい写真をいただきます。</li>
    <li><b>投稿・掲載</b>：「PR」と明記して投稿し、このサイトにも掲載します。</li>
    <li><b>結果のご報告</b>：投稿から1週間後の再生数・保存数などをお伝えします。</li>
  </ol>
</section>

<section class="band band-cream band-full" aria-labelledby="h-work-policy">
  ${bandHead({ ic: icon.info(20), label: 'Policy', title: '大切にしていること', id: 'h-work-policy', lead: 'ご依頼の前に' })}
  <ul class="work-policy">
    <li>ご依頼による投稿には、動画・キャプション・サイトのすべてに「PR」と明記します（景品表示法のステルスマーケティング規制に沿った表示です）。</li>
    <li>見てくれる人が実際に行って「よかった」と思えることを大切にしています。内容によってはお受けできない場合があります。</li>
    <li>料金・営業時間などの情報は、確認日とあわせて正確に掲載します。</li>
  </ul>
</section>

<section class="sec work-contact" aria-labelledby="h-work-contact">
  ${bandHead({ ic: icon.chat(20), label: 'Contact', title: 'お問い合わせ', id: 'h-work-contact', lead: 'まずはお気軽に' })}
  <div class="work-contact-btns">
    <a href="${esc(CONFIG.tiktok_profile)}" ${ext} class="btn-primary">${icon.tiktok(18)}TikTokのDMで相談</a>
    <a href="${esc(CONFIG.instagram_profile)}" ${ext} class="btn-primary btn-ig">${icon.instagram(18)}InstagramのDMで相談</a>
  </div>
</section>
${crumbLd([['トップ', '/'], ['お仕事のご依頼', WORK_PATH]])}`;
  return layout({ title: 'お仕事のご依頼（PR・掲載）', description: `福岡のおでかけアカウント「${CONFIG.sns_name}」への紹介・掲載のご依頼について。数字・できること・ご依頼の流れ。`, pathName: WORK_PATH, body, current: 'work' });
}

function notFoundPage() {
  const body = `${pageHead({ ic: icon.info(14), label: '404', title: 'ページが見つかりません' })}
<section class="sec prose"><p>お探しのページは移動または削除された可能性があります。</p><p><a href="${url('/')}">トップへ戻る</a>　<a href="${url(LIST_PATH)}">特集一覧を見る</a></p></section>`;
  return layout({ title: 'ページが見つかりません', description: CONFIG.description, pathName: '/404.html', body });
}

// ---------- write ----------
function write(rel, content) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'site'), OUT, { recursive: true });
// リポジトリ直下の assets/（運用者がアップロードする画像。例：トップの写真 hero-fukuoka.jpg）
if (fs.existsSync(path.join(ROOT, 'assets'))) fs.cpSync(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });
write('assets/logo.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="#167da7" stroke-width="6.5" stroke-linejoin="round" stroke-linecap="round"><circle cx="50" cy="50" r="45"/><path d="M11.5 28 L19.5 72 L27.5 36 L35.5 72 L44 28 V72 M44 56 L63 28 M50.5 46.5 L63 72 M63 28 V72 M63 28 H68 A21 22 0 0 1 68 72 H63"/></svg>\n`);
write('index.html', topPage());
write('features/index.html', listPage());
write('spots/index.html', spotsPage());
write('area/index.html', areasIndex());
for (const { city } of citiesByCount()) write(`area/${CITY_SLUGS[city]}/index.html`, areaPage(city));
for (const sp of spots) write(`s/${sp.id}/index.html`, spotPage(sp));
write('about/index.html', aboutPage());
write('work/index.html', workPage());
write('saved/index.html', savedPage());
write('404.html', notFoundPage());
for (const p of posts) {
  write(`p/${slugOf(p)}/index.html`, postPage(p));
  write(`p/${slugOf(p)}/video/index.html`, videoPage(p)); // URL未登録でも表紙つきの「準備中」ページを出す
  for (const s of [...p.spots, { photo: p.cover_photo }]) {
    if (!s.photo) continue;
    const dest = path.join(OUT, 'photos', p.id, s.photo);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(PHOTO_DIR, p.id, s.photo), dest);
  }
}
// 使った小さい版だけを dist/t/ にコピーする
for (const rel of usedThumbs) {
  const dest = path.join(OUT, 't', rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(THUMB_DIR, rel), dest);
}
write('.nojekyll', '');
if (SITE_URL && !preview) {
  const urls = ['/', LIST_PATH, SPOTS_PATH, AREA_PATH, ...citiesByCount().map(({ city }) => areaPath(city)), '/about/', WORK_PATH, ...posts.flatMap((p) => (videoIdOf(p) ? [postPath(p), videoPath(p)] : [postPath(p)])), ...spots.map((sp) => spotPath(sp.id))];
  write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${esc(abs(u))}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
  );
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${abs('/sitemap.xml')}\n`);
}

console.log(`✓ dist/ に出力しました（特集 ${posts.length}件・スポット ${spots.length}件${preview ? '・プレビュー' : ''}、基準日 ${today}）`);
