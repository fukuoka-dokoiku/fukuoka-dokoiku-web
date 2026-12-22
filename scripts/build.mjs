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
  placeKeys, placeOf, categoryKey, PREF, WARDS, CATEGORIES,
} from './lib.mjs';
import * as icon from './icons.mjs';

const preview = process.argv.includes('--preview');
const now = process.env.BUILD_NOW ? new Date(process.env.BUILD_NOW) : new Date();
const today = jstYmd(now);
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/+$/, '');
const OUT = path.join(ROOT, 'dist');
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
function photo(post, s, cls, { eager = false, alt = '' } = {}) {
  if (!s || !s.photo) return `<div class="${cls} ph" aria-hidden="true"></div>`;
  return `<div class="${cls}"><img src="${url(photoPath(post, s))}" alt="${esc(alt)}" ${eager ? '' : 'loading="lazy" '}decoding="async"></div>`;
}

// ---------- 共通パーツ ----------
/** セクション見出し（全ページ共通）：アイコン付き英字ラベル＋明朝の見出し＋ひと言 */
function bandHead({ ic, label, title, id, desc = '', more = '', tag = 'h2' }) {
  return `<div class="band-head">
    <div><p class="band-label">${ic}${esc(label)}</p><${tag} class="band-title" id="${id}">${title}</${tag}>${desc ? `<p class="band-desc">${desc}</p>` : ''}</div>
    ${more}
  </div>`;
}
/** ページ見出し（特集一覧・このサイトについて・動画・404） */
function pageHead({ crumbs, label, ic, title, aside = '' }) {
  return `<div class="page-head">
  ${crumbs ? `<nav class="breadcrumb" aria-label="現在地">${crumbs}</nav>` : ''}
  <p class="band-label band-label-blue">${ic}${esc(label)}</p>
  <div class="title-row"><h1 class="page-title">${title}</h1>${aside}</div>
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

function footer(hasPhotos) {
  return `<footer class="site-footer">
  ${brand(44, 'brand brand-footer')}
  <p class="footer-text">「${esc(CONFIG.sns_name)}」で毎日、<br>福岡のおでかけ先を紹介しています</p>
  <div class="footer-sns">
    <a href="${esc(CONFIG.tiktok_profile)}" ${ext} class="sns-circle" aria-label="TikTokをフォロー">${icon.tiktok(24)}</a>
    <a href="${esc(CONFIG.instagram_profile)}" ${ext} class="sns-circle" aria-label="Instagramをフォロー">${icon.instagram(24)}</a>
  </div>
  <p class="footer-handle">${esc(CONFIG.handle)}</p>
  <p class="footer-links"><a href="${url(LIST_PATH)}">特集一覧</a><a href="${url(SPOTS_PATH)}">スポット一覧</a><a href="${url('/about/')}">このサイトについて</a></p>
  ${hasPhotos ? `<p class="footer-note">${esc(CONFIG.photo_notice)}。</p>` : ''}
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
${SITE_URL ? `<link rel="canonical" href="${esc(abs(pathName))}">` : ''}
${preview || noindex ? '<meta name="robots" content="noindex">' : ''}
<link rel="icon" href="${url('/assets/logo.svg')}" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&amp;family=Nunito:wght@600;700;800&amp;family=Shippori+Mincho:wght@500;700&amp;display=swap">
<link rel="stylesheet" href="${url('/assets/style.css')}">
<script src="${url('/assets/app.js')}" defer></script>
</head>
<body>
${preview ? '<div class="preview-bar">プレビュー表示（下書き・予約前の特集も表示中）</div>' : ''}
${header(current)}
<main>
${body}
</main>
${footer(hasPhotos)}
${analyticsTag}
</body>
</html>
`;
}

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

function topPage() {
  const ending = endingSoon();
  const popular = (CONFIG.popular || []).map((id) => posts.find((p) => p.id === id)).filter(Boolean);
  const rankList = popular.length ? popular : posts.slice(0, 5);
  const body = `<section class="hero">
  <div class="hero-photo">
    <img src="${url('/assets/hero-fukuoka.jpg')}" alt="福岡の街と博多湾を空から見た景色" width="1600" height="1067" fetchpriority="high" decoding="async">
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
  return layout({
    title: '', description: CONFIG.description, pathName: '/', body,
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
const placeLabel = (s) => { const { city, ward } = placeOf(s); return ward || city; };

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

function spotCard(post, s, i) {
  return `<article class="spot" id="spot-${i + 1}">
  ${s.photo ? `<a href="${url(spotPath(s.spot_id))}" class="spot-photo-link" tabindex="-1" aria-hidden="true">${photo(post, s, 'spot-photo', { alt: '' })}</a>` : ''}
  <div class="spot-body">
    <div class="spot-head">
      <span class="spot-num">${i + 1}</span>
      <div><h3 class="spot-name"><a href="${url(spotPath(s.spot_id))}">${esc(s.name)}</a></h3><p class="spot-area">${esc(s.area)} ・ ${esc(s.genre)}</p></div>
    </div>
    ${spotDetails(s)}
    <p class="spot-more"><a href="${url(spotPath(s.spot_id))}">${esc(s.name)}のページを見る${icon.arrow(14)}</a></p>
  </div>
</article>`;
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
  const body = `${photo(post, hero, 'post-hero', { eager: true, alt: '' })}
<section class="post-card">
  ${isDraftView ? `<p class="draft-flag">未公開（status: ${esc(post.status)} / 公開予定 ${esc(post.publish_at)}）</p>` : ''}
  <nav class="breadcrumb" aria-label="現在地"><a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><a href="${url(LIST_PATH)}?theme=${post.theme}">${esc(THEME[post.theme])}</a></nav>
  <h1 class="post-title">${esc(post.title)}</h1>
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
  <div class="table-wrap">
    <table class="compare">
      <thead><tr><th scope="col">スポット</th><th scope="col">料金</th><th scope="col">まで</th><th scope="col">終了</th></tr></thead>
      <tbody>
        ${post.spots.map((s, i) => `<tr><th scope="row"><a href="#spot-${i + 1}"><span class="num">${i + 1}</span>${esc(s.name)}</a></th><td class="${isFree(s) ? 'free' : ''}">${esc(s.price)}</td><td>${s.close_time ? num(s.close_time) : '—'}</td><td>${s.end_date ? num(md(s.end_date)) : '—'}</td></tr>`).join('\n        ')}
      </tbody>
    </table>
  </div>
</section>

<section class="band band-cream band-full" aria-labelledby="h-spots">
  ${bandHead({ ic: icon.spot(14), label: 'Spots', title: 'スポット詳細', id: 'h-spots', desc: '料金・営業時間・定休日・地図' })}
  <div class="spots">
  ${post.spots.map((s, i) => spotCard(post, s, i)).join('\n  ')}
  </div>
</section>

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
</section>`;
  return layout({
    title: post.title, description, pathName: postPath(post), body, ogType: 'article',
    ogImage: hero ? photoPath(post, hero) : '',
  });
}

// ---------- スポット個別ページ・スポット一覧 ----------
const spots = aggregateSpots(posts);
const spotPhoto = (sp, cls, opts) => (sp.photo ? photo(sp.photo.post, { photo: sp.photo.file }, cls, opts) : `<div class="${cls} ph" aria-hidden="true"></div>`);

function spotPage(sp) {
  const s = sp.info;
  const ward = placeLabel(s);
  const nearKey = placeKeys(s).at(-1);
  const nearby = spots.filter((o) => o.id !== sp.id && placeKeys(o.info).includes(nearKey)).slice(0, 8);
  const videos = [...new Map(sp.appearances.map((a) => [a.post.id, a.post])).values()];
  const description = `${s.name}（${s.area}）の料金目安・営業時間・定休日・地図。${s.point}。${CONFIG.site_name}で紹介した福岡のおでかけスポットです。`;
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><a href="${url(SPOTS_PATH)}">スポット一覧</a><span aria-hidden="true">›</span><span>${esc(s.name)}</span>`,
    ic: icon.spot(14), label: 'Spot', title: esc(s.name),
  })}
<p class="spot-page-area">${esc(s.area)} ・ ${esc(s.genre)}</p>
<section class="sec spot-page">
  <article class="spot spot-single">
    ${sp.photo ? spotPhoto(sp, 'spot-photo', { eager: true, alt: `${s.name}のイメージ写真` }) : ''}
    <div class="spot-body">
      ${spotDetails(s)}
    </div>
  </article>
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

${nearby.length ? `<section class="band band-blue" aria-labelledby="h-nearby">
  ${bandHead({ ic: icon.pin(14), label: 'Nearby', title: `${esc(ward)}のほかのスポット`, id: 'h-nearby' })}
  <div class="hscroll">
    ${nearby.map((o) => spotTile(o)).join('\n    ')}
  </div>
</section>` : ''}

<section class="sec notes">
  <p class="notes-label">${icon.info(13)}ご利用にあたって</p>
  ${sp.photo ? `<p>${esc(CONFIG.photo_notice)}。実際の様子とは異なる場合があります。</p>` : ''}
  <p>掲載情報は情報確認日時点のものです（複数の特集で紹介したスポットは、確認日がいちばん新しい情報を表示しています）。料金・営業時間・定休日は変更されることがあるため、お出かけ前に公式サイト等で最新情報をご確認ください。</p>
</section>`;
  return layout({
    title: `${s.name} 福岡`, description, pathName: spotPath(sp.id), body,
    ogImage: sp.photo ? photoPath(sp.photo.post, { photo: sp.photo.file }) : '',
  });
}

/** スポットの小さなカード（一覧・近くのスポットで共通） */
function spotTile(sp) {
  const s = sp.info;
  return `<a href="${url(spotPath(sp.id))}" class="spot-tile">
      ${spotPhoto(sp, 'spot-tile-photo', { alt: '' })}
      <span class="spot-tile-name">${esc(s.name)}</span>
      <span class="spot-tile-meta">${esc(placeLabel(s))} ・ ${esc(s.genre)}</span>
      <span class="spot-tile-price">${esc(s.price)}</span>
    </a>`;
}

function spotsPage() {
  const body = `${pageHead({
    crumbs: `<a href="${url('/')}">トップ</a><span aria-hidden="true">›</span><span>スポット一覧</span>`,
    ic: icon.spot(14), label: 'Spots', title: 'スポット一覧',
    aside: `<span class="count"><span class="num count-num" id="spot-count">${spots.length}</span>件</span>`,
  })}
<section class="filters" aria-label="スポットを探す">
  <form class="search search-line" role="search" onsubmit="return false">
    <label for="spot-q" class="visually-hidden">スポット名・エリア・ジャンルで探す</label>
    ${icon.search(18)}
    <input id="spot-q" type="search" placeholder="スポット名・エリア・ジャンルで探す" autocomplete="off">
  </form>
  <div class="tabs" role="group" aria-label="条件">
    ${['無料', '屋内', '屋外', '雨の日OK', '夜遅くまでOK', '駅から近い'].map((t) => `<button type="button" class="tab" data-tag="${t}" aria-pressed="false">${t}</button>`).join('\n    ')}
  </div>
  ${filterPanel(spots.map((sp) => ({ places: placeKeys(sp.info), cats: [categoryKey(sp.info)] })), 'スポット')}
</section>
<section class="cards-sec">
  <ul class="spot-grid" id="spot-cards">
    ${spots.map((sp) => {
      const s = sp.info;
      const text = [s.name, s.area, s.genre, s.point, ...sp.appearances.map((a) => a.post.title)].join(' ').toLowerCase();
      return `<li data-places="${esc(placeKeys(s).join('|'))}" data-cats="${esc(categoryKey(s))}" data-tags="${esc(spotTags(s).join('|'))}" data-text="${esc(text)}">${spotTile(sp)}</li>`;
    }).join('\n    ')}
  </ul>
  <p class="empty" id="spot-none" hidden>条件に合うスポットがありません。</p>
</section>`;
  return layout({
    title: 'スポット一覧 福岡', description: `福岡のデート・おでかけスポット${spots.length}件の一覧。エリアや条件、キーワードで探せます。`,
    pathName: SPOTS_PATH, body, current: 'spots', hasPhotos: spots.some((sp) => sp.photo),
  });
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
  <p>情報の誤りのご指摘や掲載に関するご相談は、TikTokまたはInstagramのDMからご連絡ください。</p>
</section>`;
  return layout({ title: 'このサイトについて', description: CONFIG.description, pathName: '/about/', body });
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
for (const sp of spots) write(`s/${sp.id}/index.html`, spotPage(sp));
write('about/index.html', aboutPage());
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
write('.nojekyll', '');
if (SITE_URL && !preview) {
  const urls = ['/', LIST_PATH, SPOTS_PATH, '/about/', ...posts.flatMap((p) => (videoIdOf(p) ? [postPath(p), videoPath(p)] : [postPath(p)])), ...spots.map((sp) => spotPath(sp.id))];
  write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${esc(abs(u))}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
  );
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${abs('/sitemap.xml')}\n`);
}

console.log(`✓ dist/ に出力しました（特集 ${posts.length}件・スポット ${spots.length}件${preview ? '・プレビュー' : ''}、基準日 ${today}）`);
