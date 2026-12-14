// Radar Legislativo FPA — pipeline de dados da Câmara dos Deputados.
// Baixa os arquivos anuais e a API de Dados Abertos, identifica as votações do agro,
// os membros da FPA e calcula os índices. Gera JSON estático em public/data/.
//
// Uso:  node scripts/build-data.mjs
//       node scripts/build-data.mjs --exemplo   (dados fictícios de scripts/fixtures, sem internet)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analisar } from './lib/analise.mjs';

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

// ---------- 4. comissões ----------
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

// ---------- 5. normalização de todas as votações nominais ----------
const V = [];
for (const [id, lista] of votos) {
  const v = votacoes.get(id) || {}, p = props.get(id) || {};
  const propId = String(g(p, 'proposicao_id', 'proposicao_.id') || g(v, 'ultimaApresentacaoProposicao_idProposicao') || '');
  const desc = g(v, 'descricao') || g(p, 'descricao') || '';
  const ementa = g(p, 'proposicao_ementa', 'proposicao_.ementa') || g(v, 'ultimaApresentacaoProposicao_descricao') || '';
  const sigla = g(p, 'proposicao_siglaTipo', 'proposicao_.siglaTipo'), num = g(p, 'proposicao_numero', 'proposicao_.numero'), ano = g(p, 'proposicao_ano', 'proposicao_.ano');
  const item = {
    id, data: String(g(v, 'data', 'dataHoraRegistro') || g(p, 'data') || '').slice(0, 10), orgao: g(v, 'siglaOrgao') || 'PLEN', descricao: desc,
    aprovacao: g(v, 'aprovacao') ?? null, prop: propId ? { id: propId, rotulo: sigla ? `${sigla} ${num}/${ano}` : null, ementa } : null,
    temasOficiais: cacheTemas[propId] || [], texto: norm(desc + ' ' + ementa + ' ' + (g(p, 'proposicao_titulo') || '')),
    orient: orient.get(id) || {}, lista
  };
  if (id in manual) item.posManual = manual[id] ? (norm(manual[id]).startsWith('s') ? 'S' : 'N') : null;
  V.push(item);
}

await analisar({
  casa: 'camara', prefixo: '', V, atuais: deputadosAtuais, fpa: membrosFPA, comissoes, cfg, OUT,
  metaExtra: { amostra: !!FIXTURES, legislatura, anos, fpa },
  fotoPadrao: id => `https://www.camara.leg.br/internet/deputado/bandep/${id}.jpg`
});
