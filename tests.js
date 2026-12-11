// Rode com: node tests.js
const assert = require('assert');
const S = require('./logic.js');

let uid = 0;
function mkState(format, split, perPote) {
  const names = ['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fê', 'Gui', 'Hugo', 'Ivo', 'Jô', 'Kaka', 'Lia'];
  return {
    format, split,
    potes: S.POTE_IDS.map((id) => ({
      id,
      people: Array.from({ length: perPote }, (_, i) => ({ id: 'p' + (uid++), name: `${id}-${names[i % names.length]}${i}` }))
    }))
  };
}

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

// ---------- validação
test('bloqueia potes de tamanhos diferentes', () => {
  const s = mkState('dupla', false, 4);
  s.potes[1].people.pop();
  const v = S.validate(s);
  assert.strictEqual(v.ok, false);
  assert.match(v.issues[0].text, /Pote B tem 3: faltam 1/);
});
test('bloqueia número ímpar de times com cruzamento', () => {
  const v = S.validate(mkState('quarteto', true, 7));
  assert.strictEqual(v.ok, false);
  assert.match(v.issues[0].text, /precisa ser par/);
});
test('aceita número ímpar de times sem cruzamento', () => {
  assert.strictEqual(S.validate(mkState('quarteto', false, 7)).ok, true);
});
test('potes vazios bloqueiam', () => {
  assert.strictEqual(S.validate(mkState('dupla', false, 0)).ok, false);
});
test('ignora potes extras que não são usados no formato', () => {
  const s = mkState('dupla', false, 4);
  s.potes[2].people.pop(); // pote C não conta em dupla
  assert.strictEqual(S.validate(s).ok, true);
});
test('avisa nome repetido sem bloquear', () => {
  const s = mkState('dupla', false, 2);
  s.potes[0].people[0].name = 'Daniel';
  s.potes[1].people[0].name = ' daniel ';
  const v = S.validate(s);
  assert.strictEqual(v.ok, true);
  assert.ok(v.issues.some((i) => i.type === 'warn'));
});
test('draw recusa estado inválido', () => {
  const s = mkState('dupla', false, 4);
  s.potes[0].people.pop();
  assert.throws(() => S.draw(s));
});

// ---------- lista de nomes e pool
test('parseNames remove numeração em vários formatos e mantém a ordem', () => {
  const r = S.parseNames(['1. Ana', '2) Bia', '3 - Caio', '(4) Duda', '5º Edu', '06: Fê', '- Gui', '• Hugo', '10.Ivo', 'Jô'].join('\n'));
  assert.deepStrictEqual(r.names, ['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fê', 'Gui', 'Hugo', 'Ivo', 'Jô']);
  assert.strictEqual(r.cleaned, 9);
});
test('parseNames ignora linhas vazias, normaliza espaços e aceita \\r\\n', () => {
  const r = S.parseNames('  Maria   Clara \r\n\r\n\n João ');
  assert.deepStrictEqual(r.names, ['Maria Clara', 'João']);
  assert.strictEqual(r.cleaned, 0);
});
test('parseNames não mutila nomes que contêm números no meio ou letras coladas', () => {
  const r = S.parseNames('R2D2\n2Pac\nAna 2\n7');
  assert.deepStrictEqual(r.names, ['R2D2', '2Pac', 'Ana 2', '7']);
});
test('pessoas sem pote bloqueiam o sorteio', () => {
  const s = mkState('dupla', false, 4);
  s.pool = [{ id: 'x1', name: 'Zé' }];
  const v = S.validate(s);
  assert.strictEqual(v.ok, false);
  assert.match(v.issues[0].text, /1 pessoa ainda está sem pote/);
  s.pool = [];
  assert.strictEqual(S.validate(s).ok, true);
});

test('parseNames agrupa por cabeçalho A/B/C/D e mantém a ordem', () => {
  const txt = 'A\nJB\nJuliano\n\nB\n1. Daniel\nJP\n\nPote C\nAndré\nD:\nGeorjão\nManu';
  const r = S.parseNames(txt);
  assert.strictEqual(r.headers, 4);
  assert.deepStrictEqual(r.groups.A, ['JB', 'Juliano']);
  assert.deepStrictEqual(r.groups.B, ['Daniel', 'JP']);
  assert.deepStrictEqual(r.groups.C, ['André']);
  assert.deepStrictEqual(r.groups.D, ['Georjão', 'Manu']);
  assert.deepStrictEqual(r.groups.pool, []);
  assert.strictEqual(r.names.length, 7);
});
test('parseNames: nomes antes de qualquer cabeçalho ficam na lista; letra minúscula sozinha é nome', () => {
  const r = S.parseNames('Zé\na\nB\nAna');
  assert.deepStrictEqual(r.groups.pool, ['Zé', 'a']);
  assert.deepStrictEqual(r.groups.B, ['Ana']);
});

// ---------- invariantes do sorteio
function checkInvariants(s) {
  const size = S.TEAM_SIZES[s.format];
  const T = s.potes[0].people.length;
  const r = S.draw(s);
  assert.strictEqual(r.teams.length, T);
  const seen = new Set();
  r.teams.forEach((team, t) => {
    assert.strictEqual(team.length, size);
    team.forEach((slot, i) => {
      assert.strictEqual(slot.pote, S.POTE_IDS[i], 'ordem dos potes no time');
      assert.ok(!seen.has(slot.id), 'pessoa repetida: ' + slot.name);
      seen.add(slot.id);
      const idx = s.potes[i].people.findIndex((p) => p.id === slot.id);
      assert.ok(idx >= 0, 'pessoa veio de outro pote');
      if (s.split) {
        assert.strictEqual(slot.half, S.halfOf(idx, T), 'metade (+/−) errada');
        // regra do script original: time par = + − + − ; ímpar = − + − +
        assert.strictEqual(slot.half, (i + t) % 2 === 0 ? '+' : '−');
      } else {
        assert.strictEqual(slot.half, '');
      }
    });
    if (s.split) {
      const plus = team.filter((x) => x.half === '+').length;
      assert.strictEqual(plus, size / 2, 'cada time deve ter metade +, metade −');
    }
  });
  assert.strictEqual(seen.size, T * size, 'todo mundo sorteado exatamente uma vez');
}

[
  ['dupla', false, 4], ['dupla', false, 5], ['dupla', true, 4], ['dupla', true, 8],
  ['quarteto', false, 8], ['quarteto', false, 7], ['quarteto', true, 8], ['quarteto', true, 6], ['quarteto', true, 2]
].forEach(([f, sp, n]) => test(`invariantes: ${f} ${sp ? 'com' : 'sem'} cruzamento, ${n} times`, () => {
  for (let k = 0; k < 50; k++) checkInvariants(mkState(f, sp, n));
}));

// ---------- uniformidade (a probabilidade de cada pareamento válido deve ser igual)
test('dupla sem cruzamento: A0 cai com cada B com ~1/4 de chance', () => {
  const s = mkState('dupla', false, 4);
  const hits = [0, 0, 0, 0];
  const N = 40000;
  for (let k = 0; k < N; k++) {
    const r = S.draw(s);
    const team = r.teams.find((t) => t[0].id === s.potes[0].people[0].id);
    hits[s.potes[1].people.findIndex((p) => p.id === team[1].id)]++;
  }
  hits.forEach((h) => assert.ok(Math.abs(h / N - 0.25) < 0.015, 'viés: ' + hits));
});
test('dupla com cruzamento: A+ só cai com B− e nunca com B+', () => {
  const s = mkState('dupla', true, 4); // A+ = A0,A1 ; B− = B2,B3
  const a0 = s.potes[0].people[0].id;
  const bMinus = new Set([s.potes[1].people[2].id, s.potes[1].people[3].id]);
  const hits = {};
  const N = 20000;
  for (let k = 0; k < N; k++) {
    const team = S.draw(s).teams.find((t) => t.some((x) => x.id === a0));
    const partner = team.find((x) => x.pote === 'B');
    const isA0 = team[0].id === a0;
    // A0 pode estar num time par (A+ com B−) → parceiro sempre em B−
    assert.ok(isA0 && bMinus.has(partner.id), 'A+ com parceiro fora de B−');
    hits[partner.id] = (hits[partner.id] || 0) + 1;
  }
  Object.values(hits).forEach((h) => assert.ok(Math.abs(h / N - 0.5) < 0.02));
});
test('secureInt é uniforme em [0,n)', () => {
  const n = 7, N = 70000, c = new Array(n).fill(0);
  for (let k = 0; k < N; k++) c[S.secureInt(n)]++;
  c.forEach((x) => assert.ok(Math.abs(x / N - 1 / n) < 0.01, 'viés ' + c));
});
test('shuffle devolve permutação e não altera o original', () => {
  const a = [1, 2, 3, 4, 5];
  const b = S.shuffle(a);
  assert.deepStrictEqual(a, [1, 2, 3, 4, 5]);
  assert.deepStrictEqual([...b].sort(), [1, 2, 3, 4, 5]);
});

test('parseNames remove prefixo de WhatsApp (iPhone e Android) e ignora avisos do sistema', () => {
  const r = S.parseNames([
    '[10:23, 10/12/2026] Jonatan: A', 'JB',
    '10/12/2026 10:25 - Maria: 1. Gusta',
    '[10/12/2026 10:26:01] Beto: Deco',
    '10/12/2026 10:30 - Fulano entrou usando o link',
    '[10:23, 10/12/2026] Fulano:', 'Ana'].join('\n'));
  assert.deepStrictEqual(r.groups.A, ['JB', 'Gusta', 'Deco', 'Ana']);
  assert.strictEqual(r.names.length, 4);
});
test('parseNames não confunde nome com horário no meio', () => {
  assert.deepStrictEqual(S.parseNames('Ana 10:30\nBia').names, ['Ana 10:30', 'Bia']);
});

console.log(`\n${passed} testes passaram`);
