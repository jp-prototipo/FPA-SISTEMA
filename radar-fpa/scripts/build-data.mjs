// Radar Legislativo FPA — pipeline de dados da Câmara dos Deputados.
// Baixa os arquivos anuais e a API de Dados Abertos, identifica as votações do agro,
// os membros da FPA e calcula os índices. Gera JSON estático em public/data/.
//
// Uso:  node scripts/build-data.mjs
//       node scripts/build-data.mjs --exemplo   (dados fictícios de scripts/fixtures, sem internet)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data');
const CACHE = path.join(ROOT, '.cache');
const API = 'https://dadosabertos.camara.leg.br/api/v2';
const ARQ = 'https://dadosabertos.camara.leg.br/arquivos';
const FIXTURES = process.env.FIXTURES ? path.resolve(ROOT, process.env.FIXTURES)
  : process.argv.includes('--exemplo') ? path.join(ROOT, 'scripts', 'fixtures') : null;

const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'config.json'), 'utf8'));
const manual = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'posicoes-fpa.json'), 'utf8')).posicoes || {};

const log = (...a) => console.log('[radar]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- acesso a dados ----------
function fixtureName(url) {
  if (url.startsWith(ARQ)) return 'arq_' + path.basename(url);
  return 'api' + url.slice(API.length).replace(/[^a-zA-Z0-9]+/g, '_') + '.json';
}

async function getJson(url, { optional = false, timeout = 180000 } = {}) {
  if (FIXTURES) {
    try { return JSON.parse(await fs.readFile(path.join(FIXTURES, fixtureName(url)), 'utf8')); }
    catch { if (optional) return null; return { dados: [] }; }
  }
  for (let tentativa = 1; tentativa <= 4; tentativa++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeout);
      const res = await fetch(url, { headers: { accept: 'application/json' }, signal: ctrl.signal });
      clearTimeout(t);
      if (res.status === 404) { if (optional) return null; throw new Error('404 ' + url); }
      if (res.status === 429 || res.status >= 500) throw new Error(res.status + ' ' + url);
      if (!res.ok) throw new Error(res.status + ' ' + url);
      return await res.json();
    } catch (e) {
      if (tentativa === 4) { if (optional) { log('aviso:', e.message); return null; } throw e; }
      await sleep(1500 * tentativa);
    }
  }
}

async function apiAll(p) {
  let url = API + p, out = [];
  for (let page = 0; url && page < 60; page++) {
    const j = await getJson(url, { optional: true });
    if (!j) break;
    out = out.concat(j.dados || []);
    const next = (j.links || []).find(l => l.rel === 'next');
    url = next && !FIXTURES ? next.href : null;
  }
  return out;
}

async function pool(items, n, fn) {
  const res = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; res[k] = await fn(items[k], k); } }));
  return res;
}

// lê um campo aceitando os dois formatos da Câmara (achatado "deputado_id" ou aninhado "deputado_.id")
function g(o, ...keys) {
  for (const k of keys) {
    const v = k.split('.').reduce((a, p) => (a == null ? undefined : a[p]), o);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const VOTO = { sim: 'S', nao: 'N', obstrucao: 'O', abstencao: 'A', 'artigo 17': 'P' };
const codVoto = v => VOTO[norm(v).trim()] || null;
const ORI = { sim: 'S', nao: 'N', liberado: 'L', obstrucao: 'O' };
const codOri = v => ORI[norm(v).trim()] || null;
const asNS = c => (c === 'S' ? 'S' : (c === 'N' || c === 'O') ? 'N' : null); // obstrução conta como Não

// ---------- 1. legislatura, deputados e FPA ----------
log('legislatura atual…');
const legs = await getJson(API + '/legislaturas?itens=1&ordem=DESC&ordenarPor=id', { optional: true });
const legislatura = Number(g(legs?.dados?.[0] || {}, 'id')) || 57;

log('deputados em exercício…');
const depsApi = await apiAll('/deputados?itens=100&ordem=ASC&ordenarPor=nome');
const deputadosAtuais = new Map(depsApi.map(d => [Number(d.id), {
  id: Number(d.id), nome: d.nome, partido: d.siglaPartido, uf: d.siglaUf, foto: d.urlFoto || null, email: d.email || null
}]));
log(deputadosAtuais.size, 'deputados');

log('Frente Parlamentar da Agropecuária…');
const reFrente = new RegExp(cfg.frenteRegex, 'i');
let fpa = null;
for (const leg of [legislatura, legislatura - 1]) {
  const frentes = await apiAll(`/frentes?idLegislatura=${leg}&itens=100`);
  const f = frentes.find(x => reFrente.test(norm(x.titulo)));
  if (f) { fpa = { id: Number(f.id), titulo: f.titulo, legislatura: leg }; break; }
}
const membrosFPA = new Map();
if (fpa) {
  const m = await apiAll(`/frentes/${fpa.id}/membros`);
  for (const d of m) membrosFPA.set(Number(d.id), d.titulo || 'Membro');
  fpa.membros = membrosFPA.size;
  log('FPA', fpa.id, fpa.titulo, membrosFPA.size, 'membros');
} else log('aviso: FPA não encontrada; a posição FPA usará só config/posicoes-fpa.json');

// ---------- 2. arquivos anuais ----------
const anoAtual = new Date().getFullYear();
const anos = []; for (let a = cfg.anoInicial; a <= anoAtual; a++) anos.push(a);
const votacoes = new Map(), votos = new Map(), orient = new Map(), props = new Map();
for (const ano of anos) {
  log('baixando', ano, '…');
  const [v, vv, vo, vp] = await Promise.all(['votacoes', 'votacoesVotos', 'votacoesOrientacoes', 'votacoesProposicoes']
    .map(n => getJson(`${ARQ}/${n}/json/${n}-${ano}.json`, { optional: true })));
  for (const x of v?.dados || []) votacoes.set(String(g(x, 'id')), x);
  for (const x of vv?.dados || []) {
    const id = String(g(x, 'idVotacao')), c = codVoto(g(x, 'voto', 'tipoVoto'));
    const dep = Number(g(x, 'deputado_id', 'deputado_.id'));
    if (!c || !dep) continue;
    if (!votos.has(id)) votos.set(id, []);
    votos.get(id).push({ dep, c, partido: g(x, 'deputado_siglaPartido', 'deputado_.siglaPartido'), uf: g(x, 'deputado_siglaUf', 'deputado_.siglaUf'), nome: g(x, 'deputado_nome', 'deputado_.nome') });
  }
  for (const x of vo?.dados || []) {
    const id = String(g(x, 'idVotacao')), c = codOri(g(x, 'orientacao', 'orientacaoVoto'));
    const b = g(x, 'siglaBancada', 'siglaPartidoBloco');
    if (!c || !b) continue;
    if (!orient.has(id)) orient.set(id, {});
    orient.get(id)[b] = c;
  }
  for (const x of vp?.dados || []) {
    const id = String(g(x, 'idVotacao'));
    if (!props.has(id)) props.set(id, x);
  }
}
log(votacoes.size, 'votações,', votos.size, 'com votos nominais');

// ---------- 3. temas das proposições ----------
await fs.mkdir(CACHE, { recursive: true });
const cacheFile = path.join(CACHE, 'temas.json');
let cacheTemas = {}; try { cacheTemas = JSON.parse(await fs.readFile(cacheFile, 'utf8')); } catch {}
const propIds = [...new Set([...votos.keys()].map(id => {
  const p = props.get(id), v = votacoes.get(id) || {};
  return g(p || {}, 'proposicao_id', 'proposicao_.id') || g(v, 'ultimaApresentacaoProposicao_idProposicao', 'proposicaoObjeto_id');
}).filter(Boolean).map(String))];
const faltam = propIds.filter(id => !(id in cacheTemas));
log('temas:', propIds.length, 'proposições,', faltam.length, 'a consultar');
await pool(faltam, 6, async id => {
  const j = await getJson(`${API}/proposicoes/${id}/temas`, { optional: true });
  cacheTemas[id] = (j?.dados || []).map(t => t.tema).filter(Boolean);
});
await fs.writeFile(cacheFile, JSON.stringify(cacheTemas));

// ---------- 4. votações do agro ----------
const kw = cfg.palavrasChaveAgro.map(norm);
const temasAgro = cfg.temasCamaraAgro.map(norm);
const taxo = Object.entries(cfg.taxonomia).map(([t, ks]) => [t, ks.map(norm)]);
const agro = [];
for (const [id, lista] of votos) {
  const v = votacoes.get(id) || {}, p = props.get(id) || {};
  const propId = String(g(p, 'proposicao_id', 'proposicao_.id') || g(v, 'ultimaApresentacaoProposicao_idProposicao') || '');
  const temasCam = cacheTemas[propId] || [];
  const desc = g(v, 'descricao') || g(p, 'descricao') || '';
  const ementa = g(p, 'proposicao_ementa', 'proposicao_.ementa') || g(v, 'ultimaApresentacaoProposicao_descricao') || '';
  const texto = norm(desc + ' ' + ementa + ' ' + (g(p, 'proposicao_titulo') || ''));
  const porTema = temasCam.some(t => temasAgro.some(a => norm(t).includes(a)));
  const porPalavra = kw.some(k => texto.includes(k));
  if (!porTema && !porPalavra) continue;
  const temas = taxo.filter(([, ks]) => ks.some(k => texto.includes(k))).map(([t]) => t);
  const tipo = /destaque|dvs|emenda aglutinativa|supressiva/.test(texto) ? 'destaque'
    : /requerimento|urgencia|retirada de pauta|adiamento|encerramento da discussao|quebra de intersticio/.test(texto) ? 'procedimento' : 'merito';
  const sigla = g(p, 'proposicao_siglaTipo', 'proposicao_.siglaTipo'), num = g(p, 'proposicao_numero', 'proposicao_.numero'), ano = g(p, 'proposicao_ano', 'proposicao_.ano');
  agro.push({
    id, data: String(g(v, 'data', 'dataHoraRegistro') || g(p, 'data') || '').slice(0, 10),
    orgao: g(v, 'siglaOrgao') || 'PLEN', descricao: desc, aprovacao: g(v, 'aprovacao') ?? null,
    prop: propId ? { id: propId, rotulo: sigla ? `${sigla} ${num}/${ano}` : null, ementa } : null,
    temasCamara: temasCam, temas: temas.length ? temas : ['Outros temas do agro'], tipo, peso: cfg.pesos[tipo] ?? 1,
    orient: orient.get(id) || {}, lista
  });
}
agro.sort((a, b) => b.data.localeCompare(a.data));
log(agro.length, 'votações nominais do agro');

// ---------- 5. posição FPA ----------
for (const v of agro) {
  let s = 0, n = 0;
  for (const x of v.lista) { if (!membrosFPA.has(x.dep)) continue; const c = asNS(x.c); if (c === 'S') s++; else if (c === 'N') n++; }
  v.fpaSim = s; v.fpaNao = n;
  if (v.id in manual) { v.pos = manual[v.id] ? (norm(manual[v.id]).startsWith('s') ? 'S' : 'N') : null; v.posFonte = 'manual'; continue; }
  const tot = s + n;
  if (tot >= cfg.votosMinimosFPA && Math.max(s, n) / tot >= cfg.consensoMinimoFPA) { v.pos = s >= n ? 'S' : 'N'; v.posFonte = 'inferida'; }
  else { v.pos = null; v.posFonte = tot ? 'dividida' : 'sem dados'; }
}

// ---------- 6. índices por deputado ----------
const govKey = o => Object.keys(o).find(k => norm(k).startsWith('gov'));
function oriPartido(o, partido) {
  if (!partido) return null;
  if (o[partido]) return o[partido];
  const np = norm(partido);
  const k = Object.keys(o).find(b => norm(b) === np) || Object.keys(o).find(b => norm(b).length > np.length + 2 && norm(b).includes(np));
  return k ? o[k] : null;
}
const stats = new Map();
const st = id => { if (!stats.has(id)) stats.set(id, { al: 0, alN: 0, gov: 0, govN: 0, fid: 0, fidN: 0, pres: 0, presN: 0, temas: {}, ultimo: null, primeiro: null, partidoVoto: null, nome: null, uf: null }); return stats.get(id); };
for (const v of agro) {
  const g0 = govKey(v.orient); const og = g0 ? asNS(v.orient[g0]) : null;
  for (const x of v.lista) {
    const s = st(x.dep), c = asNS(x.c);
    s.nome = s.nome || x.nome; s.uf = s.uf || x.uf;
    if (!s.ultimo || v.data > s.ultimo) { s.ultimo = v.data; s.partidoVoto = x.partido; }
    if (!s.primeiro || v.data < s.primeiro) s.primeiro = v.data;
    if (!c) continue;
    if (v.pos) {
      const ok = c === v.pos ? 1 : 0;
      s.al += ok * v.peso; s.alN += v.peso;
      for (const t of v.temas) { const T = s.temas[t] || (s.temas[t] = [0, 0]); T[0] += ok; T[1] += 1; }
    }
    if (og) { s.govN++; if (c === og) s.gov++; }
    const op = asNS(oriPartido(v.orient, x.partido));
    if (op) { s.fidN++; if (c === op) s.fid++; }
  }
}
// governismo e fidelidade gerais: todas as votações nominais, não só as do agro
const geral = new Map();
for (const [id, lista] of votos) {
  const o = orient.get(id) || {}; const k = govKey(o); const og = k ? asNS(o[k]) : null;
  for (const x of lista) {
    const c = asNS(x.c); if (!c) continue;
    const G = geral.get(x.dep) || { gov: 0, govN: 0, fid: 0, fidN: 0 };
    if (og) { G.govN++; if (c === og) G.gov++; }
    const op = asNS(oriPartido(o, x.partido)); if (op) { G.fidN++; if (c === op) G.fid++; }
    geral.set(x.dep, G);
  }
}
// presença: votações do agro entre o primeiro e o último voto do deputado
const presentes = new Map(agro.map(v => [v.id, new Set(v.lista.map(x => x.dep))]));
for (const [id, s] of stats) for (const v of agro) if (v.data >= s.primeiro && v.data <= s.ultimo) { s.presN++; if (presentes.get(v.id).has(id)) s.pres++; }

const pct = (a, b) => (b ? Math.round(100 * a / b) : null);
const todosIds = new Set([...deputadosAtuais.keys(), ...stats.keys()]);
const deputados = [...todosIds].map(id => {
  const a = deputadosAtuais.get(id), s = stats.get(id) || st(id);
  return {
    id, nome: a?.nome || s.nome || String(id), partido: a?.partido || s.partidoVoto || null, uf: a?.uf || s.uf || null,
    foto: a?.foto || `https://www.camara.leg.br/internet/deputado/bandep/${id}.jpg`, exercicio: !!a,
    fpa: membrosFPA.has(id) ? membrosFPA.get(id) : null,
    n: Math.round(s.alN), alinh: pct(s.al, s.alN), govAgro: pct(s.gov, s.govN), fidAgro: pct(s.fid, s.fidN), pres: pct(s.pres, s.presN),
    gov: pct(geral.get(id)?.gov, geral.get(id)?.govN), fid: pct(geral.get(id)?.fid, geral.get(id)?.fidN),
    temas: Object.fromEntries(Object.entries(s.temas).map(([t, [ok, n]]) => [t, [ok, n]]))
  };
}).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));

// ---------- 7. índices por partido ----------
const partidos = new Map();
for (const d of deputados.filter(d => d.exercicio)) {
  const P = partidos.get(d.partido) || { sigla: d.partido, n: 0, fpa: 0, alSum: 0, alN: 0, govSum: 0, govN: 0, gaSum: 0, gaN: 0 };
  P.n++; if (d.fpa) P.fpa++;
  if (d.alinh != null) { P.alSum += d.alinh; P.alN++; }
  if (d.gov != null) { P.govSum += d.gov; P.govN++; }
  if (d.govAgro != null) { P.gaSum += d.govAgro; P.gaN++; }
  partidos.set(d.partido, P);
}
const rice = new Map(), contra = new Map();
for (const v of agro) {
  const porP = {};
  for (const x of v.lista) { const c = asNS(x.c); if (!c) continue; const o = porP[x.partido] || (porP[x.partido] = { S: 0, N: 0, deps: [] }); o[c]++; o.deps.push([x.dep, c]); }
  for (const [p, o] of Object.entries(porP)) {
    const t = o.S + o.N; if (t >= 5) { const r = rice.get(p) || [0, 0]; r[0] += Math.abs(o.S - o.N) / t; r[1]++; rice.set(p, r); }
    const op = asNS(oriPartido(v.orient, p));
    if (v.pos && op && op !== v.pos) for (const [dep, c] of o.deps) { const m = contra.get(dep) || [0, 0]; m[1]++; if (c === v.pos) m[0]++; contra.set(dep, m); }
  }
}
const negociaveis = new Set([...contra].filter(([, [ok, n]]) => n >= 3 && ok / n >= 0.5).map(([d]) => d));
const partidosOut = [...partidos.values()].map(P => ({
  sigla: P.sigla, n: P.n, fpa: P.fpa,
  alinh: P.alN ? Math.round(P.alSum / P.alN) : null, gov: P.govN ? Math.round(P.govSum / P.govN) : null, govAgro: P.gaN ? Math.round(P.gaSum / P.gaN) : null,
  coesao: rice.get(P.sigla) ? Math.round(100 * rice.get(P.sigla)[0] / rice.get(P.sigla)[1]) : null,
  negociaveis: deputados.filter(d => d.exercicio && d.partido === P.sigla && negociaveis.has(d.id)).length
})).sort((a, b) => b.n - a.n);
for (const d of deputados) d.negociavel = negociaveis.has(d.id);

// ---------- 8. comissões ----------
const hoje = new Date().toISOString().slice(0, 10);
const comissoes = (await pool(cfg.comissoes, 3, async sigla => {
  const o = (await getJson(`${API}/orgaos?sigla=${sigla}`, { optional: true }))?.dados?.[0];
  if (!o) return null;
  const membros = (await apiAll(`/orgaos/${o.id}/membros?itens=100`))
    .filter(m => !m.dataFim || String(m.dataFim).slice(0, 10) >= hoje)
    .map(m => ({ id: Number(m.id), cargo: m.titulo || 'Titular', codTitulo: m.codTitulo ?? null }));
  const vist = new Set();
  return { sigla, id: Number(o.id), nome: o.nome || o.apelido || sigla, membros: membros.filter(m => !vist.has(m.id) && vist.add(m.id)) };
})).filter(Boolean);

// ---------- 9. saída ----------
const depIndex = deputados.map(d => d.id);
const pos = new Map(depIndex.map((id, i) => [id, i]));
const votosOut = {};
for (const v of agro) {
  const arr = new Array(depIndex.length).fill('-');
  for (const x of v.lista) if (pos.has(x.dep)) arr[pos.get(x.dep)] = x.c;
  votosOut[v.id] = arr.join('');
}
const votacoesOut = agro.map(({ lista, ...v }) => {
  const c = { S: 0, N: 0, O: 0, A: 0, P: 0 }; for (const x of lista) c[x.c]++;
  const fpaVenceu = v.pos && v.aprovacao != null ? ((v.pos === 'S') === (Number(v.aprovacao) === 1)) : null;
  return { ...v, placar: c, fpaVenceu };
});

await fs.mkdir(OUT, { recursive: true });
const w = (f, d) => fs.writeFile(path.join(OUT, f), JSON.stringify(d));
await w('meta.json', {
  casa: 'camara',
  geradoEm: new Date().toISOString(), amostra: !!FIXTURES, legislatura, anos, fpa,
  totais: { votacoes: votacoes.size, nominais: votos.size, agro: agro.length, comPosicao: agro.filter(v => v.pos).length, deputados: deputadosAtuais.size },
  taxonomia: Object.keys(cfg.taxonomia), comissoes: cfg.comissoes
});
await w('deputados.json', deputados);
await w('partidos.json', partidosOut);
await w('votacoes.json', votacoesOut);
await w('votos.json', { deputados: depIndex, votos: votosOut });
await w('comissoes.json', comissoes);
log('pronto:', OUT);
