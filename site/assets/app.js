// WKD FUKUOKA — 特集一覧・スポット一覧の絞り込み（キーワード・エリア階層・ジャンル・条件）、表示切替、ページ送り、共有
(function () {
  'use strict';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var split = function (v) { return v ? v.split('|') : []; };

  // ---------- 共有ボタン ----------
  $$('[data-share]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var data = { title: document.title, url: location.href };
      if (navigator.share) { navigator.share(data).catch(function () {}); return; }
      if (navigator.clipboard) {
        navigator.clipboard.writeText(location.href).then(function () {
          var done = $('.share-done');
          if (done) { done.hidden = false; setTimeout(function () { done.hidden = true; }, 2500); }
        });
      }
    });
  });

  // ---------- アフィリエイト（PR）リンクのクリックを GoatCounter に記録（どのスポット・どの予約サイトが押されたか） ----------
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-aff]');
    if (!a || !window.goatcounter || !window.goatcounter.count) return;
    window.goatcounter.count({ path: 'aff/' + a.getAttribute('data-aff'), title: a.textContent.trim(), event: true });
  });

  // ---------- 保存（ハート）：この端末の localStorage にだけ保存する ----------
  var SAVE_KEY = 'wkd-saved-spots';
  var readSaved = function () { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || []; } catch (e) { return []; } };
  var writeSaved = function (list) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(list)); } catch (e) {} };
  var paintSaved = function () {
    var ids = readSaved().map(function (x) { return x.id; });
    $$('[data-save]').forEach(function (b) {
      var d; try { d = JSON.parse(b.getAttribute('data-save')); } catch (e) { return; }
      var on = ids.indexOf(d.id) >= 0;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', d.name + (on ? 'の保存を外す' : 'を保存'));
      var label = $('[data-save-label]', b);
      if (label) label.textContent = on ? '保存済み' : '保存';
    });
    $$('[data-saved-count]').forEach(function (el) { el.textContent = ids.length ? String(ids.length) : ''; });
  };
  var toast = function (text, href) {
    var t = $('#save-toast');
    if (!t) { t = document.createElement('div'); t.id = 'save-toast'; t.className = 'save-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.innerHTML = '';
    t.appendChild(document.createTextNode(text));
    if (href) { var a = document.createElement('a'); a.href = href; a.textContent = '一覧を見る'; t.appendChild(a); }
    t.classList.add('is-on');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('is-on'); }, 2600);
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-save]');
    if (!b) return;
    e.preventDefault();
    var d; try { d = JSON.parse(b.getAttribute('data-save')); } catch (err) { return; }
    var list = readSaved();
    var i = list.findIndex(function (x) { return x.id === d.id; });
    if (i >= 0) { list.splice(i, 1); toast('保存を外しました'); } else { list.unshift(d); toast('保存しました', (document.querySelector('link[rel=icon]').getAttribute('href') || '').replace(/assets\/logo\.svg$/, 'saved/')); }
    writeSaved(list);
    paintSaved();
    if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: 'save/' + d.id, title: d.name, event: true });
  });
  paintSaved();
  // 保存したスポットのページ
  var savedList = $('#saved-list');
  if (savedList) {
    var drawSaved = function () {
      var list = readSaved();
      savedList.textContent = '';
      $('#saved-empty').hidden = list.length > 0;
      list.forEach(function (d) {
        var li = document.createElement('li');
        var wrap = document.createElement('div'); wrap.className = 'spot-tile-wrap';
        var a = document.createElement('a'); a.className = 'spot-tile'; a.href = d.url;
        var ph = document.createElement('span'); ph.className = 'spot-tile-photo-wrap';
        var box = document.createElement('div'); box.className = 'spot-tile-photo' + (d.img ? '' : ' noimg');
        if (d.img) { var im = document.createElement('img'); im.src = d.img; im.alt = ''; im.loading = 'lazy'; box.appendChild(im); }
        else { var nm = document.createElement('span'); nm.className = 'noimg-name'; nm.textContent = d.name; box.appendChild(nm); box.style.setProperty('--dot', '#167da7'); }
        ph.appendChild(box); a.appendChild(ph);
        var n = document.createElement('span'); n.className = 'spot-tile-name'; n.textContent = d.name; a.appendChild(n);
        var m = document.createElement('span'); m.className = 'spot-tile-meta'; m.textContent = d.place; a.appendChild(m);
        var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'heart'; btn.setAttribute('data-save', JSON.stringify(d)); btn.setAttribute('aria-pressed', 'true');
        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';
        wrap.appendChild(a); wrap.appendChild(btn); li.appendChild(wrap); savedList.appendChild(li);
      });
    };
    drawSaved();
    savedList.addEventListener('click', function () { setTimeout(drawSaved, 0); });
  }

  // ---------- 地図：タップしてから読み込む（ページを重くしない） ----------
  $$('.map-box').forEach(function (box) {
    var b = $('.map-load', box);
    if (!b) return;
    b.addEventListener('click', function () {
      var f = document.createElement('iframe');
      f.src = box.getAttribute('data-map'); f.title = '地図'; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer-when-downgrade';
      box.textContent = ''; box.appendChild(f); box.classList.add('is-loaded');
    });
  });

  // ---------- 特集ページ：いま見ているスポットの番号を光らせる ----------
  var navLinks = $$('[data-spot-nav]');
  if (navLinks.length && 'IntersectionObserver' in window) {
    var mark = function (n) {
      navLinks.forEach(function (a) {
        var on = a.getAttribute('data-spot-nav') === n;
        a.classList.toggle('is-current', on);
        if (on && a.parentNode.scrollTo) a.parentNode.scrollTo({ left: a.offsetLeft - 20, behavior: 'smooth' });
      });
    };
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) mark(e.target.id.replace('spot-', '')); });
    }, { rootMargin: '-40% 0px -55% 0px' });
    $$('.spot[id^="spot-"]').forEach(function (el) { io.observe(el); });
  }

  // ---------- シーンで探す（トップのタブ） ----------
  var sceneTabs = $$('.scene-tabs [role="tab"]');
  var pickScene = function (t, focus) {
    sceneTabs.forEach(function (x) {
      var on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      $('#' + x.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) t.focus();
  };
  sceneTabs.forEach(function (t, i) {
    t.addEventListener('click', function () { pickScene(t); });
    t.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); pickScene(sceneTabs[(i + d + sceneTabs.length) % sceneTabs.length], true); }
    });
  });

  // ---------- 絞り込みパネル（エリア：県→市町村→区、ジャンル：大分類→小分類） ----------
  // place は1つだけ選ぶ（"" = 福岡県すべて、"福岡市"、"福岡市/東区"）。cats は複数選べる（どれかに当てはまれば表示）
  function FilterPanel(params, onChange) {
    var panel = $('#fpanel');
    if (!panel) return null;
    var st = { place: params.get('place') || '', cats: (params.get('cat') || '').split(',').filter(Boolean) };
    var placeBtns = $$('[data-place]', panel);
    var smallBoxes = $$('[data-cat]', panel);
    var bigBoxes = $$('[data-cat-big]', panel);

    var api = {
      state: st,
      matchPlace: function (d, place) { var p = place === undefined ? st.place : place; return !p || split(d.places).indexOf(p) >= 0; },
      matchCats: function (d, cats) {
        var c = cats || st.cats;
        if (!c.length) return true;
        var mine = split(d.cats);
        return c.some(function (k) { return mine.indexOf(k) >= 0; });
      },
      // base：パネル以外の条件（キーワード・テーマなど）に合うか。件数はそれに合わせて数え直す
      updateCounts: function (items, base) {
        var pool = items.filter(function (el) { return base(el.dataset); });
        $$('[data-count-place]', panel).forEach(function (el) {
          var key = el.getAttribute('data-count-place');
          var n = pool.filter(function (it) { return api.matchPlace(it.dataset, key) && api.matchCats(it.dataset); }).length;
          el.textContent = String(n);
          el.parentNode.classList.toggle('is-zero', n === 0);
        });
        $$('[data-count-cat]', panel).forEach(function (el) {
          var key = el.getAttribute('data-count-cat');
          var n = pool.filter(function (it) { return api.matchPlace(it.dataset) && split(it.dataset.cats).indexOf(key) >= 0; }).length;
          el.textContent = String(n);
          el.parentNode.classList.toggle('is-zero', n === 0);
        });
        $$('[data-count-big]', panel).forEach(function (el) {
          var big = el.getAttribute('data-count-big') + '/';
          var n = pool.filter(function (it) { return api.matchPlace(it.dataset) && split(it.dataset.cats).some(function (k) { return k.indexOf(big) === 0; }); }).length;
          el.textContent = String(n);
        });
      },
      sync: function (resultCount) {
        placeBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-place') === st.place)); });
        if (st.place) { // 選んだ区がある市は開いておく
          var city = st.place.split('/')[0];
          var li = $('[data-place="' + city + '"]', panel);
          if (li && li.closest('.fp-has-sub') && st.place.indexOf('/') > 0) open(li.closest('.fp-has-sub'), true);
        }
        smallBoxes.forEach(function (c) { c.checked = st.cats.indexOf(c.getAttribute('data-cat')) >= 0; });
        bigBoxes.forEach(function (b) {
          var mine = smallBoxes.filter(function (c) { return c.getAttribute('data-cat').indexOf(b.getAttribute('data-cat-big') + '/') === 0; });
          var on = mine.filter(function (c) { return c.checked; }).length;
          b.checked = on > 0 && on === mine.length;
          b.indeterminate = on > 0 && on < mine.length;
        });
        var chosen = [];
        if (st.place) chosen.push(st.place.replace('/', ' '));
        if (st.cats.length) chosen.push('ジャンル' + st.cats.length);
        $('#fp-chosen').textContent = chosen.join('・');
        $('#fp-result').textContent = String(resultCount);
      },
      write: function (p) {
        if (st.place) p.set('place', st.place);
        if (st.cats.length) p.set('cat', st.cats.join(','));
      },
      clear: function () { st.place = ''; st.cats = []; },
      active: function () { return !!st.place || st.cats.length > 0; },
    };
    function open(li, yes) {
      var t = $('.fp-toggle', li);
      var sub = $('.fp-sub', li);
      t.setAttribute('aria-expanded', String(yes));
      sub.hidden = !yes;
      li.classList.toggle('is-open', yes);
    }
    placeBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        st.place = b.getAttribute('data-place');
        var li = b.closest('.fp-has-sub');
        if (li && st.place.indexOf('/') < 0) open(li, true); // 市を選んだら区を開く
        onChange();
      });
    });
    $$('.fp-toggle', panel).forEach(function (t) {
      t.addEventListener('click', function () { var li = t.closest('.fp-has-sub'); open(li, t.getAttribute('aria-expanded') !== 'true'); });
    });
    smallBoxes.forEach(function (c) {
      c.addEventListener('change', function () {
        var k = c.getAttribute('data-cat');
        st.cats = st.cats.filter(function (x) { return x !== k; });
        if (c.checked) st.cats.push(k);
        onChange();
      });
    });
    bigBoxes.forEach(function (b) {
      b.addEventListener('change', function () {
        var big = b.getAttribute('data-cat-big') + '/';
        st.cats = st.cats.filter(function (x) { return x.indexOf(big) !== 0; });
        if (b.checked) smallBoxes.forEach(function (c) { if (c.getAttribute('data-cat').indexOf(big) === 0) st.cats.push(c.getAttribute('data-cat')); });
        onChange();
      });
    });
    $('#fp-clear').addEventListener('click', function () { api.clear(); onChange(); });
    $('#fp-close').addEventListener('click', function () {
      panel.open = false;
      var target = $('#cards') || $('#spot-cards');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    if (api.active()) panel.open = true;
    return api;
  }

  function writeUrl(p) {
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  // ---------- スポット一覧（検索カード・3つの絞り込み・並び替え・もっと見る） ----------
  var spotList = $('#spot-cards');
  if (spotList) {
    var SPOT_STEP = 24;
    var items = Array.prototype.slice.call(spotList.children);
    var sq = $('#spot-q');
    var tagBtns = $$('[data-tag]');
    var tagRow = $('#spot-tags');
    var sortBtns = $$('[data-sort]');
    var sp = new URLSearchParams(location.search);
    var st = { q: sp.get('q') || '', tags: (sp.get('tag') || '').split(',').filter(Boolean), sort: sp.get('sort') || 'new', shown: SPOT_STEP };
    var fp;
    var base = function (d) {
      var words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
      var tags = split(d.tags);
      return st.tags.every(function (t) { return tags.indexOf(t) >= 0; }) && words.every(function (w) { return d.text.indexOf(w) >= 0; });
    };
    var sorters = {
      // 写真のあるスポットを先に（名前順はそのまま）
      new: function (a, b) { return b.dataset.img - a.dataset.img || b.dataset.new - a.dataset.new; },
      pop: function (a, b) { return b.dataset.img - a.dataset.img || b.dataset.pop - a.dataset.pop || b.dataset.new - a.dataset.new; },
      name: function (a, b) { return a.dataset.name.localeCompare(b.dataset.name, 'ja'); },
    };
    if (!sorters[st.sort]) st.sort = 'new';
    var chip = function (label, clear) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chosen-chip'; b.textContent = label; b.setAttribute('aria-label', label + ' の条件を外す');
      b.addEventListener('click', function () { clear(); st.shown = SPOT_STEP; runSpots(); });
      return b;
    };
    var runSpots = function () {
      items.sort(sorters[st.sort]).forEach(function (li) { spotList.appendChild(li); });
      var hits = items.filter(function (li) { var d = li.dataset; return base(d) && (!fp || (fp.matchPlace(d) && fp.matchCats(d))); });
      items.forEach(function (li) { li.hidden = true; });
      hits.slice(0, st.shown).forEach(function (li) { li.hidden = false; });
      var n = hits.length;
      $('#spot-count').textContent = String(n);
      $('#spot-none').hidden = n > 0;
      var shown = Math.min(st.shown, n);
      $('#spot-more').hidden = n <= SPOT_STEP;
      $('#more-shown').textContent = String(shown);
      $('#more-total').textContent = String(n);
      $('#more-fill').style.width = (n ? (shown / n) * 100 : 0) + '%';
      $('#more-btn').hidden = shown >= n;
      tagBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(st.tags.indexOf(b.dataset.tag) >= 0)); });
      sortBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.sort === st.sort)); });
      if (fp) { fp.updateCounts(items, base); fp.sync(n); }
      // 選んでいる条件を「×」付きのチップで見せる
      var box = $('#chosen-chips');
      box.textContent = '';
      if (fp && fp.state.place) box.appendChild(chip(fp.state.place.replace('/', ' '), function () { fp.state.place = ''; }));
      if (fp) fp.state.cats.forEach(function (c) { box.appendChild(chip(c.split('/')[1], function () { fp.state.cats = fp.state.cats.filter(function (x) { return x !== c; }); })); });
      st.tags.forEach(function (t) { box.appendChild(chip(t, function () { st.tags = st.tags.filter(function (x) { return x !== t; }); })); });
      $$('.search-btn').forEach(function (b) {
        var k = b.dataset.open;
        var on = k === 'area' ? !!(fp && fp.state.place) : k === 'genre' ? !!(fp && fp.state.cats.length) : st.tags.length > 0;
        b.classList.toggle('is-on', on);
      });
      var p = new URLSearchParams();
      if (st.q) p.set('q', st.q);
      if (fp) fp.write(p);
      if (st.tags.length) p.set('tag', st.tags.join(','));
      if (st.sort !== 'new') p.set('sort', st.sort);
      writeUrl(p);
    };
    var reset = function () { st.shown = SPOT_STEP; runSpots(); };
    fp = FilterPanel(sp, reset);
    sq.value = st.q;
    sq.addEventListener('input', function () { st.q = sq.value.trim(); reset(); });
    tagBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var i = st.tags.indexOf(b.dataset.tag);
        if (i >= 0) st.tags.splice(i, 1); else st.tags.push(b.dataset.tag);
        reset();
      });
    });
    sortBtns.forEach(function (b) { b.addEventListener('click', function () { st.sort = b.dataset.sort; reset(); }); });
    $('#more-btn').addEventListener('click', function () { st.shown += SPOT_STEP; runSpots(); });
    // エリア・ジャンル：絞り込みパネルを開いてその段へ。条件：条件のボタン列を出し入れ
    $$('.search-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.open === 'tags') {
          tagRow.hidden = !tagRow.hidden;
          b.setAttribute('aria-expanded', String(!tagRow.hidden));
          return;
        }
        var panel = $('#fpanel');
        panel.open = true;
        var sec = $('.fp-sec[aria-label="' + (b.dataset.open === 'area' ? 'エリア' : 'ジャンル') + '"]', panel);
        (sec || panel).scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    if (st.tags.length) { tagRow.hidden = false; $('[data-open="tags"]').setAttribute('aria-expanded', 'true'); }
    runSpots();
  }

  // ---------- 特集一覧 ----------
  var list = $('#cards');
  if (!list) return;
  var PER_PAGE = 12;
  var cards = $$('.card', list);
  var tabs = $$('.tab[data-theme]');
  var free = $('#free');
  var count = $('#result-count');
  var none = $('#no-result');
  var pager = $('#pager');
  var active = $('#active-filter');
  var viewBtns = $$('[data-view]');

  var params = new URLSearchParams(location.search);
  var state = {
    theme: params.get('theme') || '',
    free: params.get('free') === '1',
    tag: params.get('tag') || '',
    q: (params.get('q') || '').trim(),
    page: 1,
  };
  var panel;

  function base(d) {
    if (state.theme && d.theme !== state.theme) return false;
    var tags = split(d.tags);
    if (state.free && tags.indexOf('無料') < 0) return false;
    if (state.tag && tags.indexOf(state.tag) < 0) return false;
    if (state.q) {
      var words = state.q.toLowerCase().split(/\s+/);
      for (var i = 0; i < words.length; i++) if (d.text.indexOf(words[i]) < 0) return false;
    }
    return true;
  }
  function matches(card) { var d = card.dataset; return base(d) && (!panel || (panel.matchPlace(d) && panel.matchCats(d))); }

  function syncControls() {
    tabs.forEach(function (t) { t.setAttribute('aria-pressed', String(t.dataset.theme === state.theme)); });
    if (free) free.checked = state.free;
    var parts = [];
    if (state.q) parts.push('「' + state.q + '」');
    if (state.tag) parts.push('#' + state.tag);
    if (parts.length) {
      active.hidden = false;
      active.textContent = parts.join(' ') + ' で絞り込み中';
      var clear = document.createElement('button');
      clear.type = 'button';
      clear.textContent = '解除';
      clear.addEventListener('click', function () { state.q = ''; state.tag = ''; update(); });
      active.appendChild(clear);
    } else {
      active.hidden = true;
      active.textContent = '';
    }
  }

  function renderPager(pages) {
    pager.innerHTML = '';
    pager.hidden = pages <= 1;
    for (var n = 1; n <= pages; n++) {
      (function (n) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = String(n);
        b.setAttribute('aria-label', n + 'ページ目');
        if (n === state.page) b.setAttribute('aria-current', 'page');
        b.addEventListener('click', function () { state.page = n; update(true); list.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
        pager.appendChild(b);
      })(n);
    }
  }

  function update(keepPage) {
    if (keepPage !== true) state.page = 1;
    var hits = cards.filter(matches);
    var pages = Math.max(1, Math.ceil(hits.length / PER_PAGE));
    if (state.page > pages) state.page = pages;
    var from = (state.page - 1) * PER_PAGE;
    cards.forEach(function (c) { c.hidden = true; });
    hits.slice(from, from + PER_PAGE).forEach(function (c) { c.hidden = false; });
    count.textContent = String(hits.length);
    none.hidden = hits.length > 0;
    renderPager(hits.length ? pages : 0);
    syncControls();
    if (panel) { panel.updateCounts(cards, base); panel.sync(hits.length); }
    var p = new URLSearchParams();
    if (state.theme) p.set('theme', state.theme);
    if (panel) panel.write(p);
    if (state.free) p.set('free', '1');
    if (state.tag) p.set('tag', state.tag);
    if (state.q) p.set('q', state.q);
    if (state.page > 1) p.set('page', String(state.page));
    writeUrl(p);
  }

  panel = FilterPanel(params, update);
  tabs.forEach(function (t) { t.addEventListener('click', function () { state.theme = t.dataset.theme; update(); }); });
  if (free) free.addEventListener('change', function () { state.free = free.checked; update(); });

  function setView(view) {
    list.classList.toggle('cards-list', view === 'list');
    list.classList.toggle('cards-tile', view !== 'list');
    viewBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.view === view)); });
    try { localStorage.setItem('wkd-view', view); } catch (e) {}
  }
  viewBtns.forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.view); }); });
  try { setView(localStorage.getItem('wkd-view') || 'tile'); } catch (e) { setView('tile'); }

  state.page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
  update(true);
})();
