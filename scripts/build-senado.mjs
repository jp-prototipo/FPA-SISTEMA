// Radar Legislativo FPA — pipeline de dados do Senado Federal.
// Gera public/data/senado-*.json no mesmo formato da Câmara.
// Uso: node scripts/build-senado.mjs            (dados reais)
//      node scripts/build-senado.mjs --exemplo  (dados fictícios de scripts/fixtures)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analisar, classificarTexto, redesDe, temasDasFalas, nomeBate } from './lib/analise.mjs';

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
  if (id) atuais.set(id, { id, nome: i.NomeParlamentar, nomeCompleto: i.NomeCompletoParlamentar || null, partido: i.SiglaPartidoParlamentar, uf: i.UfParlamentar, foto: i.UrlFotoParlamentar ? String(i.UrlFotoParlamentar).replace(/^http:/, 'https:') : null, bloco: i.Bloco?.NomeApelido || null });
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
const naoAchados = [];
for (const procurado of listaFPA.nomes || []) {
  const achados = [...atuais.values()].filter(s => norm(s.nome) === norm(procurado) || nomeBate(procurado, s.nome) || (s.nomeCompleto && nomeBate(procurado, s.nomeCompleto)));
  const alvo = achados.length === 1 ? achados : achados.filter(s => norm(s.nome) === norm(procurado));
  if (alvo.length) for (const s of alvo) fpa.set(s.id, 'Membro'); else naoAchados.push(procurado);
}
if (naoAchados.length) log('FPA no Senado: nomes da lista sem senador em exercício correspondente:', naoAchados.join(', '));
let fonteFPA = fpa.size ? 'config/fpa-senadores.json' : null;
if (!fpa.size) {
  const f = colegiados.find(x => /frente/.test(norm(x.Nome)) && /agropecu/.test(norm(x.Nome)));
  if (f) { for (const m of await membrosDe(f.Codigo)) if (atuais.has(m.id)) fpa.set(m.id, m.cargo || 'Membro'); if (fpa.size) fonteFPA = `colegiado ${f.Sigla} do Senado`; }
}
log('FPA no Senado:', fpa.size, 'senadores', fonteFPA ? `(${fonteFPA})` : '(sem lista: cadastre em config/fpa-senadores.json)');

// ---------- 2b. pauta do plenário (mês atual e próximo) ----------
{
  const hoje = new Date(), meses = [0, 1].map(k => { const d = new Date(hoje.getFullYear(), hoje.getMonth() + k, 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const hojeIso = hoje.toISOString().slice(0, 10), sessoes = [];
  for (const m of meses) {
    const j = await get(`/plenario/agenda/mes/${m}.json`);
    for (const ss of achar(j, o => o.DataSessao && (o.CodigoSessao || o.Materias || o.Itens))) {
      const data = String(ss.DataSessao).slice(0, 10).split('/').reverse().join('-').replace(/^(\d{2})-(\d{2})-(\d{4})$/, '$3-$2-$1');
      if (data < hojeIso) continue;
      const itens = achar(ss, o => o.CodigoMateria || o.IdentificacaoMateria?.CodigoMateria).map(o => {
        const i = o.IdentificacaoMateria || o;
        const sig = i.SiglaSubtipoMateria || i.SiglaMateria || i.Sigla, n = i.NumeroMateria || i.Numero, a = i.AnoMateria || i.Ano;
        return { chave: String(i.CodigoMateria), rotulo: sig ? `${sig} ${Number(n) || n}/${a}` : `Matéria ${i.CodigoMateria}`, ementa: o.EmentaMateria || i.EmentaMateria || o.Ementa || '', relator: o.NomeRelator || null, destaques: [] };
      });
      const vist = new Set();
      sessoes.push({ id: String(ss.CodigoSessao || data), casa: 'senado', data, hora: String(ss.HoraInicioSessao || ss.Hora || '').slice(0, 5), orgao: 'PLEN', titulo: ss.DescricaoTipoSessao || ss.TipoSessao || 'Sessão do Senado', itens: itens.filter(x => !vist.has(x.chave) && vist.add(x.chave)) });
    }
  }
  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, 'senado-pauta.json'), JSON.stringify(sessoes.filter(x => x.itens.length).sort((a, b) => a.data.localeCompare(b.data))));
  log('pauta:', sessoes.length, 'sessões');
}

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

// ---------- 5. normalização e análise ----------
let painel = null;
if (process.env.URL && !FIXTURES) { try { const r = await fetch(`${process.env.URL}/api/posicoes?casa=senado`); if (r.ok) painel = await r.json(); } catch {} }
const posDe = p => (p === 'favoravel' || p === 'S' ? 'S' : p === 'contraria' || p === 'N' ? 'N' : null);
let camara = []; try { camara = JSON.parse(await fs.readFile(path.join(OUT, 'votacoes.json'), 'utf8')); } catch {}
const posCamara = new Map(), agroCamara = new Set();
for (const v of camara) if (v.prop?.rotulo) { const k = norm(v.prop.rotulo).replace(/\s+/g, ' '); agroCamara.add(k); if (v.pos && v.tipo === 'merito') posCamara.set(k, v.pos); }
const V = votacoes.map(x => {
  const v = x.v, rotulo = v.identificacao || (v.sigla ? `${v.sigla} ${v.numero}/${v.ano}` : null), chave = norm(rotulo).replace(/\s+/g, ' ');
  const item = {
    id: x.id, data: x.data, orgao: v.informeLegislativo?.siglaColegiado || 'PLEN', descricao: v.descricaoVotacao || '',
    aprovacao: v.resultadoVotacao === 'A' ? 1 : v.resultadoVotacao === 'R' ? 0 : null,
    prop: rotulo ? { id: v.codigoMateria ? String(v.codigoMateria) : null, rotulo, ementa: v.ementa || '' } : null,
    temasOficiais: [], texto: norm(`${v.ementa || ''} ${v.descricaoVotacao || ''}`), orient: x.orient, lista: x.lista.filter(y => y.c),
    agroExtra: agroCamara.has(chave), posExterna: posCamara.get(chave)
  };
  if (x.id in manual) item.posManual = manual[x.id] ? (norm(manual[x.id]).startsWith('s') ? 'S' : 'N') : null;
  if (painel?.votacoes?.[x.id]) { item.posManual = posDe(painel.votacoes[x.id].pos); item.posManualFonte = 'painel FPA'; }
  const pk = item.prop?.id; if (pk && painel?.props?.[pk]) item.posProp = posDe(painel.props[pk].pos);
  return item;
});
// autoria de matérias por senador (para a indicação de relatores)
const autorias = new Map();
await pool([...atuais.keys()], 4, async id => {
  const j = await get(`/senador/${id}/autorias.json`);
  const A = { n: 0, cats: {}, agro: {} };
  for (const m of achar(j, o => o.EmentaMateria || o.Ementa || o.IdentificacaoMateria?.EmentaMateria)) {
    const ano = Number(m.AnoMateria || m.IdentificacaoMateria?.AnoMateria || m.Ano || 0);
    if (ano && ano < cfg.anoInicial) continue;
    const { cats, agro } = classificarTexto(cfg, m.EmentaMateria || m.Ementa || m.IdentificacaoMateria?.EmentaMateria || '');
    A.n++; for (const c of cats) A.cats[c] = (A.cats[c] || 0) + 1; for (const t of agro) A.agro[t] = (A.agro[t] || 0) + 1;
  }
  if (A.n) autorias.set(id, A);
});
log('autorias:', autorias.size, 'senadores com matérias');
// redes sociais e temas dos pronunciamentos dos últimos 12 meses
const extrasDep = new Map(), desde = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10).replace(/-/g, ''), ateHoje = new Date().toISOString().slice(0, 10).replace(/-/g, '');
await pool([...atuais.keys()], 4, async id => {
  const det = await get(`/senador/${id}.json`);
  const urls = (JSON.stringify(det || {}).match(/https?:\/\/[^"\s]+|(?:www\.)?(?:instagram|twitter|x|facebook|youtube|tiktok)\.com\/[^"\s]+/gi) || []).filter(u => /instagram|twitter|x\.com|facebook|youtube|tiktok/i.test(u));
  const d = await get(`/senador/${id}/discursos.json?dataInicio=${desde}&dataFim=${ateHoje}`);
  const textos = achar(d, o => o.TextoResumo || o.Indexacao).map(o => `${o.TextoResumo || ''} ${o.Indexacao || ''}`);
  extrasDep.set(id, { redes: redesDe(urls), falas: temasDasFalas(cfg, textos) });
});
await analisar({
  casa: 'senado', prefixo: 'senado-', V, atuais, fpa, comissoes, cfg, OUT,
  metaExtra: { amostra: !!FIXTURES, legislatura: null, anos, fpa: fpa.size ? { titulo: 'Frente Parlamentar da Agropecuária (senadores)', fonte: fonteFPA, membros: fpa.size } : null },
  fotoPadrao: id => `https://www.senado.leg.br/senadores/img/fotos-oficiais/senador${id}.jpg`, autorias, extrasDep
});
