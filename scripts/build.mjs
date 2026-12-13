// 使い方: node scripts/build.mjs [--preview]
//   --preview  下書き・予約前の特集も含めて出力する（確認用。公開には使わない）
// 環境変数:
//   BASE_PATH  公開先のパス（例: /fukuoka-dokoiku-web）。GitHub Actions が自動で渡す
//   SITE_URL   公開先のURL（例: https://xxxx.github.io/fukuoka-dokoiku-web）。OGP・サイトマップ用
//   BUILD_NOW  この日時として公開判定する（テスト用。例: 2026-12-20T00:00:00+09:00）
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CONFIG, PHOTO_DIR, loadPosts, validateAll, visiblePosts } from './lib.mjs';

const preview = process.argv.includes('--preview');
const now = process.env.BUILD_NOW ? new Date(process.env.BUILD_NOW) : new Date();
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/+$/, '');
const OUT = path.join(ROOT, 'dist');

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
const THEME = { date: 'デート', spot: 'おでかけ', seasonal: '季節・期間限定', other: '特集' };
const jstDate = (iso) =>
  new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(iso));
const ymdJa = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};
const photoPath = (post, s) => `/photos/${post.id}/${s.photo}`;
const firstPhoto = (post) => post.spots.find((s) => s.photo);
const NOTICE = CONFIG.photo_notice;
const mapUrl = (s) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.map_query || `${s.name} 福岡`)}`;

function layout({ title, description, pathName, body, ogType = 'website', ogImage = '' }) {
  // 検索対策のため、どのページのタイトルにも「福岡のデート・おでかけスポット」を含める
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
${SITE_URL ? `<link rel="canonical" href="${esc(abs(pathName))}">` : ''}
${preview ? '<meta name="robots" content="noindex">' : ''}
<link rel="stylesheet" href="${url('/assets/style.css')}">
</head>
<body>
${preview ? '<div class="preview-bar">プレビュー表示（下書き・予約前の特集も表示中）</div>' : ''}
<header class="site-header">
  <a class="brand" href="${url('/')}">${esc(CONFIG.site_name)}</a>
  <nav class="header-sns">
    <a href="${esc(CONFIG.tiktok_profile)}" rel="noopener" target="_blank">TikTok</a>
    <a href="${esc(CONFIG.instagram_profile)}" rel="noopener" target="_blank">Instagram</a>
  </nav>
</header>
<main>
${body}
</main>
<footer class="site-footer">
  ${followBox()}
  <p class="footer-links"><a href="${url('/')}">特集一覧</a> ・ <a href="${url('/about/')}">このサイトについて</a></p>
  <p class="copyright">© ${esc(CONFIG.site_name)}</p>
</footer>
</body>
</html>
`;
}

function followBox() {
  return `<section class="follow">
  <p class="follow-title">TikTok・Instagram「${esc(CONFIG.sns_name)}」で<br>毎日、福岡のおでかけ先を紹介しています</p>
  <div class="btn-row">
    <a class="btn btn-tiktok" href="${esc(CONFIG.tiktok_profile)}" rel="noopener" target="_blank">TikTokをフォロー</a>
    <a class="btn btn-insta" href="${esc(CONFIG.instagram_profile)}" rel="noopener" target="_blank">Instagramをフォロー</a>
  </div>
  <p class="handle">${esc(CONFIG.handle)}</p>
</section>`;
}

function snsButtons(post) {
  const { tiktok_url, instagram_url } = post.sns;
  if (!tiktok_url && !instagram_url) {
    return `<div class="btn-row"><a class="btn btn-tiktok" href="${esc(CONFIG.tiktok_profile)}" rel="noopener" target="_blank">動画はTikTok ${esc(CONFIG.handle)} で公開中</a></div>`;
  }
  return `<div class="btn-row">
    ${tiktok_url ? `<a class="btn btn-tiktok" href="${esc(tiktok_url)}" rel="noopener" target="_blank">TikTokで動画を見る</a>` : ''}
    ${instagram_url ? `<a class="btn btn-insta" href="${esc(instagram_url)}" rel="noopener" target="_blank">Instagramで見る</a>` : ''}
  </div>`;
}

function photoFigure(post, s, i) {
  if (!s.photo) return '';
  return `<figure class="spot-photo">
    <img src="${url(photoPath(post, s))}" alt="${esc(s.name)}のイメージ写真" ${i > 0 ? 'loading="lazy" ' : ''}decoding="async">
  </figure>`;
}

function spotCard(post, s, i) {
  return `<li class="spot${s.photo ? ' has-photo' : ''}" id="spot-${i + 1}">
  ${photoFigure(post, s, i)}
  <div class="spot-head">
    <span class="spot-num">${i + 1}</span>
    <div>
      <h2 class="spot-name">${esc(s.name)}</h2>
      <p class="spot-meta">${esc(s.area)} ・ ${esc(s.genre)}</p>
    </div>
  </div>
  <p class="spot-point"><span>ポイント</span>${esc(s.point)}</p>
  <dl class="spot-info">
    <div><dt>料金目安</dt><dd>${esc(s.price)}</dd></div>
    <div><dt>営業時間</dt><dd>${esc(s.hours)}</dd></div>
    <div><dt>定休日</dt><dd>${esc(s.closed)}</dd></div>
    ${s.address ? `<div><dt>住所</dt><dd>${esc(s.address)}</dd></div>` : ''}
  </dl>
  ${s.note ? `<p class="spot-note">※${esc(s.note)}</p>` : ''}
  <div class="spot-links">
    <a href="${esc(mapUrl(s))}" rel="noopener" target="_blank">Googleマップで開く</a>
    ${s.official_url ? `<a href="${esc(s.official_url)}" rel="noopener" target="_blank">公式サイト</a>` : ''}
  </div>
  <p class="checked">情報確認日：${ymdJa(s.checked_at)}</p>
</li>`;
}

function postPage(post) {
  const areas = [...new Set(post.spots.map((s) => s.area))].join('・');
  const description = post.lead || `${post.title}。${areas}のスポットの料金目安・営業時間・定休日・地図をまとめました。`;
  const isDraftView = post.status === 'draft' || Date.parse(post.publish_at) > now.getTime();
  const body = `<article class="post">
  ${isDraftView ? `<p class="draft-flag">未公開（status: ${esc(post.status)} / 公開予定 ${esc(post.publish_at)}）</p>` : ''}
  <p class="post-theme">${esc(THEME[post.theme])}</p>
  <h1>${esc(post.title)}</h1>
  <p class="post-date">${jstDate(post.publish_at)} 公開</p>
  ${post.lead ? `<p class="lead">${esc(post.lead)}</p>` : ''}
  ${snsButtons(post)}
  <ol class="spots">
    ${post.spots.map((s, i) => spotCard(post, s, i)).join('\n')}
  </ol>
  ${post.question ? `<section class="question">
    <p class="question-text">${esc(post.question)}</p>
    <p>動画のコメント欄で、番号だけでも教えてください！</p>
    ${snsButtons(post)}
  </section>` : ''}
  ${firstPhoto(post) ? `<p class="disclaimer">${esc(NOTICE)}。実際の様子とは異なる場合があります。</p>` : ''}
  <p class="disclaimer">掲載情報は各スポットの情報確認日時点のものです。料金・営業時間・定休日は変更されることがあるため、お出かけ前に公式サイト等で最新情報をご確認ください。</p>
  <p class="back"><a href="${url('/')}">← 特集一覧へ</a></p>
</article>`;
  const og = firstPhoto(post);
  return layout({ title: post.title, description, pathName: postPath(post), body, ogType: 'article', ogImage: og ? photoPath(post, og) : '' });
}

function indexPage() {
  const list = posts.length
    ? `<ul class="post-list">
${posts
  .map(
    (p) => `  <li><a href="${url(postPath(p))}"${firstPhoto(p) ? ' class="has-thumb"' : ''}>
    ${firstPhoto(p) ? `<span class="thumb"><img src="${url(photoPath(p, firstPhoto(p)))}" alt="" loading="lazy" decoding="async"></span>` : ''}
    <span class="post-list-body">
    <span class="post-theme">${esc(THEME[p.theme])}</span>
    <span class="post-list-title">${esc(p.title)}</span>
    <span class="post-list-meta">${jstDate(p.publish_at)} ・ ${esc([...new Set(p.spots.map((s) => s.area.split('・')[0]))].slice(0, 3).join('／'))}</span>
    </span>
  </a></li>`,
  )
  .join('\n')}
</ul>
${posts.some(firstPhoto) ? `<p class="disclaimer">${esc(NOTICE)}。</p>` : ''}`
    : '<p class="empty">特集はまもなく公開します。TikTok・Instagramをフォローしてお待ちください。</p>';
  const body = `<section class="hero">
  <h1 class="hero-logo">${esc(CONFIG.site_name)}</h1>
  <p>${esc(CONFIG.title_keywords)}</p>
  <p class="hero-sub">TikTok・Instagram「${esc(CONFIG.sns_name)}」の動画で紹介したスポットの料金・営業時間・定休日・地図をここにまとめています。</p>
</section>
<section>
  <h2 class="section-title">新着の特集</h2>
  ${list}
</section>`;
  return layout({ title: '', description: CONFIG.description, pathName: '/', body });
}

function aboutPage() {
  const body = `<article class="post about">
  <h1>このサイトについて</h1>
  <p>「${esc(CONFIG.site_name)}」は、福岡のデート・おでかけスポットを紹介するTikTok・Instagramアカウント「${esc(CONFIG.sns_name)}」（${esc(CONFIG.handle)}）の公式まとめサイトです。動画で紹介したスポットの料金目安・営業時間・定休日・地図をまとめています。</p>
  <h2>掲載情報について</h2>
  <p>掲載情報は各スポットに記載の「情報確認日」時点のものです。料金・営業時間・定休日は変更されることがあります。お出かけ前に公式サイト等で最新の情報をご確認ください。</p>
  <h2>写真について</h2>
  <p>動画およびこのサイトに掲載している写真はイメージです（AI生成画像を含みます）。実際の様子とは異なる場合がありますので、各スポットの公式情報もあわせてご確認ください。</p>
  <h2>掲載内容の修正・掲載のご相談</h2>
  <p>情報の誤りのご指摘や掲載に関するご相談は、TikTokまたはInstagramのDMからご連絡ください。</p>
  ${followBox()}
</article>`;
  return layout({ title: 'このサイトについて', description: CONFIG.description, pathName: '/about/', body });
}

function notFoundPage() {
  const body = `<article class="post"><h1>ページが見つかりません</h1>
  <p>お探しのページは移動または削除された可能性があります。</p>
  <p class="back"><a href="${url('/')}">← 特集一覧へ</a></p></article>`;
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
write('index.html', indexPage());
write('about/index.html', aboutPage());
write('404.html', notFoundPage());
for (const p of posts) {
  write(`p/${slugOf(p)}/index.html`, postPage(p));
  for (const s of p.spots) {
    if (!s.photo) continue;
    const dest = path.join(OUT, 'photos', p.id, s.photo);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(PHOTO_DIR, p.id, s.photo), dest);
  }
}
write('.nojekyll', '');
if (SITE_URL && !preview) {
  const urls = ['/', '/about/', ...posts.map(postPath)];
  write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${esc(abs(u))}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
  );
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${abs('/sitemap.xml')}\n`);
}

console.log(`✓ dist/ に出力しました（特集 ${posts.length}件${preview ? '・プレビュー' : ''}、基準時刻 ${now.toISOString()}）`);
