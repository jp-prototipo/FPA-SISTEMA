// Radar Legislativo FPA — pipeline de dados da Câmara dos Deputados.
// Baixa os arquivos anuais e a API de Dados Abertos, identifica as votações do agro,
// os membros da FPA e calcula os índices. Gera JSON estático em public/data/.
//
// Uso:  node scripts/build-data.mjs
//       node scripts/build-data.mjs --exemplo   (dados fictícios de scripts/fixtures, sem internet)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analisar, classificarTexto, redesDe, temasDasFalas, nomeBate } from './lib/analise.mjs';
import { situacao, novoAut, contar, addCargo, anoLegislatura, forcaDeVoto, votosEleicao, finalizar, TIPOS_AUTORIA } from './lib/autoridade.mjs';
import { seguidoresInstagram, usuarioInstagram } from './lib/instagram.mjs';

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
}
// cargos da diretoria definidos pela equipe (config.cargosFPA) têm prioridade
for (const [nome, cargo] of Object.entries(cfg.cargosFPA?.camara || {})) {
  const hit = [...deputadosAtuais.values()].find(d => nomeBate(nome, d.nome));
  if (hit) { membrosFPA.set(hit.id, cargo); log('FPA: cargo da equipe', nome, '→', cargo); } else log('FPA: cargo da equipe sem deputado correspondente:', nome);
}
if (fpa) {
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
// todas as comissões permanentes (para simular qualquer etapa do despacho); as do config são as "acompanhadas"
const permanentes = FIXTURES ? [] : (await apiAll('/orgaos?codTipoOrgao=2&itens=100')).filter(o => !o.dataFim || String(o.dataFim).slice(0, 10) >= hoje).map(o => String(o.sigla || '').toUpperCase()).filter(sg => /^C[A-Z]+$/.test(sg));
const siglasCom = [...new Set([...cfg.comissoes, ...permanentes])];
log('comissões permanentes:', siglasCom.length);
const comissoes = (await pool(siglasCom, 3, async sigla => {
  const o = (await getJson(`${API}/orgaos?sigla=${sigla}`, { optional: true }))?.dados?.[0];
  if (!o) return null;
  const membros = (await apiAll(`/orgaos/${o.id}/membros?itens=100`))
    .filter(m => !m.dataFim || String(m.dataFim).slice(0, 10) >= hoje)
    .map(m => ({ id: Number(m.id), cargo: m.titulo || 'Titular', codTitulo: m.codTitulo ?? null, titular: !/suplente/i.test(m.titulo || '') }));
  const vist = new Set();
  return { sigla, id: Number(o.id), nome: o.nome || o.apelido || sigla, acomp: cfg.comissoes.includes(sigla), membros: membros.filter(m => !vist.has(m.id) && vist.add(m.id)) };
})).filter(Boolean);

// ---------- 4a. pauta das próximas sessões (plenário e comissões acompanhadas) ----------
const fimPauta = new Date(Date.now() + 21 * 864e5).toISOString().slice(0, 10);
const orgaosPauta = [{ id: 180, sigla: 'PLEN' }, ...comissoes.filter(c => c.acomp).map(c => ({ id: c.id, sigla: c.sigla }))];
const eventos = (await pool(orgaosPauta, 3, async o => (await apiAll(`/eventos?idOrgao=${o.id}&dataInicio=${hoje}&dataFim=${fimPauta}&itens=100&ordem=ASC&ordenarPor=dataHoraInicio`)).map(e => ({ ...e, _sigla: o.sigla })))).flat();
const pauta = (await pool(eventos, 4, async e => {
  const itens = (await getJson(`${API}/eventos/${e.id}/pauta`, { optional: true }))?.dados || [];
  const out = await pool(itens, 3, async it => {
    // a pauta às vezes traz o parecer/requerimento (PAR, REQ...) como item e o projeto de verdade em proposicaoRelacionada_:
    // o projeto vira o destaque e o documento acessório aparece como detalhe
    const pi = it.proposicao_ || {}, pr = it.proposicaoRelacionada_ || {};
    const p = pr.id && pi.id !== pr.id ? pr : (pi.id ? pi : pr);
    if (!p.id) return null;
    const acessorio = p === pr && pi.id ? { rotulo: `${pi.siglaTipo} ${pi.numero}/${pi.ano}`, ementa: pi.ementa || '' } : null;
    const rel = (await getJson(`${API}/proposicoes/${p.id}/relacionadas`, { optional: true }))?.dados || [];
    return {
      chave: String(p.id), rotulo: `${p.siglaTipo} ${p.numero}/${p.ano}`, ementa: p.ementa || '', acessorio, regime: it.regime || null, topico: it.topico || null,
      relator: it.relator ? `${it.relator.nome} (${it.relator.siglaPartido}-${it.relator.siglaUf})` : null, situacao: it.situacaoItem || null,
      destaques: rel.filter(r => ['DTQ', 'EMP', 'EMA', 'SBE'].includes(r.siglaTipo)).map(r => ({ id: String(r.id), rotulo: `${r.siglaTipo} ${r.numero}/${r.ano}`, ementa: r.ementa || '' }))
    };
  });
  return { id: String(e.id), casa: 'camara', data: String(e.dataHoraInicio || '').slice(0, 10), hora: String(e.dataHoraInicio || '').slice(11, 16), orgao: e._sigla,
    titulo: e.descricaoTipo || e.descricao || 'Sessão', descricao: e.descricao || '', situacao: e.situacao || null, itens: out.filter(Boolean) };
})).filter(e => e.itens.length).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'pauta.json'), JSON.stringify(pauta));
log('pauta:', pauta.length, 'sessões/reuniões com itens');

// ---------- 4b. posições gravadas no painel do site (Netlify Blobs) ----------
async function posicoesDoSite(casa) {
  const base = process.env.URL; if (!base || FIXTURES) return null;
  try { const r = await fetch(`${base}/api/posicoes?casa=${casa}`); if (r.ok) return await r.json(); } catch {}
  return null;
}
const painel = await posicoesDoSite('camara');
const posDe = p => (p === 'favoravel' || p === 'S' ? 'S' : p === 'contraria' || p === 'N' ? 'N' : null);
if (painel) log('posições do painel:', Object.keys(painel.props || {}).length, 'proposições,', Object.keys(painel.votacoes || {}).length, 'votações');

// ---------- 4c. proposições do agro apresentadas desde o ano inicial ----------
const refTemas = await apiAll('/referencias/proposicoes/codTema');
const codsAgro = refTemas.filter(t => cfg.temasCamaraAgro.some(a => norm(t.nome).includes(norm(a)))).map(t => t.cod);
const propsExtras = [];
for (const cod of codsAgro) {
  const lst = await apiAll(`/proposicoes?codTema=${cod}&dataApresentacaoInicio=${cfg.anoInicial}-01-01&siglaTipo=PL,PLP,PEC,MPV,PDL&itens=100&ordem=DESC&ordenarPor=id`);
  for (const x of lst) propsExtras.push({ id: x.id, rotulo: `${x.siglaTipo} ${x.numero}/${x.ano}`, ementa: x.ementa, ano: x.ano });
}
log('proposições do agro desde', cfg.anoInicial + ':', propsExtras.length);

// ---------- 4d. autoria de proposições (para a indicação de relatores) ----------
const ementaAgro = new Map(propsExtras.map(x => [String(x.id), x.ementa]));
const autorias = new Map();
for (const ano of anos) {
  const [au, te] = await Promise.all(['proposicoesAutores', 'proposicoesTemas'].map(n => getJson(`${ARQ}/${n}/json/${n}-${ano}.json`, { optional: true })));
  const temasDe = new Map();
  for (const x of te?.dados || []) {
    if (!['PL', 'PLP', 'PEC', 'PDL', 'MPV', 'PLV'].includes(x.siglaTipo)) continue;
    const id = String(g(x, 'uriProposicao') || '').split('/').pop(); if (!id) continue;
    (temasDe.get(id) || temasDe.set(id, []).get(id)).push(x.tema);
  }
  for (const x of au?.dados || []) {
    const id = String(g(x, 'idProposicao') || String(g(x, 'uriProposicao') || '').split('/').pop());
    const dep = Number(g(x, 'idDeputadoAutor') || String(g(x, 'uriAutor') || '').split('/').pop());
    if (!dep || !temasDe.has(id)) continue;
    const { cats, agro } = classificarTexto(cfg, ementaAgro.get(id) || '', temasDe.get(id));
    const A = autorias.get(dep) || { n: 0, cats: {}, agro: {} };
    A.n++; for (const c of cats) A.cats[c] = (A.cats[c] || 0) + 1; for (const t of agro) A.agro[t] = (A.agro[t] || 0) + 1;
    autorias.set(dep, A);
  }
}
log('autorias:', autorias.size, 'deputados com proposições');

// ---------- 4e. redes sociais e temas das falas dos últimos 12 meses ----------
const desdeFalas = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
const extrasDep = new Map();
await pool([...deputadosAtuais.keys()], 8, async id => {
  const det = (await getJson(`${API}/deputados/${id}`, { optional: true }))?.dados || {};
  const urls = [...(det.redeSocial || []), det.ultimoStatus?.urlWebsite].filter(Boolean);
  let textos = [];
  for (let pag = 1; pag <= 2; pag++) {
    const j = await getJson(`${API}/deputados/${id}/discursos?dataInicio=${desdeFalas}&ordenarPor=dataHoraInicio&ordem=DESC&itens=100&pagina=${pag}`, { optional: true });
    textos = textos.concat((j?.dados || []).map(x => x.transcricao || x.sumario || '').filter(Boolean));
    if (!(j?.links || []).some(l => l.rel === 'next')) break;
  }
  extrasDep.set(id, { redes: redesDe(urls), falas: temasDasFalas(cfg, textos) });
});
log('redes e falas:', [...extrasDep.values()].filter(x => x.redes).length, 'com redes,', [...extrasDep.values()].filter(x => x.falas.n).length, 'com falas');

// ---------- 4f. índice de autoridade: autoria, relatoria, tempo de casa, cargos, votos ----------
const CA = cfg.autoridade || {};
let eleicaoStatus = null;
const AUT = new Map([...deputadosAtuais.keys()].map(id => [id, novoAut()]));
const relatores = new Map(); // proposição → relator mais recente (do arquivo anual de proposições)
if (!FIXTURES) {
  const dias = CA.diasParada || 180;
  for (let ano = CA.anoInicial || 2019; ano <= anoAtual; ano++) {
    const [pr, au] = await Promise.all([getJson(`${ARQ}/proposicoes/json/proposicoes-${ano}.json`, { optional: true, timeout: 400000 }), getJson(`${ARQ}/proposicoesAutores/json/proposicoesAutores-${ano}.json`, { optional: true })]);
    const st = new Map();
    for (const x of pr?.dados || []) {
      if (!TIPOS_AUTORIA.includes(g(x, 'siglaTipo'))) continue;
      const id = String(g(x, 'id') || String(g(x, 'uri') || '').split('/').pop());
      const txt = [g(x, 'ultimoStatus.descricaoSituacao', 'ultimoStatus_descricaoSituacao'), g(x, 'ultimoStatus.descricaoTramitacao', 'ultimoStatus_descricaoTramitacao'), g(x, 'ultimoStatus.despacho', 'ultimoStatus_despacho')].filter(Boolean).join(' ');
      const sit = situacao(txt, g(x, 'ultimoStatus.dataHora', 'ultimoStatus_dataHora'), dias);
      st.set(id, sit);
      const rel = Number(String(g(x, 'ultimoStatus.uriRelator', 'ultimoStatus_uriRelator') || '').split('/').pop());
      if (rel && AUT.has(rel)) contar(AUT.get(rel), 'rel', sit);
      if (rel && sit !== 'arquivada' && sit !== 'aprovada') relatores.set(id, { id: rel, orgao: g(x, 'ultimoStatus.siglaOrgao', 'ultimoStatus_siglaOrgao') || null });
    }
    for (const x of au?.dados || []) {
      const id = String(g(x, 'idProposicao') || String(g(x, 'uriProposicao') || '').split('/').pop());
      const dep = Number(g(x, 'idDeputadoAutor') || String(g(x, 'uriAutor') || '').split('/').pop());
      if (!st.has(id) || !AUT.has(dep) || Number(g(x, 'ordemAssinatura') ?? 1) !== 1) continue; // só o autor principal
      contar(AUT.get(dep), 'prop', st.get(id));
    }
    log('autoridade: proposições de', ano, st.size);
  }
  const bulk = await getJson(`${ARQ}/deputados/json/deputados.json`, { optional: true });
  for (const x of bulk?.dados || []) {
    const id = Number(String(g(x, 'uri') || '').split('/').pop()), A = AUT.get(id); if (!A) continue;
    const ini = Number(g(x, 'idLegislaturaInicial')); if (ini) { A.legislaturaInicial = ini; A.anosCasa = Math.max(0, anoAtual - anoLegislatura(ini)); }
  }
  for (let leg = legislatura - 2; leg <= legislatura; leg++) {
    const j = await getJson(`${ARQ}/orgaosDeputados/json/orgaosDeputados-L${leg}.json`, { optional: true, timeout: 300000 });
    for (const x of j?.dados || []) {
      const id = Number(g(x, 'idDeputado') || String(g(x, 'uriDeputado', 'deputado_.uri') || '').split('/').pop()), A = AUT.get(id); if (!A) continue;
      addCargo(A, { titulo: g(x, 'titulo', 'cargo', 'nomeCargo') || '', orgao: g(x, 'nomeOrgao', 'nomePublicacaoOrgao') || '', sigla: g(x, 'siglaOrgao'), inicio: g(x, 'dataInicio'), fim: g(x, 'dataFim') });
    }
  }
  const lid = await apiAll(`/legislaturas/${legislatura}/lideres?itens=100`);
  for (const x of lid) {
    const id = Number(g(x, 'parlamentar.id') || String(g(x, 'parlamentar.uri') || '').split('/').pop()), A = AUT.get(id); if (!A) continue;
    addCargo(A, { titulo: g(x, 'titulo') || 'Líder', orgao: g(x, 'bancada.nome') || 'Liderança', sigla: g(x, 'bancada.nome'), inicio: g(x, 'dataInicio'), fim: g(x, 'dataFim') });
  }
  eleicaoStatus = null; const eleicao = await votosEleicao({ eleicoes: CA.eleicoes, cargo: 'cargoCamara', atuais: deputadosAtuais, OUT, log });
  for (const [id, e] of eleicao) AUT.get(id).eleicao = e;
  eleicaoStatus = eleicao.status;
} else {
  // dados de exemplo: números fictícios só para mostrar a tela
  let sd = 7; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const idsDep = [...deputadosAtuais.keys()];
  for (const x of propsExtras) if (r() < 0.6) relatores.set(String(x.id), { id: idsDep[Math.floor(r() * idsDep.length)], orgao: ['CAPADR', 'CMADS', 'CCJC', 'CFT'][Math.floor(r() * 4)] });
  for (const [id, A] of AUT) {
    A.propTotal = Math.floor(r() * 40); A.propAprov = Math.floor(A.propTotal * r() * 0.3); A.propParadas = Math.floor((A.propTotal - A.propAprov) * r()); A.propTramitando = A.propTotal - A.propAprov - A.propParadas;
    A.relTotal = Math.floor(r() * 25); A.relAprov = Math.floor(A.relTotal * r() * 0.6); A.relParadas = Math.floor((A.relTotal - A.relAprov) * r() * 0.7); A.relTramitando = A.relTotal - A.relAprov - A.relParadas;
    const ini = 57 - Math.floor(r() * r() * 7); A.legislaturaInicial = ini; A.anosCasa = anoAtual - anoLegislatura(ini);
    A.eleicao = { votos: Math.round(40000 + r() * r() * 500000), pct: Math.round((0.5 + r() * 6) * 100) / 100, eleito: true, ano: 2022 };
    if (r() < 0.12) addCargo(A, { titulo: 'Presidente', orgao: 'Comissão de Agricultura', sigla: 'CAPADR', inicio: '2025-03-01' });
    if (r() < 0.10) addCargo(A, { titulo: 'Líder', orgao: 'Liderança do partido', sigla: 'LID' });
    if (r() < 0.2) addCargo(A, { titulo: 'Vice-Presidente', orgao: 'Comissão de Meio Ambiente', sigla: 'CMADS', inicio: '2024-03-01', fim: '2025-02-01' });
  }
}
for (const [id, cargo] of membrosFPA) if (AUT.has(id) && cargo && !/^membro$/i.test(cargo)) addCargo(AUT.get(id), { titulo: cargo, orgao: 'Frente Parlamentar da Agropecuária', sigla: 'FPA' });

// ---------- 4g. blocos parlamentares (partido → bloco) ----------
const blocos = {};
if (!FIXTURES) {
  for (const b of await apiAll(`/blocos?idLegislatura=${legislatura}&itens=100`)) {
    const ps = await apiAll(`/blocos/${b.id}/partidos?itens=100`);
    for (const x of ps) if (x.sigla) blocos[x.sigla] = b.nome;
  }
  log('blocos:', new Set(Object.values(blocos)).size, 'blocos,', Object.keys(blocos).length, 'partidos');
}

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
  if (painel?.votacoes?.[id]) { item.posManual = posDe(painel.votacoes[id].pos); item.posManualFonte = 'painel FPA'; }
  if (propId && painel?.props?.[propId]) item.posProp = posDe(painel.props[propId].pos);
  V.push(item);
}

// força no plenário (vitórias e colegas que votam junto)
for (const [id, f] of forcaDeVoto(V, deputadosAtuais.keys())) Object.assign(AUT.get(id), f);
// seguidores no Instagram (API oficial da Meta, se configurada)
const perfisIG = new Map();
for (const id of deputadosAtuais.keys()) { const u = usuarioInstagram(painel?.redes?.[id]?.instagram || extrasDep.get(id)?.redes?.instagram); if (u) perfisIG.set(id, u); }
const IG = FIXTURES ? new Map() : await seguidoresInstagram({ prefixo: '', perfis: perfisIG, OUT, cfg: CA.instagram, log });
for (const [id, x] of IG) if (AUT.has(id)) {
  const pr = x.recentes || [], dias = pr.length > 1 ? Math.max(1, (Date.parse(pr[0].d) - Date.parse(pr[pr.length - 1].d)) / 864e5) : null;
  const media = k => { const v = pr.map(p => p[k]).filter(n => typeof n === 'number' && n >= 0); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  AUT.get(id).instagram = { u: x.u, n: x.n, em: x.em.slice(0, 10), fonte: x.fonte || 'meta', posts: pr.length || null, porSemana: dias ? Math.round(10 * 7 * (pr.length - 1) / dias) / 10 : null, curtidas: media('l'), comentarios: media('c'), temas: pr.length ? temasDasFalas(cfg, pr.map(p => p.t)).temas : null };
}
for (const [id, A] of AUT) { const e = extrasDep.get(id) || {}; e.aut = finalizar(A); extrasDep.set(id, e); }
log('autoridade calculada para', AUT.size, 'deputados');

await analisar({
  casa: 'camara', prefixo: '', V, atuais: deputadosAtuais, fpa: membrosFPA, comissoes, cfg, OUT,
  metaExtra: { amostra: !!FIXTURES, legislatura, anos, fpa, blocos, instagram: IG.status || null, tse: eleicaoStatus },
  fotoPadrao: id => `https://www.camara.leg.br/internet/deputado/bandep/${id}.jpg`, propsExtras, autorias, extrasDep, relatores
});
