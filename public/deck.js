(function () {
  const stage = document.getElementById('stage');
  const slides = Array.from(document.querySelectorAll('.slide'));
  const progress = document.getElementById('progress');
  const counter = document.getElementById('counter');
  const notesPanel = document.getElementById('notesPanel');
  const toastEl = document.getElementById('toast');
  let current = 0;

  // ---------- escala do palco ----------
  function fit() {
    const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.setProperty('--s', s);
  }
  window.addEventListener('resize', fit);
  fit();

  // ---------- navegação ----------
  function go(n) {
    current = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach((s, i) => {
      s.classList.toggle('is-active', i === current);
      s.setAttribute('aria-hidden', i === current ? 'false' : 'true');
    });
    progress.style.width = `${((current + 1) / slides.length) * 100}%`;
    counter.textContent = `${current + 1} / ${slides.length}`;
    history.replaceState(null, '', `#${current + 1}`);
    renderNotes();
    document.dispatchEvent(new CustomEvent('slidechange', { detail: { slide: slides[current] } }));
  }
  const next = () => go(current + 1);
  const prev = () => go(current - 1);

  function renderNotes() {
    const s = slides[current];
    const n = s.querySelector('.notes');
    document.getElementById('notesTitle').textContent = `${current + 1}. ${s.dataset.title || ''}`;
    document.getElementById('notesText').textContent = n ? n.textContent.trim() : '';
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, textarea')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter':
        e.preventDefault(); next(); break;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace':
        e.preventDefault(); prev(); break;
      case 'Home': go(0); break;
      case 'End': go(slides.length - 1); break;
      case 'f': case 'F':
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
        break;
      case 'n': case 'N': notesPanel.hidden = !notesPanel.hidden; break;
      case 'p': case 'P': document.dispatchEvent(new CustomEvent('animtoggle')); break;
      case 'R': if (e.shiftKey) admin('reset', 'Votos zerados'); break;
      case 'C': if (e.shiftKey) {
        const st = pollState.get(currentPollId());
        const isOpen = !st || st.open;
        admin(isOpen ? 'close' : 'open', isOpen ? 'Votação fechada' : 'Votação aberta');
      } break;
    }
  });
  document.getElementById('nextBtn').addEventListener('click', next);
  document.getElementById('prevBtn').addEventListener('click', prev);

  // swipe no celular/tablet
  let tx = null;
  document.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (tx === null) return;
    const dx = e.changedTouches[0].clientX - tx;
    if (Math.abs(dx) > 60) (dx < 0 ? next : prev)();
    tx = null;
  });

  // ---------- botão copiar nos blocos de código ----------
  document.querySelectorAll('pre.code').forEach((pre) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'copy'; b.textContent = 'Copiar';
    b.addEventListener('click', async () => {
      const text = pre.querySelector('code').innerText.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n').trim();
      try { await navigator.clipboard.writeText(text); b.textContent = 'Copiado'; }
      catch { b.textContent = 'Falhou'; }
      setTimeout(() => { b.textContent = 'Copiar'; }, 1500);
    });
    pre.appendChild(b);
  });

  // ---------- enquetes ao vivo ----------
  const COLORS = ['#22e3f5', '#ff5fcb', '#ffffff', '#000212'];
  const TEXT_COLORS = ['#000212', '#000212', '#000212', '#ffffff'];
  const pollViews = new Map();   // id -> { slide, pie, legend, total, status }
  const pollState = new Map();   // id -> último snapshot
  slides.filter((s) => s.dataset.poll).forEach((slide) => {
    pollViews.set(slide.dataset.poll, {
      pie: createPie(slide.querySelector('.pie'), { colors: COLORS, textColors: TEXT_COLORS }),
      legend: slide.querySelector('.legend'),
      total: slide.querySelector('.vote-total b'),
      status: slide.querySelector('.vote-status'),
    });
  });
  const currentPollId = () => slides[current].dataset.poll || null;

  function renderPoll(snap) {
    pollState.set(snap.id, snap);
    const v = pollViews.get(snap.id);
    if (!v) return;
    v.pie.update(snap);
    v.total.textContent = snap.total;
    v.legend.innerHTML = '';
    snap.options.forEach((o, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="sw" style="background:${COLORS[i]};${i === 3 ? 'outline:2px solid #fff;outline-offset:-2px' : ''}"></span>
        <span class="pct">${pct(o.count, snap.total)}%</span>
        <span class="lbl"></span>`;
      li.querySelector('.lbl').append(o.label + ' ');
      const cnt = document.createElement('span');
      cnt.className = 'cnt';
      cnt.textContent = `(${o.count})`;
      li.querySelector('.lbl').append(cnt);
      v.legend.appendChild(li);
    });
    v.status.hidden = snap.open;
    v.status.textContent = 'Votação encerrada';
  }

  const isServed = location.protocol.startsWith('http');
  let adminEnabled = false;
  let liveMode = 'sse'; // 'sse' (servidor local) ou 'poll' (Vercel)

  async function setupVoteLink() {
    let voteUrl = isServed ? `${location.origin}/votar` : null;
    if (isServed) {
      try {
        const cfg = await (await fetch('/api/config')).json();
        if (cfg.voteUrl) voteUrl = cfg.voteUrl;
        adminEnabled = cfg.adminEnabled;
        if (cfg.live) liveMode = cfg.live;
      } catch { /* servidor offline */ }
    }
    document.querySelectorAll('.slide[data-poll]').forEach((slide) => {
      const urlEl = slide.querySelector('.vote-url');
      if (!voteUrl) { urlEl.textContent = 'Rode "npm start" para habilitar a votação'; return; }
      const pollUrl = `${voteUrl}/${slide.dataset.poll}`;
      // host e caminho em linhas separadas, para o caminho nunca quebrar no meio
      const u = new URL(pollUrl);
      const host = document.createElement('span');
      host.className = 'vote-host'; host.textContent = u.host;
      const path = document.createElement('span');
      path.className = 'vote-path'; path.textContent = u.pathname;
      urlEl.replaceChildren(host, path);
      if (window.QRCode) {
        new QRCode(slide.querySelector('.qr'), {
          text: pollUrl, width: 264, height: 264, colorDark: '#000212', colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.M,
        });
      }
    });
  }

  function connect() {
    if (!isServed) return;
    if (liveMode === 'sse') {
      const es = new EventSource('/api/stream');
      es.onmessage = (ev) => JSON.parse(ev.data).polls.forEach(renderPoll);
      return;
    }
    // Vercel: sem conexão aberta; consulta o resultado (cacheado 1s na CDN)
    const tick = async () => {
      try { (await (await fetch('/api/results')).json()).polls.forEach(renderPoll); } catch { /* tenta de novo */ }
      setTimeout(tick, 1000);
    };
    tick();
  }

  async function admin(action, okMsg) {
    if (!adminEnabled) return toast('Defina ADMIN_TOKEN no servidor para usar este atalho');
    const pollId = currentPollId();
    if (!pollId) return toast('Vá até um slide de enquete para usar este atalho');
    let token = null;
    try { token = sessionStorage.getItem('adminToken'); } catch { /* sem storage */ }
    if (!token) token = prompt('Token de admin:');
    if (!token) return;
    const r = await fetch(`/api/admin/${action}?poll=${encodeURIComponent(pollId)}`, { method: 'POST', headers: { 'x-admin-token': token } });
    if (r.ok) {
      try { sessionStorage.setItem('adminToken', token); } catch { /* ok */ }
      renderPoll(await r.json());
      toast(okMsg);
    } else {
      try { sessionStorage.removeItem('adminToken'); } catch { /* ok */ }
      toast('Token inválido');
    }
  }

  // QR codes fixos (ex.: LinkedIn no slide whoami)
  if (window.QRCode) document.querySelectorAll('[data-qr]').forEach((el) => {
    new QRCode(el, { text: el.dataset.qr, width: 280, height: 280, colorDark: '#000212', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
  });

  setupVoteLink().then(connect);

  // ---------- animação da atualização atômica ----------
  document.querySelectorAll('.slide[data-anim="atomic"]').forEach((slide) => {
    const items = Array.from(slide.querySelectorAll('.upd-steps li'));
    const playBtn = slide.querySelector('.upd-play');
    const LAST = items.length - 1;
    const STEP_MS = 2800;
    const END_PAUSE_MS = 4000;
    let step = 0;
    let timer = null;
    let playing = false;

    function show(n) {
      step = n;
      slide.dataset.step = n;
      for (let k = 1; k <= LAST; k++) slide.classList.toggle(`ge${k}`, n >= k);
      items.forEach((li, i) => {
        li.classList.toggle('on', i === n);
        li.classList.toggle('done', i < n);
      });
    }
    function tick() {
      if (!playing) return;
      if (step < LAST) { show(step + 1); timer = setTimeout(tick, STEP_MS); }
      else { timer = setTimeout(() => { show(0); timer = setTimeout(tick, STEP_MS); }, END_PAUSE_MS); }
    }
    function play() {
      clearTimeout(timer); playing = true; playBtn.textContent = 'Pausar';
      if (step === LAST) show(0);
      timer = setTimeout(tick, STEP_MS);
    }
    function pause() { clearTimeout(timer); playing = false; playBtn.textContent = 'Reproduzir'; }

    items.forEach((li, i) => li.querySelector('button').addEventListener('click', () => { pause(); show(i); }));
    playBtn.addEventListener('click', () => (playing ? pause() : play()));

    document.addEventListener('slidechange', (e) => {
      if (e.detail.slide === slide) { show(0); play(); }
      else { pause(); show(0); }
    });
    document.addEventListener('animtoggle', () => {
      if (slides[current] === slide) (playing ? pause() : play());
    });
    show(0);
  });

  // ---------- início ----------
  const fromHash = parseInt(location.hash.slice(1), 10);
  go(Number.isFinite(fromHash) ? fromHash - 1 : 0);
})();
