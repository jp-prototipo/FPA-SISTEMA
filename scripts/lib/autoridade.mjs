// Índice de autoridade: métricas brutas de poder político de cada parlamentar.
// O build junta aqui o que vem das fontes oficiais; a nota final (0 a 100) é calculada no navegador,
// para que seguidores e votos informados pela equipe entrem na hora.
import { nomeBate } from './analise.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Unzip, UnzipInflate } from 'fflate';


export const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const RX_APROV = /norma juridica|transformad[ao] em (lei|norma)|aguardando sancao|sancionad|promulgad|remetid[ao] (ao|a) (senado|camara|sancao)|enviad[ao] (ao|a) (senado|camara|sancao)|aprovad/;
const RX_ARQ = /arquivad|retirad|prejudicad|devolvid|rejeitad|vetad|declarad[ao] (prejudicad|inconstitucional)/;
export const TIPOS_AUTORIA = ['PL', 'PLP', 'PEC', 'PDL'];

// classifica a situação de uma matéria: aprovada, arquivada, parada (sem andamento há mais de N dias) ou tramitando
export function situacao(texto, data, diasParada = 180, hoje = Date.now()) {
  const t = norm(texto);
  if (RX_ARQ.test(t)) return 'arquivada';
  if (RX_APROV.test(t)) return 'aprovada';
  const d = Date.parse(String(data || '').slice(0, 10));
  if (d && (hoje - d) / 864e5 > diasParada) return 'parada';
  return 'tramitando';
}
export const novoAut = () => ({ propAprov: 0, propParadas: 0, propTramitando: 0, propTotal: 0, relAprov: 0, relParadas: 0, relTramitando: 0, relTotal: 0, cargos: [] });
export function contar(aut, tipo, sit) { // tipo: 'prop' | 'rel'
  aut[tipo + 'Total']++;
  if (sit === 'aprovada') aut[tipo + 'Aprov']++; else if (sit === 'parada') aut[tipo + 'Paradas']++; else if (sit === 'tramitando') aut[tipo + 'Tramitando']++;
}
// ano de início de uma legislatura (a 48ª começou em 1987)
export const anoLegislatura = L => 1987 + 4 * (Number(L) - 48);

// cargos que dão poder de decisão: devolve o peso de cada um (0 a 100) e se ainda está vigente
export function pesoCargo(titulo, orgao = '') {
  const t = norm(titulo), o = norm(orgao);
  const mesa = /mesa|mesa diretora/.test(o);
  if (/^presidente/.test(t) && mesa) return 100;
  if (mesa && /vice|secretari/.test(t)) return 55;
  if (/lider do governo|lider da oposicao|lider da maioria|lider da minoria/.test(t + ' ' + o)) return 60;
  if (/^lider/.test(t) && /governo|oposicao|maioria|minoria/.test(o)) return 60;
  if (/^lider/.test(t)) return 45;
  if (/^vice-?lider/.test(t)) return 12;
  if (/relator(-| )geral/.test(t)) return 35;
  if (/^presidente/.test(t) && /frente/.test(o)) return 30;
  if (/^presidente/.test(t)) return 40;
  if (/^(1|primeir)[oº°]? ?vice|^vice-?presidente/.test(t)) return /frente/.test(o) ? 15 : 18;
  if (/vice/.test(t) && /frente/.test(o)) return 12;
  if (/coordenador/.test(t)) return 15;
  return 0;
}
// guarda só cargos de direção; a pontuação é feita no navegador com as regras de config.autoridade.cargos
const RX_CARGO = /presid|vice|lider|secretari|relator.?geral|coordenador|suplente|diretor/;
export function addCargo(aut, { titulo, orgao, sigla, inicio, fim }) {
  const t = norm(titulo); if (!RX_CARGO.test(t) || /^(titular|membro)$/.test(t)) return;
  if (/suplente/.test(t) && !/mesa/.test(norm(orgao + ' ' + sigla))) return;
  const peso = pesoCargo(titulo, orgao || sigla);
  const atual = !fim || Date.parse(String(fim).slice(0, 10)) > Date.now();
  const k = norm(titulo) + '|' + norm(sigla || orgao);
  const ja = aut.cargos.find(c => c.k === k);
  if (ja) { ja.atual = ja.atual || atual; if (inicio && (!ja.inicio || inicio < ja.inicio)) ja.inicio = String(inicio).slice(0, 10); return; }
  aut.cargos.push({ k, titulo: String(titulo).trim(), orgao: String(orgao || sigla || '').trim(), sigla: sigla || null, inicio: inicio ? String(inicio).slice(0, 10) : null, atual, peso });
}

// força no plenário: % de votos no lado vencedor e quantos colegas votam quase sempre igual (≥90% em ≥30 votações em comum)
export function forcaDeVoto(V, ids) {
  const idx = new Map([...ids].map((id, i) => [id, i])), n = idx.size;
  const vs = V.filter(v => v.lista.length >= 20);
  const M = Array.from({ length: n }, () => new Int8Array(vs.length));
  const vit = new Array(n).fill(0), tot = new Array(n).fill(0);
  vs.forEach((v, j) => {
    let s = 0, no = 0; for (const x of v.lista) { if (x.c === 'S') s++; else if (x.c === 'N' || x.c === 'O') no++; }
    const venc = v.aprovacao != null ? (Number(v.aprovacao) ? 1 : -1) : (s >= no ? 1 : -1);
    for (const x of v.lista) {
      const i = idx.get(x.dep); if (i === undefined) continue;
      const c = x.c === 'S' ? 1 : (x.c === 'N' || x.c === 'O') ? -1 : 0; if (!c) continue;
      M[i][j] = c; tot[i]++; if (c === venc) vit[i]++;
    }
  });
  const puxa = new Array(n).fill(0);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const A = M[a], B = M[b]; let com = 0, ig = 0;
    for (let j = 0; j < A.length; j++) { const x = A[j], y = B[j]; if (x && y) { com++; if (x === y) ig++; } }
    if (com >= 30 && ig / com >= 0.9) { puxa[a]++; puxa[b]++; }
  }
  const out = new Map();
  for (const [id, i] of idx) out.set(id, { vitoria: tot[i] >= 20 ? Math.round(100 * vit[i] / tot[i]) : null, votosPlenario: tot[i], puxa: puxa[i] });
  return out;
}

// votos na eleição: arquivo de dados abertos do TSE com a votação de cada candidato por município e zona
// (cdn.tse.jus.br). É grande, então é lido em fluxo, enquanto baixa, e só os totais por candidato são guardados
// em public/data/tse-<ano>.json; as atualizações seguintes reaproveitam esse resumo do site publicado.

const UFS_VALIDAS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
async function baseTSE({ ano, url, cargos = [5, 6], OUT, log }) {
  const arq = path.join(OUT, `tse-${ano}.json`);
  try { const j = JSON.parse(await fs.readFile(arq, 'utf8')); if (j?.ufs) return j; } catch {}
  if (process.env.URL) {
    try { const r = await fetch(`${process.env.URL}/data/tse-${ano}.json`); if (r.ok) { const j = await r.json(); if (j?.ufs && Object.keys(j.ufs).length) { await fs.mkdir(OUT, { recursive: true }); await fs.writeFile(arq, JSON.stringify(j)); log(`TSE ${ano}: resumo reaproveitado do site publicado`); return j; } } } catch {}
  }
  if (!url) return null;
  if (baseTSE.baixou) { log(`TSE ${ano}: fica para a próxima atualização (um download por vez)`); return null; }
  baseTSE.baixou = true;
  log(`TSE ${ano}: baixando ${url}`);
  const ctrl = new AbortController(), limite = setTimeout(() => ctrl.abort(), 8 * 60e3); // não estoura o tempo do build
  const r = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (RadarFPA; dados abertos)' } });
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
  const soma = new Map(), total = new Map();
  let arquivos = 0;
  await new Promise((resolve, reject) => {
    const uz = new Unzip(f => {
      const m = f.name.match(/_([A-Z]{2})\.csv$/i);
      if (!m || !UFS_VALIDAS.has(m[1].toUpperCase())) return;
      arquivos++;
      const dec = new TextDecoder('latin1'); let resto = '', col = null;
      const linha = l => {
        if (!l) return;
        const c = l.split(';').map(x => x.replace(/^"|"$/g, ''));
        if (!col) { col = Object.fromEntries(c.map((n, i) => [n.trim(), i])); return; }
        if (c[col.NR_TURNO] !== '1') return;
        const cargo = Number(c[col.CD_CARGO]); if (!cargos.includes(cargo)) return;
        const uf = c[col.SG_UF], nr = c[col.NR_CANDIDATO];
        const v = Number(c[col.QT_VOTOS_NOMINAIS_VALIDOS ?? col.QT_VOTOS_NOMINAIS]) || 0;
        const k = `${uf}|${cargo}|${nr}`;
        const o = soma.get(k) || { nm: c[col.NM_URNA_CANDIDATO], nc: c[col.NM_CANDIDATO], cargo, votos: 0, sit: c[col.DS_SIT_TOT_TURNO] || '' };
        o.votos += v; soma.set(k, o);
        total.set(`${uf}|${cargo}`, (total.get(`${uf}|${cargo}`) || 0) + v);
      };
      f.ondata = (err, dado, fim) => {
        if (err) return reject(err);
        const t = resto + dec.decode(dado, { stream: !fim }); const ls = t.split(/\r?\n/); resto = fim ? '' : ls.pop();
        for (const l of ls) linha(l);
      };
      f.start();
    });
    uz.register(UnzipInflate);
    (async () => { for await (const ch of r.body) uz.push(ch); uz.push(new Uint8Array(0), true); resolve(); })().catch(reject);
  });
  clearTimeout(limite);
  const ufs = {};
  for (const [k, o] of soma) { const [uf, cargo] = k.split('|'); (ufs[uf] ||= []).push({ ...o, pct: Math.round(10000 * o.votos / (total.get(`${uf}|${cargo}`) || 1)) / 100 }); }
  const j = { ano, ufs, em: new Date().toISOString() };
  await fs.mkdir(OUT, { recursive: true }); await fs.writeFile(arq, JSON.stringify(j));
  log(`TSE ${ano}: ${arquivos} arquivos lidos, ${soma.size} candidatos`);
  return j;
}

export async function votosEleicao({ eleicoes = [], cargo, atuais, OUT = 'public/data', log = () => {} }) {
  const out = new Map(); out.status = { ufs: 0, falhas: [], encontrados: 0, porAno: {}, pendentes: [], em: new Date().toISOString() };
  const primeiro = eleicoes[0]?.ano;
  for (const el of eleicoes) {
    const cod = Number(el[cargo]); if (!cod) continue;
    let base = null;
    try { base = await baseTSE({ ano: el.ano, url: el.zip, OUT, log }); } catch (e) { out.status.falhas.push(`${el.ano}: ${e.message}`); }
    if (!base) { out.status.pendentes.push(el.ano); continue; }
    out.status.ufs = Math.max(out.status.ufs, Object.keys(base.ufs).length);
    for (const a of atuais.values()) {
      if (out.has(a.id)) continue;
      const cands = (base.ufs[a.uf] || []).filter(x => x.cargo === cod);
      const hits = cands.filter(x => (x.nm && (nomeBate(a.nome, x.nm) || nomeBate(x.nm, a.nome) || norm(x.nm) === norm(a.nome))) || (x.nc && nomeBate(a.nome, x.nc))).sort((p, q) => q.votos - p.votos);
      if (hits[0]) {
        const sit = norm(hits[0].sit);
        out.set(a.id, { votos: hits[0].votos, pct: hits[0].pct, eleito: /eleit/.test(sit) && !/nao eleit/.test(sit), situacao: /nao eleit/.test(sit) ? 'não eleito' : /suplente/.test(sit) ? 'suplente' : /eleit/.test(sit) ? 'eleito' : hits[0].sit.toLowerCase(), ano: el.ano, semCandidatura: el.ano !== primeiro && !!out.status.porAno[primeiro] });
        out.status.porAno[el.ano] = (out.status.porAno[el.ano] || 0) + 1;
      }
    }
  }
  out.status.encontrados = out.size;
  log(`votos na eleição: ${out.size} parlamentares encontrados${out.status.falhas.length ? ' (falhas: ' + out.status.falhas.join('; ') + ')' : ''}`);
  return out;
}
export function finalizar(aut) {
  aut.cargos = aut.cargos.sort((a, b) => b.atual - a.atual || b.peso - a.peso).slice(0, 20).map(({ k, ...c }) => c);
  return aut;
}
