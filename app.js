(function () {
  'use strict';

  var S = window.Sorteio;
  var KEY = 'sorteio-times:v1';
  var SPEED_MS = { dramatico: 1800, normal: 900, rapido: 250 };
  var FORMATS = {
    dupla: { label: 'Dupla', plural: 'duplas', size: 2 },
    quarteto: { label: 'Quarteto', plural: 'quartetos', size: 4 }
  };
  var STEPS = ['Formato', 'Inscrição', 'Sorteio'];
  var MAX_NAME = 40;

  var app = document.getElementById('app');
  var live = document.getElementById('live');
  var toastEl = document.getElementById('toast');

  var revealTimer = null;
  var revealing = false;
  var animate = false;      // true logo após sortear: a próxima renderização anima
  var pendingFocus = false;
  var onCover = true;           // a capa aparece a cada abertura da página
  var openListOnRender = false; // abre o modal ao entrar na inscrição com tudo vazio
  var draft = '';           // texto digitado e ainda não adicionado à lista
  var dragId = null;

  // ---------- estado ----------
  function fresh() {
    return {
      v: 1, sv: 2, step: 1, format: null, split: true,
      pool: [],
      potes: S.POTE_IDS.map(function (id) { return { id: id, people: [] }; }),
      result: null, speed: 'normal'
    };
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (!s || s.v !== 1 || !Array.isArray(s.potes) || s.potes.length !== 4) return null;
      if (!Array.isArray(s.pool)) s.pool = [];
      if (s.sv !== 2) { // versão com 4 etapas: Formato, Potes, Inscrição, Sorteio
        s.step = { 1: 1, 2: 2, 3: 2, 4: 3 }[s.step] || 1;
        s.sv = 2;
      }
      if (typeof s.split !== 'boolean') s.split = true;
      return s;
    } catch (e) { return null; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* modo privado */ } }
  var state = load() || fresh();
  if (state.step === 3 && !state.result) state.step = 2;

  function uid() { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function teamSize() { return state.format ? FORMATS[state.format].size : 0; }
  function activePotes() { return state.potes.slice(0, teamSize()); }

  // Alterações nas inscrições invalidam o sorteio anterior.
  function mutate(fn) {
    fn();
    state.result = null;
    stopReveal();
    save();
    render();
  }
  // Listas de pessoas: 'pool' (nomes sem pote) e os potes 'A'..'D'.
  function getArr(key) {
    if (key === 'pool') return state.pool;
    var p = state.potes.find(function (x) { return x.id === key; });
    return p ? p.people : null;
  }
  function locate(id) {
    var keys = ['pool'].concat(S.POTE_IDS);
    for (var k = 0; k < keys.length; k++) {
      var arr = getArr(keys[k]);
      var i = arr.findIndex(function (x) { return x.id === id; });
      if (i >= 0) return { key: keys[k], arr: arr, i: i };
    }
    return null;
  }
  // Pessoas de potes que o formato atual não usa voltam para a lista.
  function normalize() {
    state.potes.slice(teamSize()).forEach(function (p) {
      while (p.people.length) state.pool.push(p.people.shift());
    });
  }

  // ---------- navegação ----------
  function hasEveryone() {
    return state.pool.length > 0 || state.potes.some(function (p) { return p.people.length; });
  }
  function openList() {
    var d = document.getElementById('list-dialog');
    if (d && !d.open && d.showModal) d.showModal();
  }
  function closeList() {
    var d = document.getElementById('list-dialog');
    if (d && d.open) d.close();
  }
  function canGo(step) {
    if (step === 1) return true;
    if (step === 2) return !!state.format;
    if (step === 3) return !!state.result;
    return false;
  }
  function go(step) {
    if (!canGo(step) && !(step === 3 && state.format && S.validate(state).ok)) return;
    stopReveal();
    if (step === 2) { normalize(); openListOnRender = !hasEveryone(); }
    state.step = step;
    save();
    render();
    window.scrollTo(0, 0);
  }

  // ---------- views ----------
  function stepperHtml() {
    return '<ol class="stepper" aria-label="Etapas">' + STEPS.map(function (label, i) {
      var n = i + 1;
      var cls = n === state.step ? 'current' : (n < state.step ? 'done' : '');
      return '<li class="' + cls + '"><button type="button" data-action="go" data-step="' + n + '"' +
        (n === state.step ? ' aria-current="step"' : '') + (canGo(n) ? '' : ' disabled') + '>' +
        '<span class="n">' + n + '</span><span>' + label + '</span></button></li>';
    }).join('') + '</ol>';
  }

  function viewFormat() {
    var cards = Object.keys(FORMATS).map(function (k) {
      var f = FORMATS[k];
      return '<button type="button" class="choice" data-action="pick-format" data-value="' + k + '" aria-pressed="' + (state.format === k) + '">' +
        '<strong>' + f.label + '</strong><span class="desc">' + f.size + ' jogadores por time</span></button>';
    }).join('');
    return '<section class="panel"><h2>Qual é o formato do torneio?</h2>' +
      '<p class="muted">Define quantas pessoas formam cada time.</p>' +
      '<div class="choices">' + cards + '</div>' +
      '<div class="nav"><span></span><button type="button" class="btn primary" data-action="go" data-step="2"' + (state.format ? '' : ' disabled') + '>Continuar</button></div></section>';
  }

  function personHtml(key, person, idx, n) {
    var tag = (state.split && key !== 'pool')
      ? '<span class="half-tag" title="' + (S.halfOf(idx, n) === '+' ? 'Metade de cima (+)' : 'Metade de baixo (−)') + '">' + S.halfOf(idx, n) + '</span>' : '';
    var opts = activePotes().filter(function (x) { return x.id !== key; }).map(function (x) {
      return '<option value="' + x.id + '">→ Pote ' + x.id + '</option>';
    }).join('') + (key !== 'pool' ? '<option value="pool">→ Sem pote</option>' : '');
    var nm = esc(person.name);
    return '<li class="person" draggable="true" data-id="' + person.id + '">' +
      tag + '<span class="name">' + nm + '</span>' +
      '<span class="tools">' +
      '<button type="button" class="icon" data-action="up" data-id="' + person.id + '" aria-label="Subir ' + nm + '"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
      '<button type="button" class="icon" data-action="down" data-id="' + person.id + '" aria-label="Descer ' + nm + '"' + (idx === n - 1 ? ' disabled' : '') + '>↓</button>' +
      '<select class="mv" data-action="move" data-id="' + person.id + '" aria-label="Mover ' + nm + ' para um pote" title="Mover para um pote"><option value="">⇄</option>' + opts + '</select>' +
      '<button type="button" class="icon del" data-action="remove" data-id="' + person.id + '" aria-label="Remover ' + nm + '">✕</button>' +
      '</span></li>';
  }

  function poteHtml(p) {
    var n = p.people.length;
    var rows = '';
    if (!n) rows = '<li class="empty">Arraste nomes para cá</li>';
    p.people.forEach(function (person, i) {
      rows += personHtml(p.id, person, i, n);
      if (state.split && n > 1 && i === Math.ceil(n / 2) - 1 && i < n - 1) {
        rows += '<li class="divider" aria-hidden="true">metade de baixo (' + p.id + '−)</li>';
      }
    });
    return '<section class="pote" data-p="' + p.id + '">' +
      '<header><h3>Pote ' + p.id + '</h3><span class="count">' + n + (n === 1 ? ' pessoa' : ' pessoas') + '</span></header>' +
      '<ul class="people" data-pote="' + p.id + '">' + rows + '</ul></section>';
  }

  function hasAnyone() {
    return activePotes().some(function (p) { return p.people.length; });
  }

  function trayHtml() {
    var n = state.pool.length;
    var rows = n
      ? state.pool.map(function (person, i) { return personHtml('pool', person, i, n); }).join('')
      : '<li class="empty">' + (hasAnyone() ? 'Todos já estão em um pote ✓ (arraste um nome para cá para tirá-lo do pote)' : 'Clique em "Inscrever nomes" para começar') + '</li>';
    return '<div class="tray"><div class="tray-head"><strong>Sem pote</strong><span class="count">' + n + '</span></div>' +
      '<ul class="people pool-list" data-pote="pool">' + rows + '</ul></div>';
  }

  function modalHtml() {
    return '<dialog id="list-dialog" aria-labelledby="list-title"><form data-action="list">' +
      '<h3 id="list-title">Inscrever nomes</h3>' +
      '<p class="muted">Cole os nomes, um por linha. Números como "1." ou "2)" são removidos.</p>' +
      '<p class="muted">Para já distribuir nos potes, coloque uma linha só com <strong>A</strong>, <strong>B</strong>, <strong>C</strong> ou <strong>D</strong> antes de cada grupo.</p>' +
      '<textarea name="names" rows="12" aria-label="Lista de nomes" placeholder="A\nJB\nJuliano\n\nB\nDaniel\nJP">' + esc(draft) + '</textarea>' +
      '<div class="modal-actions"><button type="button" class="btn" data-action="close-list">Cancelar</button>' +
      '<button type="submit" class="btn primary">Inscrever</button></div></form></dialog>';
  }

  function viewRegistro() {
    var v = S.validate(state);
    var potes = activePotes();
    var total = state.pool.length + potes.reduce(function (a, p) { return a + p.people.length; }, 0);
    var toolbar = '<div class="toolbar">' +
      '<button type="button" class="btn primary" data-action="open-list">+ Inscrever nomes</button>' +
      '<button type="button" class="btn ghost" data-action="clear-all"' + (total ? '' : ' disabled') + '>Limpar todos</button>' +
      '<p>' + (state.split
        ? 'Em cada pote, a <strong>ordem importa</strong>: a metade de cima é <strong>+</strong> (mais forte) e a de baixo é <strong>−</strong>.'
        : 'Sem cruzamento: cada time recebe 1 pessoa de cada pote, ao acaso. A ordem não importa.') + '</p>' +
      '<button type="button" class="switch" role="switch" aria-checked="' + state.split + '" data-action="toggle-split">' +
      '<span class="track" aria-hidden="true"><span class="thumb"></span></span><span class="switch-label">Cruzar + e −</span></button></div>';
    var issues = v.issues.length
      ? '<ul class="issues">' + v.issues.map(function (i) { return '<li class="' + i.type + '">' + esc(i.text) + '</li>'; }).join('') + '</ul>'
      : '';
    var summary = total
      ? '<p class="summary">' + total + ' pessoas · ' + (v.ok ? '<span class="ok">' + v.teams + ' ' + (v.teams === 1 ? 'time' : 'times') + ' de ' + FORMATS[state.format].label.toLowerCase() + ' ✓</span>' : 'ainda não fecha') + '</p>'
      : '';
    return '<section class="panel"><h2>Quem joga?</h2>' + toolbar + trayHtml() +
      '<div class="potes" style="--n:' + potes.length + '">' + potes.map(poteHtml).join('') + '</div>' +
      summary + issues +
      '<div class="nav"><button type="button" class="btn" data-action="go" data-step="1">Voltar</button>' +
      '<button type="button" class="btn primary" data-action="go" data-step="3"' + (v.ok ? '' : ' disabled') + '>Ir para o sorteio</button></div>' +
      modalHtml() + '</section>';
  }

  function summaryLabel() {
    var v = S.validate(state);
    var f = FORMATS[state.format];
    return v.teams + ' ' + f.plural + ' · ' + (state.split ? S.TEAM_SIZES[state.format] * 2 + ' potes com cruzamento' : f.size + ' potes');
  }

  function viewSorteio() {
    var r = state.result;
    if (!r) {
      var v = S.validate(state);
      var total = v.teams * teamSize();
      var seg = [['dramatico', 'Dramático'], ['normal', 'Normal'], ['rapido', 'Rápido']].map(function (o) {
        return '<button type="button" role="radio" aria-checked="' + (state.speed === o[0]) + '" data-action="speed" data-value="' + o[0] + '">' + o[1] + '</button>';
      }).join('');
      return '<section class="panel"><div class="cta"><h2>Tudo pronto</h2>' +
        '<div class="stats"><span class="stat">' + summaryLabel() + '</span><span class="stat">' + total + ' pessoas</span></div>' +
        '<div class="setting"><span id="speed-label">Velocidade da revelação</span>' +
        '<div class="segmented" role="radiogroup" aria-labelledby="speed-label">' + seg + '</div></div>' +
        '<button type="button" class="cta-hero" data-action="draw">Sortear os times</button>' +
        '<button type="button" class="btn" data-action="go" data-step="2">Voltar e editar</button></div></section>';
    }
    var size = r.teams[0].length;
    var pending = animate;
    var board = r.teams.map(function (team, t) {
      return '<article class="team"><h3>TIME ' + (t + 1) + '</h3><ol>' + team.map(function (slot, s) {
        var i = t * size + s;
        return '<li class="slot' + (pending ? ' pending' : '') + '" data-i="' + i + '"' + (pending ? ' aria-hidden="true"' : '') + '>' +
          '<span class="chip" data-p="' + slot.pote + '">' + slot.pote + slot.half + '</span>' +
          '<span class="slot-name">' + (pending ? '?' : esc(slot.name)) + '</span></li>';
      }).join('') + '</ol></article>';
    }).join('');
    return '<section class="panel" id="result" data-revealing="' + pending + '">' +
      '<div class="result-head"><div><h2>Times sorteados</h2><p class="muted">' + summaryLabel() + '</p></div>' +
      '<div class="actions">' +
      '<button type="button" class="btn during-only" data-action="skip">Pular animação</button>' +
      '<button type="button" class="btn primary after-only" data-action="share-wa">Compartilhar no WhatsApp</button>' +
      '<button type="button" class="btn after-only" data-action="save-image">Salvar imagem</button>' +
      '<button type="button" class="btn after-only" data-action="export-csv">Exportar Excel (CSV)</button>' +
      '<button type="button" class="btn after-only" data-action="copy">Copiar texto</button>' +
      '</div></div><div class="board">' + board + '</div>' +
      '<div class="actions flow after-only">' +
      '<button type="button" class="btn" data-action="draw">Sortear de novo</button>' +
      '<button type="button" class="btn ghost" data-action="go" data-step="2">Editar potes</button>' +
      '</div></section>';

  }

  // ---------- render ----------
  function viewCover() {
    return '<section class="cover"><div class="cover-inner">' +
      '<img class="cover-logo" src="cvc-asset/CVC-vector.svg" alt="Cachaça Vôlei Clube, since 2021">' +
      '<h1 class="banner">Sorteio <em>de times</em></h1>' +
      '<p class="cover-sub">Duplas e quartetos equilibrados por potes</p>' +
      '<button type="button" class="cta-hero" data-action="start">Iniciar</button>' +
      '</div></section>';
  }

  function render() {
    document.body.classList.toggle('is-cover', onCover);
    if (onCover) { app.innerHTML = viewCover(); return; }
    var views = { 1: viewFormat, 2: viewRegistro, 3: viewSorteio };
    var list = app.querySelector('.pool-list');
    var scroll = list ? list.scrollTop : 0;
    app.innerHTML = stepperHtml() + views[state.step]();
    if (state.step === 2) {
      var nl = app.querySelector('.pool-list');
      if (nl) nl.scrollTop = scroll;
      if (openListOnRender) { openListOnRender = false; openList(); }
    }
    pendingFocus = false;
    if (state.step === 3 && state.result && animate) { animate = false; startReveal(); }
  }

  // ---------- revelação ----------
  function setRevealing(on) {
    revealing = on;
    var el = document.getElementById('result');
    if (el) el.dataset.revealing = String(on);
  }
  function revealSlot(i, announce) {
    var r = state.result; if (!r) return;
    var size = r.teams[0].length, t = Math.floor(i / size), s = i % size;
    var slot = app.querySelector('.slot[data-i="' + i + '"]'); if (!slot) return;
    slot.classList.remove('pending');
    slot.classList.add('pop');
    slot.removeAttribute('aria-hidden');
    slot.querySelector('.slot-name').textContent = r.teams[t][s].name;
    if (announce && s === size - 1) {
      live.textContent = 'Time ' + (t + 1) + ': ' + r.teams[t].map(function (x) { return x.name; }).join(', ');
    }
  }
  function startReveal() {
    stopReveal();
    var r = state.result;
    var total = r.teams.length * r.teams[0].length;
    var i = 0;
    setRevealing(true);
    function tick() {
      if (!revealing) return;
      if (i >= total) { setRevealing(false); return; }
      revealSlot(i++, true);
      revealTimer = setTimeout(tick, SPEED_MS[state.speed] || 900);
    }
    revealTimer = setTimeout(tick, 400);
  }
  function stopReveal() { clearTimeout(revealTimer); revealTimer = null; revealing = false; }
  function skipReveal() {
    var r = state.result; if (!r) return;
    var total = r.teams.length * r.teams[0].length;
    stopReveal();
    for (var i = 0; i < total; i++) {
      var slot = app.querySelector('.slot[data-i="' + i + '"]');
      if (slot && slot.classList.contains('pending')) revealSlot(i, false);
    }
    setRevealing(false);
  }

  function doDraw() {
    try {
      state.result = S.draw(state);
    } catch (e) { toast(e.message); return; }
    save();
    animate = true;
    state.step = 3;
    render();
  }

  // ---------- ações ----------
  function addToPool(text) {
    var r = S.parseNames(text);
    if (!r.names.length) { toast('Nenhum nome encontrado.'); return; }
    var size = teamSize();
    var direct = 0;
    draft = '';
    pendingFocus = true;
    mutate(function () {
      Object.keys(r.groups).forEach(function (key) {
        var inUse = key === 'pool' || S.POTE_IDS.indexOf(key) < size;
        var target = getArr(inUse ? key : 'pool');
        r.groups[key].forEach(function (n) {
          target.push({ id: uid(), name: n.slice(0, MAX_NAME) });
          if (inUse && key !== 'pool') direct++;
        });
      });
    });
    var msg = r.names.length + (r.names.length === 1 ? ' nome adicionado' : ' nomes adicionados');
    var extra = [];
    if (direct) extra.push(direct + ' direto nos potes');
    if (r.cleaned) extra.push('numeração removida');
    toast(msg + (extra.length ? ' (' + extra.join(', ') + ')' : ''));
  }
  function movePerson(id, toKey, idx) {
    var loc = locate(id); if (!loc) return;
    mutate(function () {
      var person = loc.arr.splice(loc.i, 1)[0];
      var target = getArr(toKey);
      target.splice(Math.min(idx, target.length), 0, person);
    });
  }
  function swap(id, delta) {
    var loc = locate(id); if (!loc) return;
    var arr = loc.arr, j = loc.i + delta;
    if (j < 0 || j >= arr.length) return;
    mutate(function () { var t = arr[loc.i]; arr[loc.i] = arr[j]; arr[j] = t; });
  }

  function clearAll() {
    var n = state.pool.length + state.potes.reduce(function (a, p) { return a + p.people.length; }, 0);
    if (!n) return;
    if (!confirm('Remover todos os ' + n + ' nomes dos potes e da lista "Sem pote"?')) return;
    state.pool = [];
    state.potes.forEach(function (p) { p.people = []; });
    draft = '';
    openListOnRender = true;
    mutate(function () {});
  }

  function resultText() {
    var r = state.result, f = FORMATS[r.format];
    var lines = ['🏐 Sorteio · ' + f.label + ' (' + r.teams.length + (r.teams.length === 1 ? ' time)' : ' times)'), ''];
    r.teams.forEach(function (team, t) {
      lines.push('*TIME ' + (t + 1) + ':* ' + team.map(function (x) { return x.name; }).join(', '));
    });
    return lines.join('\n');
  }
  function fileStamp() {
    var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  // CSV com ';' e BOM UTF-8: o Excel em português abre com colunas e acentos certos.
  function exportCsv() {
    var r = state.result; if (!r) return;
    var q = function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var rows = [['Time', 'Jogador', 'Pote']];
    r.teams.forEach(function (team, t) {
      team.forEach(function (x) { rows.push(['Time ' + (t + 1), x.name, x.pote + x.half]); });
    });
    var csv = '\ufeff' + rows.map(function (row) { return row.map(q).join(';'); }).join('\r\n') + '\r\n';
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'sorteio-cvc-' + fileStamp() + '.csv');
    toast('Planilha baixada.');
  }

  // Imagem do resultado, desenhada em canvas (sem biblioteca).
  var POTE_COLOR = { A: ['#EA5E19', '#14213d'], B: ['#0596F9', '#14213d'], C: ['#1DAE45', '#14213d'], D: ['#243960', '#ffffff'] };
  function rrect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function paintResult(canvas, logo) {
    var r = state.result, n = r.teams.length, size = r.teams[0].length;
    var W = 1080, pad = 48, gap = 24, cols = n <= 2 ? 1 : (n <= 8 ? 2 : 3);
    var rows = Math.ceil(n / cols), cw = (W - pad * 2 - gap * (cols - 1)) / cols;
    var head = 64, rowH = 50, ch = head + size * rowH + 18, top = 250, foot = 90;
    var H = top + rows * ch + (rows - 1) * gap + foot;
    canvas.width = W; canvas.height = H;
    var c = canvas.getContext('2d');
    var g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#243960'); g.addColorStop(1, '#14213D');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = '#EA5E19'; c.fillRect(0, 0, W, 10);
    c.fillStyle = '#0596F9'; c.fillRect(W * .34, 0, W * .33, 10);
    c.fillStyle = '#1DAE45'; c.fillRect(W * .67, 0, W * .33, 10);
    var F = '"Montserrat", "Avenir Next", "Segoe UI", sans-serif';
    var tx = pad;
    if (logo) { c.drawImage(logo, pad, 44, 150, 150 * (logo.naturalHeight / logo.naturalWidth || .93)); tx = pad + 180; }
    c.fillStyle = '#7fc4fb'; c.font = 'italic 900 24px ' + F; c.textBaseline = 'alphabetic';
    c.fillText('CACHAÇA VÔLEI CLUBE', tx, 100);
    c.fillStyle = '#fff'; c.font = 'italic 900 62px ' + F;
    c.fillText('TIMES SORTEADOS', tx, 168);
    c.fillStyle = 'rgba(255,255,255,.8)'; c.font = '700 24px ' + F;
    c.fillText(summaryLabel(), tx, 208);
    r.teams.forEach(function (team, t) {
      var x = pad + (t % cols) * (cw + gap), y = top + Math.floor(t / cols) * (ch + gap);
      c.fillStyle = '#fff'; rrect(c, x, y, cw, ch, 22); c.fill();
      c.fillStyle = '#EA5E19'; c.save(); rrect(c, x, y, cw, ch, 22); c.clip(); c.fillRect(x, y, cw, 8); c.restore();
      c.fillStyle = '#14213d'; c.font = 'italic 900 30px ' + F; c.fillText('TIME ' + (t + 1), x + 24, y + 48);
      team.forEach(function (slot, i) {
        var ry = y + head + i * rowH, col = POTE_COLOR[slot.pote] || POTE_COLOR.D;
        c.fillStyle = col[0]; rrect(c, x + 20, ry + 4, 62, 38, 19); c.fill();
        c.fillStyle = col[1]; c.font = '900 20px ' + F; c.textAlign = 'center';
        c.fillText(slot.pote + slot.half, x + 51, ry + 30); c.textAlign = 'left';
        c.fillStyle = '#14213d'; c.font = '700 26px ' + F;
        var nm = slot.name, maxW = cw - 112;
        while (nm.length > 1 && c.measureText(nm).width > maxW) nm = nm.slice(0, -1);
        c.fillText(nm === slot.name ? nm : nm + '…', x + 98, ry + 33);
      });
    });
    c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '700 22px ' + F; c.textAlign = 'center';
    c.fillText('jonatanzyl.com/cvc-sorteio', W / 2, H - 34); c.textAlign = 'left';
  }
  function canvasBlob(canvas) {
    return new Promise(function (resolve, reject) {
      try { canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('vazio')); }, 'image/png'); } catch (e) { reject(e); }
    });
  }
  function saveImage() {
    if (!state.result) return;
    var logo = new Image();
    var ready = (document.fonts && document.fonts.load ? Promise.all([
      document.fonts.load('italic 900 30px Montserrat'), document.fonts.load('700 26px Montserrat')
    ]).catch(function () {}) : Promise.resolve());
    var logoReady = new Promise(function (res) { logo.onload = function () { res(logo); }; logo.onerror = function () { res(null); }; logo.src = 'cvc-asset/CVC-vector.svg'; });
    Promise.all([ready, logoReady]).then(function (v) {
      var canvas = document.createElement('canvas');
      paintResult(canvas, v[1]);
      // se o navegador "sujar" o canvas com a logo (ex.: abrir via file://), refaz sem ela
      return canvasBlob(canvas).catch(function () { paintResult(canvas, null); return canvasBlob(canvas); });
    }).then(function (blob) {
      var name = 'sorteio-cvc-' + fileStamp() + '.png';
      var file = window.File ? new File([blob], name, { type: 'image/png' }) : null;
      var touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
      if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: 'Times sorteados' }).catch(function (e) { if (e && e.name !== 'AbortError') downloadBlob(blob, name); });
      }
      downloadBlob(blob, name); toast('Imagem salva.');
    }).catch(function () { toast('Não foi possível gerar a imagem.'); });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); }
      document.body.removeChild(ta);
    });
  }
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }

  // ---------- eventos ----------
  document.addEventListener('click', function (e) {
    if (e.target.tagName === 'DIALOG') { e.target.close(); return; }
    var el = e.target.closest('[data-action]');
    if (!el || el.disabled || el.tagName === 'FORM' || el.tagName === 'SELECT') return;
    var id = el.dataset.id;
    switch (el.dataset.action) {
      case 'start': onCover = false; render(); window.scrollTo(0, 0); break;
      case 'cover': stopReveal(); onCover = true; render(); window.scrollTo(0, 0); break;
      case 'go': go(+el.dataset.step); break;
      case 'pick-format':
        if (state.format !== el.dataset.value) {
          state.format = el.dataset.value; state.result = null;
        }
        save(); render(); break;
      case 'speed': state.speed = el.dataset.value; save(); render(); break;
      case 'open-list': openList(); break;
      case 'close-list': closeList(); break;
      case 'toggle-split':
        state.split = !state.split; state.result = null; save(); render(); break;
      case 'up': swap(id, -1); break;
      case 'down': swap(id, +1); break;
      case 'remove': {
        var loc = locate(id);
        if (loc) mutate(function () { loc.arr.splice(loc.i, 1); });
        break;
      }
      case 'clear-all': clearAll(); break;
      case 'share-wa':
        window.open('https://wa.me/?text=' + encodeURIComponent(resultText()), '_blank', 'noopener');
        break;
      case 'export-csv': exportCsv(); break;
      case 'save-image': saveImage(); break;
      case 'draw': doDraw(); break;
      case 'skip': skipReveal(); break;
      case 'copy':
        copyText(resultText()).then(function () { toast('Resultado copiado!'); }, function () { toast('Não foi possível copiar.'); });
        break;
      case 'reset':
        if (confirm('Começar um novo torneio? Os potes e o sorteio atuais serão apagados.')) {
          stopReveal(); state = fresh(); onCover = true; save(); render();
        }
        break;
    }
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el.dataset || !el.dataset.action) return;
    if (el.dataset.action === 'move' && el.value) movePerson(el.dataset.id, el.value, Infinity);
  });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f.dataset || f.dataset.action !== 'list') return;
    e.preventDefault();
    addToPool(f.elements.names.value);
  });
  document.addEventListener('input', function (e) {
    if (e.target.name === 'names') draft = e.target.value;
  });

  // ---------- arrastar e soltar (desktop; no celular use ↑ ↓ e "Mover…") ----------
  function dropIndex(ul, x, y) {
    var items = Array.prototype.slice.call(ul.querySelectorAll('.person:not(.dragging)'));
    var wrap = ul.classList.contains('pool-list'); // faixa horizontal que quebra linha
    for (var i = 0; i < items.length; i++) {
      var r = items[i].getBoundingClientRect();
      if (wrap) {
        if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) return i;
      } else if (y < r.top + r.height / 2) return i;
    }
    return items.length;
  }
  function clearMarks() {
    document.querySelectorAll('.drop-before').forEach(function (x) { x.classList.remove('drop-before'); });
    document.querySelectorAll('.drop-end').forEach(function (x) { x.classList.remove('drop-end'); });
    document.querySelectorAll('.people.over').forEach(function (x) { x.classList.remove('over'); });
  }
  document.addEventListener('dragstart', function (e) {
    var li = e.target.closest && e.target.closest('.person'); if (!li) return;
    dragId = li.dataset.id;
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  document.addEventListener('dragend', function () {
    dragId = null; clearMarks();
    document.querySelectorAll('.dragging').forEach(function (x) { x.classList.remove('dragging'); });
  });
  document.addEventListener('dragover', function (e) {
    var ul = e.target.closest && e.target.closest('.people'); if (!ul || !dragId) return;
    e.preventDefault();
    clearMarks();
    ul.classList.add('over');
    var items = ul.querySelectorAll('.person:not(.dragging)');
    var idx = dropIndex(ul, e.clientX, e.clientY);
    if (idx < items.length) items[idx].classList.add('drop-before'); else ul.classList.add('drop-end');
  });
  document.addEventListener('drop', function (e) {
    var ul = e.target.closest && e.target.closest('.people'); if (!ul || !dragId) return;
    e.preventDefault();
    var id = dragId, idx = dropIndex(ul, e.clientX, e.clientY);
    dragId = null; clearMarks();
    movePerson(id, ul.dataset.pote, idx);
  });

  render();
})();
