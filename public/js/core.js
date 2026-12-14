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
export const corProb = p => (p >= 0.65 ? '#1E7A46' : p <= 0.35 ? '#B42318' : '#B8C2BC');

// ---------- dados ----------
const cache = {};
export async function load(nome) {
  if (!cache[nome]) cache[nome] = fetch(`data/${nome}.json`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`data/${nome}.json: ${r.status}`); return r.json(); });
  return cache[nome];
}
export async function loadAll() {
  const [meta, deputados, partidos, votacoes, votos, comissoes] = await Promise.all(['meta', 'deputados', 'partidos', 'votacoes', 'votos', 'comissoes'].map(load));
  const depById = new Map(deputados.map(d => [d.id, d]));
  const idx = new Map(votos.deputados.map((id, i) => [id, i]));
  const votoDe = (votId, depId) => { const s = votos.votos[votId]; const i = idx.get(depId); return s && i != null ? s[i] : '-'; };
  return { meta, deputados, partidos, votacoes, votos, comissoes, depById, votoDe, emExercicio: deputados.filter(d => d.exercicio) };
}

// API da Câmara: no Netlify passa pelo proxy /api/camara (sem problema de CORS); localmente vai direto.
const API_DIRETA = 'https://dadosabertos.camara.leg.br/api/v2';
export async function camara(pathQuery) {
  const bases = location.protocol === 'file:' ? [API_DIRETA] : ['/api/camara', API_DIRETA];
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
