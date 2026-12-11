/*
 * Lógica pura do sorteio (sem DOM). Funciona no navegador (window.Sorteio)
 * e no Node (module.exports), para poder ser testada.
 *
 * Modelo:
 *  - formato: 'dupla' (2 por time) ou 'quarteto' (4 por time)
 *  - nº de potes base = tamanho do time (dupla: A,B | quarteto: A,B,C,D)
 *  - split (cruzamento): cada pote é dividido ao meio. A metade de cima da lista
 *    é "+" e a de baixo é "−". Times pares recebem + − + − ... e times ímpares
 *    recebem − + − + ... (mesma regra do script original de trigo e joio).
 *  - nº de times = nº de pessoas de cada pote (todos os potes têm o mesmo tamanho)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sorteio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var POTE_IDS = ['A', 'B', 'C', 'D'];
  var TEAM_SIZES = { dupla: 2, quarteto: 4 };

  function getCrypto() {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) return crypto;
    return require('crypto').webcrypto;
  }

  // Inteiro uniforme em [0, n), sem viés de módulo (rejection sampling).
  function secureInt(n) {
    if (!(n > 0)) throw new Error('secureInt: n deve ser > 0');
    var c = getCrypto();
    var buf = new Uint32Array(1);
    var limit = Math.floor(0x100000000 / n) * n;
    var x;
    do { c.getRandomValues(buf); x = buf[0]; } while (x >= limit);
    return x % n;
  }

  // Fisher-Yates em cópia. rng(n) devolve inteiro em [0, n).
  function shuffle(arr, rng) {
    rng = rng || secureInt;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = rng(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function norm(name) { return String(name).trim().toLowerCase(); }

  // Remove numeração/marcadores no começo da linha: "1. Ana", "2) Bia", "3 - Caio",
  // "(4) Duda", "5º Edu", "- Fê", "• Gui". O número precisa ser seguido de espaço ou pontuação.
  var LEAD = /^\s*(?:[-*•–—]\s+)?[\(\[]?\d+(?=[\s\)\].:\-–—º°])\s*[\)\].:\-–—º°]*\s*/;

  // Cabeçalho de grupo: "A", "B", "C", "D" sozinhos na linha (maiúsculos) ou "Pote A" / "pote b:".
  function headerOf(raw) {
    var m = raw.match(/^pote\s+([a-d])\s*[:\-–—]?$/i) || raw.match(/^([A-D])\s*[:\-–—]?$/);
    return m ? m[1].toUpperCase() : null;
  }

  /*
   * Texto colado -> {
   *   names:   todos os nomes, na ordem,
   *   cleaned: quantas linhas tiveram número/marcador removido,
   *   groups:  { pool:[], A:[], B:[], C:[], D:[] }  (nomes sob um cabeçalho "A"/"Pote A" vão para esse pote;
   *            nomes antes de qualquer cabeçalho vão para 'pool'),
   *   headers: quantos cabeçalhos foram encontrados
   * }
   */
  // Prefixo de mensagem copiada do WhatsApp: "[10:23, 10/12/2026] Fulano: " (iPhone)
  // ou "10/12/2026 10:23 - Fulano: " (Android). Remove data, hora e o nome de quem enviou.
  var WA_DATE = '\\d{1,2}[\\/.]\\d{1,2}[\\/.]\\d{2,4}';
  var WA_TIME = '\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s?[AaPp]\\.?[Mm]\\.?)?';
  var WA_PREFIX = new RegExp('^\\s*(?:\\[\\s*(?:' + WA_DATE + '[,\\s]+' + WA_TIME + '|' + WA_TIME + '[,\\s]+' + WA_DATE + ')\\s*\\]|' + WA_DATE + ',?\\s+' + WA_TIME + '\\s+[-–])\\s*');
  var WA_SENDER = /^[^:]{1,60}:\s*/;

  function parseNames(text) {
    var names = [], cleaned = 0, headers = 0;
    var groups = { pool: [], A: [], B: [], C: [], D: [] };
    var current = 'pool';
    String(text == null ? '' : text).split(/\r?\n/).forEach(function (line) {
      var raw = line.trim();
      if (!raw) return;
      var wa = raw.match(WA_PREFIX);
      if (wa) {
        raw = raw.slice(wa[0].length);
        var snd = raw.match(WA_SENDER);
        if (!snd) return;            // aviso do sistema ("Fulano entrou"), não é nome
        raw = raw.slice(snd[0].length).trim();
        cleaned++;
        if (!raw) return;
      }
      var h = headerOf(raw);
      if (h) { current = h; headers++; return; }
      var name = raw.replace(LEAD, '').replace(/^[-*•–—]\s+/, '').replace(/\s+/g, ' ').trim();
      if (!name) name = raw; // linha que era só um número: mantém
      else if (name !== raw.replace(/\s+/g, ' ')) cleaned++;
      names.push(name);
      groups[current].push(name);
    });
    return { names: names, cleaned: cleaned, groups: groups, headers: headers };
  }

  // Retorna { ok, teams, issues: [{type:'error'|'warn', text}] }
  function validate(state) {
    var issues = [];
    var size = TEAM_SIZES[state.format];
    if (!size) return { ok: false, teams: 0, issues: [{ type: 'error', text: 'Escolha o formato do torneio.' }] };
    if (typeof state.split !== 'boolean') {
      return { ok: false, teams: 0, issues: [{ type: 'error', text: 'Escolha quantos potes vão ser usados.' }] };
    }

    var potes = state.potes.slice(0, size);
    var counts = potes.map(function (p) { return p.people.length; });
    var max = Math.max.apply(null, counts);

    var waiting = (state.pool || []).length;
    if (waiting) {
      issues.push({
        type: 'error',
        text: waiting + (waiting === 1 ? ' pessoa ainda está' : ' pessoas ainda estão') + ' sem pote. Arraste para um pote (ou remova da lista).'
      });
    }

    if (max === 0) {
      if (!waiting) issues.push({ type: 'error', text: 'Adicione pessoas aos potes.' });
    } else {
      var ref = potes[counts.indexOf(max)].id;
      potes.forEach(function (p) {
        var n = p.people.length;
        if (n < max) {
          issues.push({
            type: 'error',
            text: 'Pote ' + p.id + ' tem ' + n + ': faltam ' + (max - n) + ' para igualar ao Pote ' + ref + ' (' + max + ').'
          });
        }
      });
      if (state.split && max % 2 === 1) {
        issues.push({
          type: 'error',
          text: 'Com cruzamento (+ e −) o número de times precisa ser par. Hoje seriam ' + max + '. Adicione ou remova 1 pessoa de cada pote.'
        });
      }
    }

    // Nomes repetidos: só avisa (pode ser homônimo)
    var seen = {};
    potes.forEach(function (p) {
      p.people.forEach(function (person) {
        var k = norm(person.name);
        (seen[k] = seen[k] || { name: person.name, n: 0 }).n++;
      });
    });
    Object.keys(seen).forEach(function (k) {
      if (seen[k].n > 1) {
        issues.push({ type: 'warn', text: '"' + seen[k].name + '" aparece ' + seen[k].n + ' vezes. Se for homônimo, diferencie (ex.: "Daniel P.").' });
      }
    });

    return {
      ok: !issues.some(function (i) { return i.type === 'error'; }),
      teams: max,
      issues: issues
    };
  }

  // Metade de cima = '+', de baixo = '−'. Para n par: índices < n/2 são '+'.
  function halfOf(index, n) { return index < n / 2 ? '+' : '−'; }

  /*
   * Sorteia. Retorna { teams: [[{pote, half, id, name}, ...], ...], split, format }.
   * Cada time tem exatamente 1 pessoa de cada pote, na ordem A, B, C, D.
   * half é '+' ou '−' quando split, e '' quando não.
   */
  function draw(state, rng) {
    rng = rng || secureInt;
    var v = validate(state);
    if (!v.ok) throw new Error(v.issues.filter(function (i) { return i.type === 'error'; })[0].text);

    var size = TEAM_SIZES[state.format];
    var T = v.teams;
    var potes = state.potes.slice(0, size);
    var teams = [];
    var t, i;
    for (t = 0; t < T; t++) teams.push([]);

    if (!state.split) {
      potes.forEach(function (p) {
        var order = shuffle(p.people, rng);
        for (t = 0; t < T; t++) {
          teams[t].push({ pote: p.id, half: '', id: order[t].id, name: order[t].name });
        }
      });
    } else {
      var half = T / 2;
      var queues = potes.map(function (p) {
        return {
          '+': shuffle(p.people.slice(0, half), rng),
          '−': shuffle(p.people.slice(half), rng)
        };
      });
      var used = potes.map(function () { return { '+': 0, '−': 0 }; });
      for (t = 0; t < T; t++) {
        for (i = 0; i < size; i++) {
          // times pares: + − + − ; times ímpares: − + − +
          var h = ((i + t) % 2 === 0) ? '+' : '−';
          var person = queues[i][h][used[i][h]++];
          teams[t].push({ pote: potes[i].id, half: h, id: person.id, name: person.name });
        }
      }
    }
    return { teams: teams, split: !!state.split, format: state.format, drawnAt: Date.now() };
  }

  return {
    POTE_IDS: POTE_IDS,
    TEAM_SIZES: TEAM_SIZES,
    secureInt: secureInt,
    shuffle: shuffle,
    validate: validate,
    parseNames: parseNames,
    draw: draw,
    halfOf: halfOf
  };
});
