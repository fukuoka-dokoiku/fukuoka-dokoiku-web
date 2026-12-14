// WKD FUKUOKA — 特集一覧の絞り込み・表示切替・ページ送り、特集ページの共有
(function () {
  'use strict';

  // ---------- 共有ボタン ----------
  document.querySelectorAll('[data-share]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var data = { title: document.title, url: location.href };
      if (navigator.share) {
        navigator.share(data).catch(function () {});
        return;
      }
      if (navigator.clipboard) {
        navigator.clipboard.writeText(location.href).then(function () {
          var done = document.querySelector('.share-done');
          if (done) { done.hidden = false; setTimeout(function () { done.hidden = true; }, 2500); }
        });
      }
    });
  });

  // ---------- スポット一覧（キーワード・エリア・条件で絞り込み） ----------
  var spotList = document.getElementById('spot-cards');
  if (spotList) {
    var items = Array.prototype.slice.call(spotList.children);
    var sq = document.getElementById('spot-q');
    var sa = document.getElementById('spot-area');
    var tagBtns = Array.prototype.slice.call(document.querySelectorAll('[data-tag]'));
    var sp = new URLSearchParams(location.search);
    var st = { q: sp.get('q') || '', area: sp.get('area') || '', tags: (sp.get('tag') || '').split(',').filter(Boolean) };
    var runSpots = function () {
      var words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
      var n = 0;
      items.forEach(function (li) {
        var d = li.dataset;
        var tags = d.tags ? d.tags.split('|') : [];
        var ok = (!st.area || d.ward === st.area) &&
          st.tags.every(function (t) { return tags.indexOf(t) >= 0; }) &&
          words.every(function (w) { return d.text.indexOf(w) >= 0; });
        li.hidden = !ok;
        if (ok) n++;
      });
      document.getElementById('spot-count').textContent = String(n);
      document.getElementById('spot-none').hidden = n > 0;
      tagBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(st.tags.indexOf(b.dataset.tag) >= 0)); });
      var p = new URLSearchParams();
      if (st.q) p.set('q', st.q);
      if (st.area) p.set('area', st.area);
      if (st.tags.length) p.set('tag', st.tags.join(','));
      var qs = p.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    };
    sq.value = st.q; sa.value = st.area;
    sq.addEventListener('input', function () { st.q = sq.value.trim(); runSpots(); });
    sa.addEventListener('change', function () { st.area = sa.value; runSpots(); });
    tagBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var i = st.tags.indexOf(b.dataset.tag);
        if (i >= 0) st.tags.splice(i, 1); else st.tags.push(b.dataset.tag);
        runSpots();
      });
    });
    runSpots();
  }

  // ---------- 特集一覧 ----------
  var list = document.getElementById('cards');
  if (!list) return;
  var PER_PAGE = 12;
  var cards = Array.prototype.slice.call(list.querySelectorAll('.card'));
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  var area = document.getElementById('area');
  var free = document.getElementById('free');
  var count = document.getElementById('result-count');
  var none = document.getElementById('no-result');
  var pager = document.getElementById('pager');
  var active = document.getElementById('active-filter');
  var viewBtns = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));

  var params = new URLSearchParams(location.search);
  var state = {
    theme: params.get('theme') || '',
    area: params.get('area') || '',
    free: params.get('free') === '1',
    tag: params.get('tag') || '',
    q: (params.get('q') || '').trim(),
    page: 1,
  };

  function syncControls() {
    tabs.forEach(function (t) { t.setAttribute('aria-pressed', String(t.dataset.theme === state.theme)); });
    if (area) area.value = state.area;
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

  function matches(card) {
    var d = card.dataset;
    if (state.theme && d.theme !== state.theme) return false;
    if (state.area && d.wards.split('|').indexOf(state.area) < 0) return false;
    var tags = d.tags ? d.tags.split('|') : [];
    if (state.free && tags.indexOf('無料') < 0) return false;
    if (state.tag && tags.indexOf(state.tag) < 0) return false;
    if (state.q) {
      var words = state.q.toLowerCase().split(/\s+/);
      for (var i = 0; i < words.length; i++) if (d.text.indexOf(words[i]) < 0) return false;
    }
    return true;
  }

  function writeUrl() {
    var p = new URLSearchParams();
    if (state.theme) p.set('theme', state.theme);
    if (state.area) p.set('area', state.area);
    if (state.free) p.set('free', '1');
    if (state.tag) p.set('tag', state.tag);
    if (state.q) p.set('q', state.q);
    if (state.page > 1) p.set('page', String(state.page));
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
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
    if (!keepPage) state.page = 1;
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
    writeUrl();
  }

  tabs.forEach(function (t) {
    t.addEventListener('click', function () { state.theme = t.dataset.theme; update(); });
  });
  if (area) area.addEventListener('change', function () { state.area = area.value; update(); });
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
