// Motor de análise comum à Câmara e ao Senado.
// Recebe todas as votações nominais já normalizadas e gera:
//  - categoria temática de cada votação (classificador por temas oficiais + palavras-chave);
//  - posição da FPA nas votações do agro;
//  - fidelidade de cada parlamentar a cada orientação (Governo, Oposição, Maioria, Minoria, partido, FPA), geral e por categoria;
//  - modelo de probabilidade de voto (regressão logística hierárquica: geral → partido → parlamentar) com teste retroativo;
//  - agregados orientação × categoria para o radar.
import fs from 'node:fs/promises';
import path from 'node:path';

export const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const asNS = c => (c === 'S' ? 'S' : (c === 'N' || c === 'O') ? 'N' : null);
const num = c => (c === 'S' ? 1 : (c === 'N' || c === 'O') ? -1 : 0);
export const FONTES = ['GOV', 'OPOS', 'MAI', 'MIN', 'PART', 'FPA'];
export const FONTE_NOME = { GOV: 'Governo', OPOS: 'Oposição', MAI: 'Maioria', MIN: 'Minoria', PART: 'Partido', FPA: 'FPA' };
const fonteDe = k => { const n = norm(k); if (n.startsWith('gov')) return 'GOV'; if (n.startsWith('opos')) return 'OPOS'; if (n.startsWith('maioria')) return 'MAI'; if (n.startsWith('minoria')) return 'MIN'; return null; };
export function oriPartido(o, partido) {
  if (!partido) return null;
  const np = norm(partido), ks = Object.keys(o).filter(k => !fonteDe(k));
  const k = ks.find(b => norm(b) === np) || ks.find(b => norm(b).length > np.length + 2 && norm(b).includes(np));
  return k ? o[k] : null;
}
const sig = z => 1 / (1 + Math.exp(-z));
function lev(a, b) { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]); for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
const LIGA = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
// todas as palavras do nome procurado aparecem no nome do parlamentar (tolera pequenos erros de grafia)
export function nomeBate(procurado, nome) {
  const a = norm(procurado).split(/\s+/).filter(w => !LIGA.has(w)), b = norm(nome).split(/\s+/).filter(w => !LIGA.has(w));
  return a.length > 0 && a.every(w => b.some(x => x === w || (w.length >= 6 && lev(w, x) <= 2)));
}
// classifica um texto (ementa) nas categorias e nos temas do agro
// redes sociais a partir de uma lista de endereços
export function redesDe(urls) {
  const r = {}; for (const u of urls || []) { const s = String(u).trim(); if (!s) continue; const l = s.toLowerCase();
    const k = l.includes('instagram') ? 'instagram' : (l.includes('twitter.com') || l.includes('x.com/')) ? 'x' : l.includes('facebook') ? 'facebook' : l.includes('youtube') ? 'youtube' : l.includes('tiktok') ? 'tiktok' : null;
    if (k && !r[k]) r[k] = s.startsWith('http') ? s : 'https://' + s; }
  return Object.keys(r).length ? r : null;
}
// temas citados num conjunto de falas: quantas falas mencionam cada tema (categorias e temas do agro)
export function temasDasFalas(cfg, textos) {
  const lex = [...Object.entries(cfg.taxonomia), ...Object.entries(cfg.categorias).map(([k, c]) => [k, k === 'Agro e abastecimento' ? [...(c.palavras || []), ...cfg.palavrasChaveAgro] : (c.palavras || [])])].map(([t, ks]) => [t, ks.map(norm)]);
  const cont = {}; for (const tx of textos) { const t = norm(tx); for (const [tema, ks] of lex) if (ks.some(k => t.includes(k))) cont[tema] = (cont[tema] || 0) + 1; }
  return { n: textos.length, temas: cont };
}
export function classificarTexto(cfg, texto, temasOficiais = []) {
  const t = norm(texto), tOf = temasOficiais.map(norm);
  const cats = Object.entries(cfg.categorias).filter(([, c]) => (c.temas || []).some(x => tOf.includes(norm(x))) || (c.palavras || []).some(p => t.includes(norm(p)))).map(([k]) => k);
  const agro = Object.entries(cfg.taxonomia).filter(([, ks]) => ks.some(k => t.includes(norm(k)))).map(([k]) => k);
  return { cats, agro };
}
const pct = (a, b) => (b ? Math.round(100 * a / b) : null);

// ---------- regressão logística com prior gaussiano (Newton) ----------
function resolver(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-9;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-9));
}
export function ajustar(X, y, w0, lambda, iters = 12) {
  const K = w0.length; let w = w0.slice();
  for (let it = 0; it < iters; it++) {
    const g = w.map((v, k) => lambda * (v - w0[k])), H = Array.from({ length: K }, (_, i) => Array.from({ length: K }, (_, j) => (i === j ? lambda : 0)));
    for (let r = 0; r < X.length; r++) {
      const x = X[r]; let z = 0; for (let k = 0; k < K; k++) z += w[k] * x[k];
      const p = sig(z), e = p - y[r], s = p * (1 - p);
      for (let i = 0; i < K; i++) { if (!x[i]) continue; g[i] += e * x[i]; for (let j = 0; j < K; j++) if (x[j]) H[i][j] += s * x[i] * x[j]; }
    }
    const d = resolver(H, g); let mx = 0;
    for (let k = 0; k < K; k++) { w[k] -= d[k]; mx = Math.max(mx, Math.abs(d[k])); }
    if (mx < 1e-4) break;
  }
  return w;
}
const prever = (w, x) => { let z = 0; for (let k = 0; k < w.length; k++) z += w[k] * x[k]; return z; };

// ---------- análise ----------
export async function analisar({ casa, prefixo, V, atuais, fpa, comissoes, cfg, OUT, metaExtra = {}, fotoPadrao, propsExtras = [], autorias = new Map(), extrasDep = new Map(), relatores = new Map() }) {
  const log = (...a) => console.log(`[${casa}]`, ...a);
  const M = cfg.modelo || { lambdaGlobal: 1, lambdaPartido: 20, lambdaIndividual: 8, kOffset: 8, fracaoTeste: 0.2 };
  const cats = Object.entries(cfg.categorias).map(([nome, c]) => ({ nome, temas: (c.temas || []).map(norm), pal: (c.palavras || []).map(norm) }));
  const kwAgro = cfg.palavrasChaveAgro.map(norm), temasAgro = cfg.temasCamaraAgro.map(norm);
  const taxo = Object.entries(cfg.taxonomia).map(([t, ks]) => [t, ks.map(norm)]);
  const minFPA = casa === 'senado' ? 5 : cfg.votosMinimosFPA;
  // núcleo da FPA: lideranças cujo voto majoritário define a orientação histórica
  const nomesNucleo = cfg.nucleoFPA?.[casa] || [], minNucleo = cfg.nucleoFPA?.minimoVotos?.[casa] ?? 2, desdeNucleo = cfg.nucleoFPA?.todasDesde || '9999';
  const nomesVistos = new Map(); for (const v of V) for (const x of v.lista) if (x.nome && !nomesVistos.has(x.dep)) nomesVistos.set(x.dep, x.nome);
  for (const [id, a] of atuais) if (a.nome && !nomesVistos.has(id)) nomesVistos.set(id, a.nome);
  const nucleo = nomesNucleo.map(n => { const hits = [...nomesVistos].filter(([, nome]) => nomeBate(n, nome)); return { procurado: n, ids: hits.map(([id]) => id), nomes: hits.map(([, nome]) => nome) }; });
  const idsNucleo = new Set(nucleo.flatMap(x => x.ids));
  log('núcleo FPA:', nucleo.map(x => `${x.procurado} → ${x.nomes.join('/') || 'NÃO ENCONTRADO'}`).join('; '));

  // 1. classificação e orientações canônicas
  for (const v of V) {
    const tOf = (v.temasOficiais || []).map(norm);
    let cs = cats.filter(c => c.temas.some(t => tOf.includes(t))).map(c => c.nome);
    if (!cs.length) cs = cats.filter(c => c.pal.some(p => v.texto.includes(p))).map(c => c.nome).slice(0, 2);
    v.cats = cs.length ? cs : ['Outros'];
    v.agro = !!(v.agroExtra || tOf.some(t => temasAgro.some(a => t.includes(a))) || kwAgro.some(k => v.texto.includes(k)));
    if (v.agro && !v.cats.includes('Agro e abastecimento')) v.cats.push('Agro e abastecimento');
    v.temas = v.agro ? (taxo.filter(([, ks]) => ks.some(k => v.texto.includes(k))).map(([t]) => t)) : [];
    if (v.agro && !v.temas.length) v.temas = ['Outros temas do agro'];
    v.tipo = /destaque|dvs|emenda aglutinativa|supressiva|emenda de plenario/.test(v.texto) ? 'destaque'
      : /requerimento|urgencia|retirada de pauta|adiamento|encerramento da discussao|calendario especial|quebra de intersticio/.test(v.texto) ? 'procedimento' : 'merito';
    v.peso = cfg.pesos[v.tipo] ?? 1;
    v.o = { GOV: 0, OPOS: 0, MAI: 0, MIN: 0, FPA: 0 };
    for (const [k, c] of Object.entries(v.orient)) { const f = fonteDe(k); if (f) v.o[f] = num(c); }
    // posição FPA: manual, painel, núcleo (agro sempre; demais votações do Plenário desde nucleoFPA.todasDesde), inferida
    let s = 0, n = 0; for (const x of v.lista) { if (!fpa.has(x.dep)) continue; const c = asNS(x.c); if (c === 'S') s++; else if (c === 'N') n++; }
    v.fpaSim = s; v.fpaNao = n; v.pos = null;
    let ns = 0, nn = 0; for (const x of v.lista) { if (!idsNucleo.has(x.dep)) continue; const c = asNS(x.c); if (c === 'S') ns++; else if (c === 'N') nn++; }
    v.nucleoSim = ns; v.nucleoNao = nn;
    v.nucleoPos = ns + nn >= minNucleo && ns !== nn ? (ns > nn ? 'S' : 'N') : null;
    const porProp = v.posProp !== undefined && (v.tipo === 'merito' || /urgencia/.test(v.texto));
    if (v.posManual !== undefined) { v.pos = v.posManual; v.posFonte = v.posManualFonte || 'manual'; }
    else if (porProp) { v.pos = v.posProp; v.posFonte = 'painel FPA'; }
    else if (v.nucleoPos && (v.agro || ((!v.orgao || v.orgao === 'PLEN') && v.data >= desdeNucleo))) { v.pos = v.nucleoPos; v.posFonte = 'núcleo FPA'; }
    else if (!v.agro) v.posFonte = (!v.orgao || v.orgao === 'PLEN') && v.data >= desdeNucleo ? (v.nucleoSim + v.nucleoNao ? 'núcleo dividido' : 'núcleo não votou') : 'fora do agro';
    else if (s + n >= minFPA && Math.max(s, n) / (s + n) >= cfg.consensoMinimoFPA) { v.pos = s >= n ? 'S' : 'N'; v.posFonte = 'inferida'; }
    else if (v.posExterna && v.tipo === 'merito') { v.pos = v.posExterna; v.posFonte = 'Câmara'; }
    else v.posFonte = s + n ? 'dividida' : 'sem dados';
    v.o.FPA = v.pos ? num(v.pos) : 0;
    const c0 = { S: 0, N: 0, O: 0, A: 0, P: 0 }; for (const x of v.lista) if (x.c) c0[x.c]++;
    v.placar = c0;
    v.aprov = v.aprovacao != null ? Number(v.aprovacao) : (c0.S > c0.N + c0.O ? 1 : 0);
    v.fpaVenceu = v.pos ? ((v.pos === 'S') === (v.aprov === 1)) : null;
  }
  V.sort((a, b) => a.data.localeCompare(b.data));
  const agro = V.filter(v => v.agro);
  log(V.length, 'votações nominais,', agro.length, 'do agro,', agro.filter(v => v.pos).length, 'com posição FPA no agro,', V.filter(v => v.pos).length, 'com posição FPA no total');

  // 2. linhas de treino por parlamentar
  const linhas = new Map(), info = new Map();
  for (let vi = 0; vi < V.length; vi++) {
    const v = V[vi];
    for (const x of v.lista) {
      const I = info.get(x.dep) || { nome: x.nome, uf: x.uf, partido: x.partido, primeiro: v.data, ultimo: v.data, votos: 0, votosPlen: 0 };
      I.ultimo = v.data; I.partido = x.partido || I.partido; I.uf = x.uf || I.uf; I.nome = x.nome || I.nome; I.votos++; if (!v.orgao || v.orgao === 'PLEN') I.votosPlen++; info.set(x.dep, I);
      const c = asNS(x.c); if (!c) continue;
      const part = num(oriPartido(v.orient, x.partido));
      const L = linhas.get(x.dep) || []; L.push({ x: [1, v.o.GOV, v.o.OPOS, v.o.MAI, v.o.MIN, part, v.o.FPA], y: c === 'S' ? 1 : 0, vi }); linhas.set(x.dep, L);
    }
  }
  // presença: só votações nominais do Plenário (nas comissões, só os membros votam)
  const datas = V.filter(v => !v.orgao || v.orgao === 'PLEN').map(v => v.data).sort();
  const ate = d => { let lo = 0, hi = datas.length; while (lo < hi) { const m = (lo + hi) >> 1; if (datas[m] <= d) lo = m + 1; else hi = m; } return lo; };
  const desde = d => { let lo = 0, hi = datas.length; while (lo < hi) { const m = (lo + hi) >> 1; if (datas[m] < d) lo = m + 1; else hi = m; } return lo; };

  // 3. modelo hierárquico
  const partidoAtual = id => atuais.get(id)?.partido || info.get(id)?.partido;
  function treinar(filtro) {
    const K = 7, zero = new Array(K).fill(0);
    const todos = [], ys = [];
    for (const L of linhas.values()) for (const r of L) if (filtro(r)) { todos.push(r.x); ys.push(r.y); }
    // amostra para o modelo geral (velocidade)
    const passo = Math.max(1, Math.floor(todos.length / 150000));
    const wG = ajustar(todos.filter((_, i) => i % passo === 0), ys.filter((_, i) => i % passo === 0), zero, M.lambdaGlobal);
    const porP = new Map();
    for (const [dep, L] of linhas) { const p = partidoAtual(dep); const o = porP.get(p) || { X: [], y: [] }; for (const r of L) if (filtro(r)) { o.X.push(r.x); o.y.push(r.y); } porP.set(p, o); }
    const wP = new Map([...porP].map(([p, o]) => [p, o.X.length ? ajustar(o.X, o.y, wG, M.lambdaPartido) : wG]));
    const wI = new Map(), off = new Map();
    for (const [dep, L] of linhas) {
      const tr = L.filter(filtro), prior = wP.get(partidoAtual(dep)) || wG;
      const w = tr.length ? ajustar(tr.map(r => r.x), tr.map(r => r.y), prior, M.lambdaIndividual) : prior;
      wI.set(dep, w);
      const acc = {};
      for (const r of tr) { const p = sig(prever(w, r.x)); for (const c of V[r.vi].cats) { const a = acc[c] ||= [0, 0, 0]; a[0] += r.y - p; a[1] += p * (1 - p); a[2]++; } }
      off.set(dep, Object.fromEntries(Object.entries(acc).filter(([, a]) => a[2] >= 3).map(([c, a]) => [c, a[0] / (a[1] + M.kOffset)])));
    }
    return { wG, wP, wI, off };
  }
  // 3a. teste retroativo: treina com as votações mais antigas e testa nas mais recentes
  const corte = V.length ? V[Math.floor(V.length * (1 - M.fracaoTeste))]?.data : null;
  let qualidade = null;
  if (corte) {
    const T = treinar(r => V[r.vi].data < corte);
    let n = 0, acertos = 0, brier = 0, nBase = 0, acBase = 0, acModeloBase = 0; const erroPlacar = new Map();
    for (const [dep, L] of linhas) for (const r of L) {
      const v = V[r.vi]; if (v.data < corte) continue;
      const w = T.wI.get(dep), ofs = T.off.get(dep) || {};
      let z = prever(w, r.x); for (const c of v.cats) z += ofs[c] || 0;
      const p = sig(z); n++; brier += (p - r.y) ** 2; if ((p >= 0.5) === (r.y === 1)) acertos++;
      if (r.x[5] !== 0) { nBase++; if ((r.x[5] > 0) === (r.y === 1)) acBase++; if ((p >= 0.5) === (r.y === 1)) acModeloBase++; }
      const e = erroPlacar.get(r.vi) || [0, 0]; e[0] += p; e[1] += r.y; erroPlacar.set(r.vi, e);
    }
    const errs = [...erroPlacar.values()].map(([p, y]) => Math.abs(p - y));
    qualidade = {
      corte, votosTeste: n, votacoesTeste: erroPlacar.size,
      acerto: pct(acertos, n), brier: n ? +(brier / n).toFixed(3) : null,
      acertoSegueOPartido: pct(acBase, nBase), acertoModeloMesmosVotos: pct(acModeloBase, nBase), coberturaPartido: pct(nBase, n),
      erroMedioPlacar: errs.length ? +(errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(1) : null
    };
    log('teste retroativo:', JSON.stringify(qualidade));
  }
  // 3b. modelo final com todos os dados
  const F = treinar(() => true);

  // 4. modelo de orientação provável de cada partido (a partir de Governo, Oposição, Maioria, Minoria e FPA)
  const partidosAtuais = [...new Set([...atuais.values()].map(a => a.partido))].filter(Boolean);
  const oriModelo = {};
  {
    const XG = [], yG = [], porP = {};
    for (const v of V) for (const p of partidosAtuais) {
      const c = asNS(oriPartido(v.orient, p)); if (!c) continue;
      const x = [1, v.o.GOV, v.o.OPOS, v.o.MAI, v.o.MIN, v.o.FPA]; XG.push(x); yG.push(c === 'S' ? 1 : 0);
      (porP[p] ||= { X: [], y: [] }).X.push(x); porP[p].y.push(c === 'S' ? 1 : 0);
    }
    const wG = XG.length ? ajustar(XG, yG, new Array(6).fill(0), 1) : new Array(6).fill(0);
    for (const p of partidosAtuais) oriModelo[p] = (porP[p] ? ajustar(porP[p].X, porP[p].y, wG, 10) : wG).map(z => +z.toFixed(3));
    oriModelo._geral = wG.map(z => +z.toFixed(3));
  }

  // 5. fidelidades por fonte, geral e por categoria
  const fid = new Map();
  for (const [dep, L] of linhas) {
    const f = {}; for (const k of FONTES) f[k] = { g: [0, 0], c: {} };
    for (const r of L) {
      const v = V[r.vi];
      [r.x[1], r.x[2], r.x[3], r.x[4], r.x[5], r.x[6]].forEach((o, i) => {
        if (!o) return; const k = FONTES[i], ok = (o > 0) === (r.y === 1) ? 1 : 0;
        f[k].g[0] += ok; f[k].g[1]++;
        for (const c of v.cats) { const a = f[k].c[c] ||= [0, 0]; a[0] += ok; a[1]++; }
      });
    }
    fid.set(dep, f);
  }

  // 6. indicadores do agro (iguais às versões anteriores)
  const S = new Map(), st = id => { if (!S.has(id)) S.set(id, { al: 0, alN: 0, ga: 0, gaN: 0, fa: 0, faN: 0, pres: 0, presN: 0, temas: {}, primeiro: null, ultimo: null }); return S.get(id); };
  for (const v of agro) for (const x of v.lista) {
    const s = st(x.dep), c = asNS(x.c);
    if (!s.primeiro || v.data < s.primeiro) s.primeiro = v.data; if (!s.ultimo || v.data > s.ultimo) s.ultimo = v.data;
    if (!c) continue;
    if (v.pos) { const ok = c === v.pos ? 1 : 0; s.al += ok * v.peso; s.alN += v.peso; for (const t of v.temas) { const T = s.temas[t] ||= [0, 0]; T[0] += ok; T[1]++; } }
    if (v.o.GOV) { s.gaN++; if ((v.o.GOV > 0) === (c === 'S')) s.ga++; }
    const op = asNS(oriPartido(v.orient, x.partido)); if (op) { s.faN++; if (c === op) s.fa++; }
  }
  // alinhamento com a FPA em todas as votações com posição (agro e demais temas)
  const AG = new Map();
  for (const v of V) if (v.pos) for (const x of v.lista) { const c = asNS(x.c); if (!c) continue; const a = AG.get(x.dep) || [0, 0]; a[1] += v.peso; if (c === v.pos) a[0] += v.peso; AG.set(x.dep, a); }
  const agroIdx = new Map(agro.map((v, i) => [v.id, i]));
  for (const [id, s] of S) for (const v of agro) if ((!v.orgao || v.orgao === 'PLEN') && v.data >= s.primeiro && v.data <= s.ultimo) { s.presN++; if (v.lista.some(x => x.dep === id && x.c)) s.pres++; }
  const contra = new Map();
  for (const v of agro) for (const x of v.lista) { const c = asNS(x.c), op = asNS(oriPartido(v.orient, x.partido)); if (v.pos && c && op && op !== v.pos) { const m = contra.get(x.dep) || [0, 0]; m[1]++; if (c === v.pos) m[0]++; contra.set(x.dep, m); } }
  const negoc = new Set([...contra].filter(([, [ok, n]]) => n >= 3 && ok / n >= 0.5).map(([d]) => d));

  // 7. parlamentares
  const ids = new Set([...atuais.keys(), ...info.keys()]);
  const r2 = z => +z.toFixed(2);
  const parlamentares = [...ids].map(id => {
    const a = atuais.get(id), I = info.get(id), s = S.get(id) || st(id), f = fid.get(id);
    const fontes = {}, fontesCat = {};
    if (f) for (const k of FONTES) {
      fontes[k] = [pct(...f[k].g), f[k].g[1]];
      const cc = Object.entries(f[k].c).filter(([, x]) => x[1] >= 5).map(([c, x]) => [c, [pct(...x), x[1]]]);
      if (cc.length) fontesCat[k] = Object.fromEntries(cc);
    }
    const presG = I ? (() => { const tot = ate(I.ultimo) - desde(I.primeiro); return tot ? Math.round(100 * Math.min(1, I.votosPlen / tot)) : null; })() : null;
    const off = F.off.get(id) || {};
    return {
      id, nome: a?.nome || I?.nome || String(id), partido: a?.partido || I?.partido || null, uf: a?.uf || I?.uf || null,
      foto: a?.foto || fotoPadrao(id), exercicio: !!a, fpa: fpa.get(id) || null,
      n: Math.round(s.alN), alinh: pct(s.al, s.alN), gov: fontes.GOV?.[0] ?? null, govAgro: pct(s.ga, s.gaN), fid: fontes.PART?.[0] ?? null, fidAgro: pct(s.fa, s.faN),
      pres: pct(s.pres, s.presN), presGeral: presG, alinhGeral: AG.get(id)?.[1] >= 5 ? Math.round(100 * AG.get(id)[0] / AG.get(id)[1]) : null, alinhGeralN: AG.get(id)?.[1] ? Math.round(AG.get(id)[1]) : 0, nVotos: I?.votos ?? 0, nPlen: I?.votosPlen ?? 0, nGov: fontes.GOV?.[1] ?? 0, nPart: fontes.PART?.[1] ?? 0, temas: s.temas, negociavel: negoc.has(id),
      fontes, fontesCat, w: (F.wI.get(id) || F.wP.get(a?.partido) || F.wG).map(r2),
      off: Object.fromEntries(Object.entries(off).filter(([, z]) => Math.abs(z) >= 0.05).map(([c, z]) => [c, r2(z)])),
      autoria: autorias.get(id) || null,
      redes: extrasDep.get(id)?.redes || null, falas: extrasDep.get(id)?.falas || null, aut: extrasDep.get(id)?.aut || null
    };
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));

  // 8. partidos
  const P = new Map();
  for (const d of parlamentares.filter(d => d.exercicio)) {
    const x = P.get(d.partido) || { sigla: d.partido, n: 0, fpa: 0, negociaveis: 0, soma: {} };
    x.n++; if (d.fpa) x.fpa++; if (d.negociavel) x.negociaveis++;
    for (const [k, val] of Object.entries({ alinh: d.alinh, gov: d.gov, govAgro: d.govAgro, OPOS: d.fontes.OPOS?.[0], MAI: d.fontes.MAI?.[0], MIN: d.fontes.MIN?.[0], PART: d.fontes.PART?.[0] })) if (val != null) { const q = x.soma[k] ||= [0, 0]; q[0] += val; q[1]++; }
    P.set(d.partido, x);
  }
  const rice = new Map();
  for (const v of agro) { const o = {}; for (const x of v.lista) { const c = asNS(x.c); if (c) (o[x.partido] ||= { S: 0, N: 0 })[c]++; } for (const [p, q] of Object.entries(o)) { const t = q.S + q.N; if (t >= (casa === 'senado' ? 3 : 5)) { const r = rice.get(p) || [0, 0]; r[0] += Math.abs(q.S - q.N) / t; r[1]++; rice.set(p, r); } } }
  const med = (x, k) => (x.soma[k] ? Math.round(x.soma[k][0] / x.soma[k][1]) : null);
  const partidos = [...P.values()].map(x => ({
    sigla: x.sigla, n: x.n, fpa: x.fpa, negociaveis: x.negociaveis, alinh: med(x, 'alinh'), gov: med(x, 'gov'), govAgro: med(x, 'govAgro'),
    opos: med(x, 'OPOS'), mai: med(x, 'MAI'), min: med(x, 'MIN'), fid: med(x, 'PART'),
    coesao: rice.get(x.sigla) ? Math.round(100 * rice.get(x.sigla)[0] / rice.get(x.sigla)[1]) : null, wOri: oriModelo[x.sigla] || oriModelo._geral
  })).sort((a, b) => b.n - a.n);

  // 9. radar orientação × categoria
  const fontesRadar = ['GOV', 'OPOS', 'MAI', 'MIN', 'FPA', ...partidosAtuais.map(p => 'P:' + p)];
  const catsRadar = ['Todas', ...cats.map(c => c.nome), 'Outros'];
  const R = {};
  for (const v of V) {
    const votantes = v.lista.map(x => asNS(x.c)).filter(Boolean);
    for (const f of fontesRadar) {
      const o = f.startsWith('P:') ? num(oriPartido(v.orient, f.slice(2))) : v.o[f];
      if (!o) continue;
      const lado = o > 0 ? 'S' : 'N', ades = votantes.length ? votantes.filter(c => c === lado).length / votantes.length : 0;
      for (const c of ['Todas', ...v.cats]) {
        const a = (R[f] ||= {})[c] ||= { n: 0, sim: 0, vit: 0, ades: 0, gN: 0, g: 0, fN: 0, fp: 0 };
        a.n++; if (o > 0) a.sim++; if ((o > 0) === (v.aprov === 1)) a.vit++; a.ades += ades;
        if (v.o.GOV && f !== 'GOV') { a.gN++; if (Math.sign(v.o.GOV) === Math.sign(o)) a.g++; }
        if (v.pos && f !== 'FPA') { a.fN++; if ((v.pos === 'S') === (o > 0)) a.fp++; }
      }
    }
  }
  const radar = { fontes: fontesRadar, nomes: Object.fromEntries(fontesRadar.map(f => [f, f.startsWith('P:') ? f.slice(2) : FONTE_NOME[f]])), cats: catsRadar, m: {} };
  for (const [f, cs] of Object.entries(R)) radar.m[f] = Object.fromEntries(Object.entries(cs).map(([c, a]) => [c, { n: a.n, sim: pct(a.sim, a.n), vit: pct(a.vit, a.n), ades: Math.round(100 * a.ades / a.n), gov: a.gN >= 3 ? pct(a.g, a.gN) : null, fpa: a.fN >= 3 ? pct(a.fp, a.fN) : null }]));

  // 10. saída
  const idx = parlamentares.map(d => d.id), posI = new Map(idx.map((id, i) => [id, i]));
  const votosOut = {};
  for (const v of V) { const arr = new Array(idx.length).fill('-'); for (const x of v.lista) if (posI.has(x.dep) && x.c) arr[posI.get(x.dep)] = x.c; votosOut[v.id] = arr.join(''); }
  const votacoesOut = [...V].sort((a, b) => b.data.localeCompare(a.data)).map(v => ({
    id: v.id, data: v.data, agro: !!v.agro, orgao: v.orgao, descricao: v.descricao, aprovacao: v.aprov, prop: v.prop, temasCamara: v.temasOficiais || [], temas: v.temas, cats: v.cats, tipo: v.tipo, peso: v.peso,
    orient: v.orient, fpaSim: v.fpaSim, fpaNao: v.fpaNao, nucleoSim: v.nucleoSim, nucleoNao: v.nucleoNao, nucleoPos: v.nucleoPos, pos: v.pos, posFonte: v.posFonte, placar: v.placar, fpaVenceu: v.fpaVenceu
  }));
  const contagemCats = {}; for (const v of V) for (const c of v.cats) contagemCats[c] = (contagemCats[c] || 0) + 1;
  await fs.mkdir(OUT, { recursive: true });
  const w = (f, d) => fs.writeFile(path.join(OUT, prefixo + f), JSON.stringify(d));
  await w('meta.json', {
    casa, geradoEm: new Date().toISOString(), ...metaExtra, autoridade: cfg.autoridade ? { pesos: cfg.autoridade.pesos, diasParada: cfg.autoridade.diasParada, anoInicial: cfg.autoridade.anoInicial, cargos: cfg.autoridade.cargos, comissoes: cfg.autoridade.comissoes, combinacaoCargos: cfg.autoridade.combinacaoCargos } : null,
    nucleo: nucleo.map(x => ({ procurado: x.procurado, nomes: x.nomes, ids: x.ids })),
    totais: { votacoes: V.length, nominais: V.length, agro: agro.length, comPosicao: agro.filter(v => v.pos).length, comPosicaoTodas: V.filter(v => v.pos).length, nucleoDesde: desdeNucleo, deputados: atuais.size },
    taxonomia: Object.keys(cfg.taxonomia), categorias: catsRadar.filter(c => c !== 'Todas' && contagemCats[c]), contagemCats,
    lexico: { categorias: Object.fromEntries(Object.entries(cfg.categorias).map(([k, c]) => [k, k === 'Agro e abastecimento' ? [...new Set([...(c.palavras || []), ...cfg.palavrasChaveAgro])] : (c.palavras || [])])), agro: cfg.taxonomia },
    modelo: { variaveis: ['Intercepto', ...FONTES.map(k => FONTE_NOME[k])], qualidade, geral: F.wG.map(r2), oriGeral: oriModelo._geral }
  });
  await w('deputados.json', parlamentares);
  await w('partidos.json', partidos);
  await w('votacoes.json', votacoesOut);
  await w('votos.json', { deputados: idx, votos: votosOut });
  await w('comissoes.json', comissoes);
  await w('orientacoes.json', radar);
  // proposições acompanhadas: as das votações do agro + lista extra (temas do agro na Câmara)
  const props = new Map();
  const classificar = texto => { const t = norm(texto); return { temas: taxo.filter(([, ks]) => ks.some(k => t.includes(k))).map(([x]) => x), cats: cats.filter(c => c.pal.some(p => t.includes(p))).map(c => c.nome) }; };
  for (const x of propsExtras) if (x.id && !props.has(String(x.id))) props.set(String(x.id), { id: String(x.id), rotulo: x.rotulo, ementa: x.ementa || '', ano: x.ano || null, agro: true, ...classificar(x.ementa), votacoes: 0, ultima: null });
  for (const v of V) {
    if (!v.prop?.id || !v.prop.rotulo) continue;
    const k = String(v.prop.id), o = props.get(k) || { id: k, rotulo: v.prop.rotulo, ementa: v.prop.ementa || '', ano: null, temas: v.temas, cats: v.cats, votacoes: 0, ultima: null };
    o.agro = o.agro || !!v.agro;
    o.votacoes++; if (!o.ultima || v.data >= o.ultima.data) o.ultima = { id: v.id, data: v.data, pos: v.pos, posFonte: v.posFonte, nucleoPos: v.nucleoPos, fpaVenceu: v.fpaVenceu, placar: v.placar, tipo: v.tipo };
    if (v.tipo === 'merito' && v.nucleoPos && (!o.nucleo || v.data >= o.nucleo.data)) o.nucleo = { pos: v.nucleoPos, data: v.data, sim: v.nucleoSim, nao: v.nucleoNao };
    if (!o.temas?.length) o.temas = v.temas; props.set(k, o);
  }
  for (const [k, o] of props) { const r = relatores.get(k); if (r) o.relator = r; }
  await w('proposicoes.json', [...props.values()].sort((a, b) => ((b.ultima?.data || '') + b.id).localeCompare((a.ultima?.data || '') + a.id)));
  // série mensal de vitórias e derrotas (painel)
  const meses = {}; for (const v of agro) if (v.fpaVenceu != null) { const m = v.data.slice(0, 7); const o = meses[m] ||= { v: 0, d: 0 }; v.fpaVenceu ? o.v++ : o.d++; }
  await w('serie.json', Object.entries(meses).sort().map(([mes, o]) => ({ mes, ...o })));
  log('pronto');
}
