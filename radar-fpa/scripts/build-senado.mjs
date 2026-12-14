// Radar Legislativo FPA — pipeline de dados do Senado Federal.
// Gera public/data/senado-*.json no mesmo formato da Câmara.
// Uso: node scripts/build-senado.mjs            (dados reais)
//      node scripts/build-senado.mjs --exemplo  (dados fictícios de scripts/fixtures)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data');
const API = 'https://legis.senado.leg.br/dadosabertos';
const FIXTURES = process.env.FIXTURES ? path.resolve(ROOT, process.env.FIXTURES)
  : process.argv.includes('--exemplo') ? path.join(ROOT, 'scripts', 'fixtures') : null;

const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'config.json'), 'utf8'));
const posArq = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'posicoes-fpa.json'), 'utf8'));
const manual = posArq.posicoesSenado || {};
let listaFPA = { codigos: [], nomes: [] };
try { listaFPA = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'fpa-senadores.json'), 'utf8')); } catch {}

const log = (...a) => console.log('[senado]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const fixtureSenado = p => 'senado' + p.replace(/[^a-zA-Z0-9]+/g, '_') + '.json';
async function get(p, { optional = true } = {}) {
  if (FIXTURES) { try { return JSON.parse(await fs.readFile(path.join(FIXTURES, fixtureSenado(p)), 'utf8')); } catch { return null; } }
  for (let t = 1; t <= 4; t++) {
    try {
      const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 180000);
      const r = await fetch(API + p, { headers: { accept: 'application/json' }, signal: ctrl.signal });
      clearTimeout(tm);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(r.status + ' ' + p);
      const txt = await r.text();
      if (!txt.trim()) return null;
      return JSON.parse(txt);
    } catch (e) { if (t === 4) { if (optional) { log('aviso:', e.message); return null; } throw e; } await sleep(1500 * t); }
  }
}
async function pool(items, n, fn) { const res = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; res[k] = await fn(items[k]); } })); return res; }
// busca em profundidade: devolve todos os objetos que satisfazem o teste (a API do Senado varia a forma de aninhar)
function achar(o, teste, out = []) { if (Array.isArray(o)) o.forEach(x => achar(x, teste, out)); else if (o && typeof o === 'object') { if (teste(o)) out.push(o); Object.values(o).forEach(v => achar(v, teste, out)); } return out; }

const VOTO = v => { const n = norm(v); if (n === 'sim') return 'S'; if (n === 'nao') return 'N'; if (n.startsWith('abst')) return 'A'; if (n.startsWith('obstru') || n === 'p-od') return 'O'; if (n.startsWith('presidente')) return 'P'; return null; };
const ORI = v => { const n = norm(v); return n === 'sim' ? 'S' : n === 'nao' ? 'N' : n.startsWith('liber') ? 'L' : n.startsWith('obstru') ? 'O' : null; };
const asNS = c => (c === 'S' ? 'S' : (c === 'N' || c === 'O') ? 'N' : null);

// ---------- 1. senadores em exercício ----------
const lista = await get('/senador/lista/atual.json');
const atuais = new Map();
for (const p of achar(lista, o => o.IdentificacaoParlamentar)) {
  const i = p.IdentificacaoParlamentar, id = Number(i.CodigoParlamentar);
  if (id) atuais.set(id, { id, nome: i.NomeParlamentar, partido: i.SiglaPartidoParlamentar, uf: i.UfParlamentar, foto: i.UrlFotoParlamentar || null, bloco: i.Bloco?.NomeApelido || null });
}
log(atuais.size, 'senadores em exercício');
if (!atuais.size) { log('sem dados do Senado; nada gerado'); process.exit(0); }

// ---------- 2. comissões e frente ----------
const coleg = await get('/comissao/lista/colegiados.json');
const colegiados = achar(coleg, o => o.Codigo && o.Sigla && o.Nome);
async function membrosDe(codigo) {
  const j = await get(`/composicao/comissao/${codigo}.json`);
  const ms = achar(j, o => o.CodigoParlamentar || o.IdentificacaoParlamentar?.CodigoParlamentar);
  const vist = new Set(), out = [];
  for (const m of ms) {
    const id = Number(m.CodigoParlamentar || m.IdentificacaoParlamentar?.CodigoParlamentar);
    const part = m.DescricaoParticipacao || m.Participacao || '';
    if (!id || vist.has(id) || /suplente/i.test(part)) continue;
    vist.add(id); out.push({ id, cargo: m.DescricaoCargo || m.Cargo || (part || 'Titular') });
  }
  return out;
}
const comissoes = (await pool(cfg.senadoComissoes || [], 3, async sigla => {
  const c = colegiados.find(x => norm(x.Sigla) === norm(sigla)); if (!c) return null;
  return { sigla: c.Sigla, id: Number(c.Codigo), nome: c.Nome, membros: await membrosDe(c.Codigo) };
})).filter(Boolean);

const fpa = new Map();
for (const c of listaFPA.codigos || []) fpa.set(Number(c), 'Membro');
const nomesFPA = new Set((listaFPA.nomes || []).map(norm));
for (const s of atuais.values()) if (nomesFPA.has(norm(s.nome))) fpa.set(s.id, 'Membro');
let fonteFPA = fpa.size ? 'config/fpa-senadores.json' : null;
if (!fpa.size) {
  const f = colegiados.find(x => /frente/.test(norm(x.Nome)) && /agropecu/.test(norm(x.Nome)));
  if (f) { for (const m of await membrosDe(f.Codigo)) if (atuais.has(m.id)) fpa.set(m.id, m.cargo || 'Membro'); if (fpa.size) fonteFPA = `colegiado ${f.Sigla} do Senado`; }
}
log('FPA no Senado:', fpa.size, 'senadores', fonteFPA ? `(${fonteFPA})` : '(sem lista: cadastre em config/fpa-senadores.json)');

// ---------- 3. votações nominais ----------
const anoAtual = new Date().getFullYear(), anos = [];
for (let a = cfg.anoInicial; a <= anoAtual; a++) anos.push(a);
const votacoes = [];
for (const ano of anos) {
  const j = await get(`/votacao?ano=${ano}`);
  for (const v of Array.isArray(j) ? j : achar(j, o => o.votos && (o.codigoSessaoVotacao || o.sequencialVotacao))) {
    if (v.votacaoSecreta === 'S' || !Array.isArray(v.votos) || !v.votos.length) continue;
    const lista = v.votos.map(x => ({ dep: Number(x.codigoParlamentar), c: VOTO(x.siglaVotoParlamentar), partido: x.siglaPartidoParlamentar, uf: x.siglaUFParlamentar, nome: x.nomeParlamentar })).filter(x => x.dep);
    votacoes.push({ id: String(v.codigoSessaoVotacao || v.sequencialVotacao), seq: v.sequencialVotacao, data: String(v.dataSessao || '').slice(0, 10), v, lista });
  }
  log(ano, ':', votacoes.length, 'votações nominais acumuladas');
}

// ---------- 4. orientações (uma consulta por dia de sessão) ----------
const datas = [...new Set(votacoes.map(v => v.data))].filter(Boolean);
const oriPorSeq = new Map();
await pool(datas, 4, async d => {
  const j = await get(`/plenario/votacao/orientacaoBancada/${d.replace(/-/g, '')}.json`);
  for (const vt of achar(j, o => Array.isArray(o.orientacoesLideranca))) {
    const o = {}; for (const x of vt.orientacoesLideranca) { const c = ORI(x.voto); if (c && x.partido) o[x.partido] = c; }
    oriPorSeq.set(String(vt.sequencialVotacao), o);
  }
});
for (const v of votacoes) v.orient = oriPorSeq.get(String(v.seq)) || {};
log(datas.length, 'dias de sessão,', oriPorSeq.size, 'votações com orientação');

// ---------- 5. votações do agro e posição FPA ----------
let camara = []; try { camara = JSON.parse(await fs.readFile(path.join(OUT, 'votacoes.json'), 'utf8')); } catch {}
const posCamara = new Map();
for (const v of camara) if (v.pos && v.tipo === 'merito' && v.prop?.rotulo) posCamara.set(norm(v.prop.rotulo).replace(/\s+/g, ' '), v.pos);
const kw = cfg.palavrasChaveAgro.map(norm);
const taxo = Object.entries(cfg.taxonomia).map(([t, ks]) => [t, ks.map(norm)]);
const agro = [];
for (const x of votacoes) {
  const v = x.v, rotulo = v.identificacao || (v.sigla ? `${v.sigla} ${v.numero}/${v.ano}` : null);
  const texto = norm(`${v.ementa || ''} ${v.descricaoVotacao || ''}`);
  const chave = norm(rotulo).replace(/\s+/g, ' ');
  if (!kw.some(k => texto.includes(k)) && !posCamara.has(chave)) continue;
  const temas = taxo.filter(([, ks]) => ks.some(k => texto.includes(k))).map(([t]) => t);
  const tipo = /destaque|emenda/.test(norm(v.descricaoVotacao)) ? 'destaque' : /requerimento|urgencia|calendario especial/.test(norm(v.descricaoVotacao)) ? 'procedimento' : 'merito';
  let s = 0, n = 0; for (const y of x.lista) { if (!fpa.has(y.dep)) continue; const c = asNS(y.c); if (c === 'S') s++; else if (c === 'N') n++; }
  let pos = null, posFonte;
  if (x.id in manual) { pos = manual[x.id] ? (norm(manual[x.id]).startsWith('s') ? 'S' : 'N') : null; posFonte = 'manual'; }
  else if (s + n >= 5 && Math.max(s, n) / (s + n) >= cfg.consensoMinimoFPA) { pos = s >= n ? 'S' : 'N'; posFonte = 'inferida'; }
  else if (tipo === 'merito' && posCamara.has(chave)) { pos = posCamara.get(chave); posFonte = 'Câmara'; }
  else posFonte = s + n ? 'dividida' : 'sem dados';
  const aprov = v.resultadoVotacao === 'A' ? 1 : v.resultadoVotacao === 'R' ? 0 : null;
  agro.push({
    id: x.id, data: x.data, orgao: v.informeLegislativo?.siglaColegiado || 'PLEN', descricao: v.descricaoVotacao || '', aprovacao: aprov,
    prop: rotulo ? { id: v.codigoMateria ? String(v.codigoMateria) : null, rotulo, ementa: v.ementa || '' } : null,
    temas: temas.length ? temas : ['Outros temas do agro'], tipo, peso: cfg.pesos[tipo] ?? 1, orient: x.orient, lista: x.lista,
    fpaSim: s, fpaNao: n, pos, posFonte, fpaVenceu: pos && aprov != null ? ((pos === 'S') === (aprov === 1)) : null
  });
}
agro.sort((a, b) => b.data.localeCompare(a.data));
log(agro.length, 'votações do agro,', agro.filter(v => v.pos).length, 'com posição FPA');

// ---------- 6. índices ----------
const govKey = o => Object.keys(o).find(k => norm(k).startsWith('gov'));
const oriPartido = (o, p) => { if (!p) return null; const np = norm(p); const k = Object.keys(o).find(b => norm(b) === np) || Object.keys(o).find(b => norm(b).length > np.length + 2 && norm(b).includes(np)); return k ? o[k] : null; };
const pct = (a, b) => (b ? Math.round(100 * a / b) : null);
const S = new Map(), st = id => { if (!S.has(id)) S.set(id, { al: 0, alN: 0, ga: 0, gaN: 0, fa: 0, faN: 0, g: 0, gN: 0, f: 0, fN: 0, pres: 0, presN: 0, temas: {}, primeiro: null, ultimo: null, partido: null, nome: null, uf: null }); return S.get(id); };
for (const x of votacoes) {
  const og = govKey(x.orient) ? asNS(x.orient[govKey(x.orient)]) : null;
  for (const y of x.lista) { const s = st(y.dep), c = asNS(y.c); s.nome ||= y.nome; s.uf ||= y.uf; if (!s.ultimo || x.data >= s.ultimo) { s.ultimo = x.data; s.partido = y.partido; } if (!c) continue; if (og) { s.gN++; if (c === og) s.g++; } const op = asNS(oriPartido(x.orient, y.partido)); if (op) { s.fN++; if (c === op) s.f++; } }
}
for (const v of agro) {
  const og = govKey(v.orient) ? asNS(v.orient[govKey(v.orient)]) : null;
  for (const y of v.lista) {
    const s = st(y.dep), c = asNS(y.c);
    if (!s.primeiro || v.data < s.primeiro) s.primeiro = v.data;
    if (!c) continue;
    if (v.pos) { const ok = c === v.pos ? 1 : 0; s.al += ok * v.peso; s.alN += v.peso; for (const t of v.temas) { const T = s.temas[t] ||= [0, 0]; T[0] += ok; T[1]++; } }
    if (og) { s.gaN++; if (c === og) s.ga++; }
    const op = asNS(oriPartido(v.orient, y.partido)); if (op) { s.faN++; if (c === op) s.fa++; }
  }
}
for (const [id, s] of S) for (const v of agro) if (s.primeiro && v.data >= s.primeiro && v.data <= s.ultimo) { s.presN++; if (v.lista.some(y => y.dep === id && y.c)) s.pres++; }
const contra = new Map();
for (const v of agro) for (const y of v.lista) { const c = asNS(y.c), op = asNS(oriPartido(v.orient, y.partido)); if (v.pos && c && op && op !== v.pos) { const m = contra.get(y.dep) || [0, 0]; m[1]++; if (c === v.pos) m[0]++; contra.set(y.dep, m); } }
const negoc = new Set([...contra].filter(([, [ok, n]]) => n >= 3 && ok / n >= 0.5).map(([d]) => d));
const ids = new Set([...atuais.keys(), ...S.keys()]);
const parlamentares = [...ids].map(id => {
  const a = atuais.get(id), s = S.get(id) || st(id);
  return { id, nome: a?.nome || s.nome || String(id), partido: a?.partido || s.partido, uf: a?.uf || s.uf, foto: a?.foto || `https://www.senado.leg.br/senadores/img/fotos-oficiais/senador${id}.jpg`,
    exercicio: !!a, fpa: fpa.get(id) || null, n: Math.round(s.alN), alinh: pct(s.al, s.alN), gov: pct(s.g, s.gN), govAgro: pct(s.ga, s.gaN), fid: pct(s.f, s.fN), fidAgro: pct(s.fa, s.faN),
    pres: pct(s.pres, s.presN), temas: s.temas, negociavel: negoc.has(id) };
}).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));

const P = new Map();
for (const d of parlamentares.filter(d => d.exercicio)) {
  const x = P.get(d.partido) || { sigla: d.partido, n: 0, fpa: 0, al: [], gov: [], ga: [], negociaveis: 0 };
  x.n++; if (d.fpa) x.fpa++; if (d.negociavel) x.negociaveis++;
  if (d.alinh != null) x.al.push(d.alinh); if (d.gov != null) x.gov.push(d.gov); if (d.govAgro != null) x.ga.push(d.govAgro);
  P.set(d.partido, x);
}
const media = a => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null);
const rice = new Map();
for (const v of agro) { const o = {}; for (const y of v.lista) { const c = asNS(y.c); if (c) (o[y.partido] ||= { S: 0, N: 0 })[c]++; } for (const [p, q] of Object.entries(o)) { const t = q.S + q.N; if (t >= 3) { const r = rice.get(p) || [0, 0]; r[0] += Math.abs(q.S - q.N) / t; r[1]++; rice.set(p, r); } } }
const partidos = [...P.values()].map(x => ({ sigla: x.sigla, n: x.n, fpa: x.fpa, alinh: media(x.al), gov: media(x.gov), govAgro: media(x.ga), coesao: rice.get(x.sigla) ? Math.round(100 * rice.get(x.sigla)[0] / rice.get(x.sigla)[1]) : null, negociaveis: x.negociaveis })).sort((a, b) => b.n - a.n);

// ---------- 7. saída ----------
const idx = parlamentares.map(d => d.id), pos = new Map(idx.map((id, i) => [id, i]));
const votosOut = {};
for (const v of agro) { const arr = new Array(idx.length).fill('-'); for (const y of v.lista) if (pos.has(y.dep) && y.c) arr[pos.get(y.dep)] = y.c; votosOut[v.id] = arr.join(''); }
const votacoesOut = agro.map(({ lista, ...v }) => { const c = { S: 0, N: 0, O: 0, A: 0, P: 0 }; for (const y of lista) if (y.c) c[y.c]++; return { ...v, placar: c }; });
await fs.mkdir(OUT, { recursive: true });
const w = (f, d) => fs.writeFile(path.join(OUT, 'senado-' + f), JSON.stringify(d));
await w('meta.json', {
  casa: 'senado', geradoEm: new Date().toISOString(), amostra: !!FIXTURES, legislatura: null, anos,
  fpa: fpa.size ? { titulo: 'Frente Parlamentar da Agropecuária (senadores)', fonte: fonteFPA, membros: fpa.size } : null,
  totais: { votacoes: votacoes.length, nominais: votacoes.length, agro: agro.length, comPosicao: agro.filter(v => v.pos).length, deputados: atuais.size },
  taxonomia: Object.keys(cfg.taxonomia), comissoes: comissoes.map(c => c.sigla)
});
await w('deputados.json', parlamentares);
await w('partidos.json', partidos);
await w('votacoes.json', votacoesOut);
await w('votos.json', { deputados: idx, votos: votosOut });
await w('comissoes.json', comissoes);
log('pronto');
