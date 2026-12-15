// Utilidades, carga de dados e cálculos compartilhados.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = n => (n == null ? '–' : Number(n).toLocaleString('pt-BR'));
export const pctTxt = n => (n == null ? '–' : `${n}%`);
export const dataBR = d => (d ? d.slice(0, 10).split('-').reverse().join('/') : '–');
export const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const VOTO_TXT = { S: 'Sim', N: 'Não', O: 'Obstrução', A: 'Abstenção', P: 'Art. 17', '-': 'Ausente', L: 'Liberado' };

export function chipAlinh(v) {
  if (v == null) return '<span class="chip n">sem dados</span>';
  const c = v >= 65 ? 'g' : v <= 35 ? 'rd' : 'n';
  return `<span class="chip ${c}">${v}</span>`;
}
export const corProb = p => (p >= 0.65 ? '#15803d' : p <= 0.35 ? '#b91c1c' : '#d4d4d4');

// ---------- dados ----------
const cache = {};
export async function load(nome) {
  if (!cache[nome]) cache[nome] = fetch(`data/${nome}.json`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`data/${nome}.json: ${r.status}`); return r.json(); });
  return cache[nome];
}
export const TERMOS = {
  camara: { casa: 'camara', nome: 'Câmara dos Deputados', curto: 'Câmara', plural: 'Deputados', pluralMin: 'deputados', sing: 'Deputado', singMin: 'deputado', trat: 'Dep.', absoluta: 257, pec: 308, total: 513 },
  senado: { casa: 'senado', nome: 'Senado Federal', curto: 'Senado', plural: 'Senadores', pluralMin: 'senadores', sing: 'Senador', singMin: 'senador', trat: 'Sen.', absoluta: 41, pec: 49, total: 81 }
};
export async function loadAll(casa = 'camara') {
  const pre = casa === 'senado' ? 'senado-' : '';
  const [meta, deputados, partidos, votacoes, votos, comissoes, orientacoes, proposicoes, pauta, serie] = await Promise.all(['meta', 'deputados', 'partidos', 'votacoes', 'votos', 'comissoes', 'orientacoes', 'proposicoes', 'pauta', 'serie'].map(n => load(pre + n).catch(() => null)));
  if (!meta || !deputados) throw new Error('dados da casa indisponíveis');
  const depById = new Map(deputados.map(d => [d.id, d]));
  const idx = new Map(votos.deputados.map((id, i) => [id, i]));
  const votoDe = (votId, depId) => { const s = votos.votos[votId]; const i = idx.get(depId); return s && i != null ? s[i] : '-'; };
  return { casa, T: TERMOS[casa], meta, deputados, partidos: partidos || [], votacoes: (votacoes || []).filter(v => v.agro !== false), votacoesTodas: votacoes || [], votos: votos || { deputados: [], votos: {} }, comissoes: comissoes || [], orientacoes, proposicoes: proposicoes || [], pauta: pauta || [], serie: serie || [], partidoBySigla: new Map((partidos || []).map(p => [p.sigla, p])), depById, votoDe, emExercicio: deputados.filter(d => d.exercicio) };
}

// APIs oficiais: no Netlify passam pelo proxy /api/camara e /api/senado (sem problema de CORS); fora dele vão direto.
const DIRETA = { camara: 'https://dadosabertos.camara.leg.br/api/v2', senado: 'https://legis.senado.leg.br/dadosabertos' };
export const camara = pq => api('camara', pq);
export async function api(casa, pathQuery) {
  const bases = location.protocol === 'file:' ? [DIRETA[casa]] : ['/api/' + casa, DIRETA[casa]];
  let erro;
  for (const b of bases) {
    try {
      const r = await fetch(b + pathQuery, { headers: { accept: 'application/json' } });
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) return await r.json();
      erro = new Error(`${r.status}`);
    } catch (e) { erro = e; }
  }
  throw erro;
}

// ---------- exportação ----------
export function baixarCSV(nome, colunas, linhas) {
  const q = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const txt = [colunas.map(c => q(c.titulo)).join(';'), ...linhas.map(l => colunas.map(c => q(typeof c.valor === 'function' ? c.valor(l) : l[c.valor])).join(';'))].join('\r\n');
  const blob = new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nome });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- modelo de previsão (v0) ----------
// Probabilidade de o deputado votar com o agro num tema, suavizada pelo partido (média bayesiana).
export function probabilidades(D, tema) {
  const K = 4;
  const porPartido = {};
  for (const d of D.emExercicio) {
    const P = porPartido[d.partido] || (porPartido[d.partido] = { ok: 0, n: 0 });
    const [ok, n] = tema && d.temas[tema] ? d.temas[tema] : [d.alinh != null ? d.alinh * d.n / 100 : 0, d.alinh != null ? d.n : 0];
    P.ok += ok; P.n += n;
  }
  const res = new Map();
  for (const d of D.emExercicio) {
    const P = porPartido[d.partido];
    const pPart = P && P.n ? P.ok / P.n : 0.5;
    const geralOk = d.alinh != null ? d.alinh * d.n / 100 : 0, geralN = d.alinh != null ? d.n : 0;
    const base = (geralOk + K * pPart) / (geralN + K);
    let p = base;
    if (tema && d.temas[tema]) { const [ok, n] = d.temas[tema]; p = (ok + K * base) / (n + K); }
    res.set(d.id, { p: Math.min(0.97, Math.max(0.03, p)), dados: tema && d.temas[tema] ? d.temas[tema][1] : geralN });
  }
  return res;
}

// cauda da normal padrão
export function phi(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

// ---------- modelo por orientações (v1) ----------
export const FONTES = ['GOV', 'OPOS', 'MAI', 'MIN', 'PART', 'FPA'];
export const FONTE_NOME = { GOV: 'Governo', OPOS: 'Oposição', MAI: 'Maioria', MIN: 'Minoria', PART: 'Partido', FPA: 'FPA' };
export const sig = z => 1 / (1 + Math.exp(-z));
// cenário: { GOV, OPOS, MAI, MIN, FPA } em -1/0/1 e partidos: { sigla: -1/0/1 | undefined (modelo) }
export function probPartido(D, sigla, c) {
  const w = D.partidoBySigla.get(sigla)?.wOri || D.meta.modelo?.oriGeral || [0, 0, 0, 0, 0, 0];
  return sig(w[0] + w[1] * c.GOV + w[2] * c.OPOS + w[3] * c.MAI + w[4] * c.MIN + w[5] * c.FPA);
}
export function probVoto(D, d, c, categoria) {
  const ov = c.partidos?.[d.partido];
  const part = ov === undefined || ov === '' ? 2 * probPartido(D, d.partido, c) - 1 : Number(ov);
  const x = [1, c.GOV, c.OPOS, c.MAI, c.MIN, part, c.FPA];
  const w = d.w || D.meta.modelo?.geral || [0, 0, 0, 0, 0, 0, 0];
  let z = 0; const contrib = [];
  for (let k = 0; k < 7; k++) { z += w[k] * x[k]; if (k) contrib.push([FONTES[k - 1], w[k] * x[k]]); }
  if (categoria && d.off?.[categoria]) { z += d.off[categoria]; contrib.push(['TEMA', d.off[categoria]]); }
  return { p: Math.min(0.99, Math.max(0.01, sig(z))), contrib, part };
}
export function foto(d, tam = 40) {
  const ini = esc(d.nome.split(' ').filter(Boolean).map(s => s[0]).slice(0, 2).join(''));
  const src = String(d.foto || '').replace(/^http:/, 'https:');
  return `<span class="foto" style="width:${tam}px;height:${tam}px;font-size:${Math.round(tam * .36)}px">${ini}${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`;
}

// ---------- busca ----------
// Entende "PEC 45/2019", "pec 45", "PL 2159", "2159/2021", "plp" (tipo, número e ano exatos);
// qualquer outro texto vira busca por palavras, todas obrigatórias, pelo começo de cada palavra.
const TIPOS_PROP = 'pec|plp|pdl|mpv|plv|pls|plc|prs|pds|pdc|pl|req|ric|inc|prc|msc';
const RX_CONSULTA = new RegExp(`^(${TIPOS_PROP})?\\.?\\s*(?:n[ºo°.]*\\s*)?(\\d{1,5})?(?:\\s*(?:[/\\-]|de)\\s*(\\d{2}|\\d{4}))?$`);
export function consulta(q) {
  const t = norm(q).trim().replace(/\s+/g, ' ');
  if (!t) return null;
  const m = t.match(RX_CONSULTA);
  if (m && (m[1] || m[2])) return { tipo: m[1] ? m[1].toUpperCase() : null, numero: m[2] ? Number(m[2]) : null, ano: m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null };
  return { palavras: t.replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean) };
}
export function partesRotulo(rotulo) {
  const r = String(rotulo || '').match(/([A-Za-z]+)\s*(\d+)\s*\/\s*(\d{4})/);
  return r ? { tipo: r[1].toUpperCase(), numero: Number(r[2]), ano: Number(r[3]) } : null;
}
export function bate(cq, rotulo, texto = '') {
  if (!cq) return true;
  if (cq.palavras) { const h = ' ' + norm(`${rotulo} ${texto}`).replace(/[^a-z0-9]+/g, ' ') + ' '; return cq.palavras.every(w => h.includes(' ' + w)); }
  const r = partesRotulo(rotulo); if (!r) return false;
  return (!cq.tipo || r.tipo === cq.tipo) && (cq.numero == null || r.numero === cq.numero) && (cq.ano == null || r.ano === cq.ano);
}
// busca nome de pessoa: todas as palavras, pelo começo de cada uma ("joao silva" acha "João da Silva")
export function bateNome(q, nome) { const ws = norm(q).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean); const h = ' ' + norm(nome).replace(/[^a-z0-9]+/g, ' ') + ' '; return ws.every(w => h.includes(' ' + w)); }
