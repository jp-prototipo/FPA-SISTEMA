// Índice de autoridade: métricas brutas de poder político de cada parlamentar.
// O build junta aqui o que vem das fontes oficiais; a nota final (0 a 100) é calculada no navegador,
// para que seguidores e votos informados pela equipe entrem na hora.
import { nomeBate } from './analise.mjs';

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

// votos na eleição: arquivos públicos de resultado do TSE (um por UF)
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
export async function votosEleicao({ eleicoes = [], cargo, atuais, log = () => {} }) {
  const out = new Map(); out.status = { ufs: 0, falhas: [], encontrados: 0, em: new Date().toISOString() };
  for (const el of eleicoes) {
    const c = el[cargo]; if (!c || !el.url) continue;
    let ok = 0;
    for (const uf of UFS) {
      const daUF = [...atuais.values()].filter(a => a.uf === uf && !out.has(a.id)); if (!daUF.length) continue;
      const url = el.url.replaceAll('{uf}', uf.toLowerCase()).replaceAll('{cargo}', c);
      let j = null;
      try { const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 60000); const r = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (RadarFPA; dados abertos)' } }); clearTimeout(t); if (r.ok) j = await r.json(); else out.status.falhas.push(`${uf}: HTTP ${r.status}`); } catch (e) { out.status.falhas.push(`${uf}: ${e.message}`); }
      const cands = (j?.cand || []).map(x => ({ nome: x.nm || x.nmu || '', votos: Number(String(x.vap ?? '0').replace(/\D/g, '')) || 0, pct: parseFloat(String(x.pvap ?? '').replace(',', '.')) || null, eleito: /^s/i.test(String(x.e || '')) }));
      if (!cands.length) continue; ok++;
      for (const a of daUF) {
        const hits = cands.filter(x => x.nome && (nomeBate(a.nome, x.nome) || nomeBate(x.nome, a.nome) || norm(x.nome) === norm(a.nome))).sort((p, q) => q.votos - p.votos);
        if (hits[0]) out.set(a.id, { votos: hits[0].votos, pct: hits[0].pct, eleito: hits[0].eleito, ano: el.ano });
      }
    }
    out.status.ufs += ok; out.status.encontrados = out.size; out.status.falhas = out.status.falhas.slice(0, 8);
    log(`votos na eleição de ${el.ano}: ${ok} UFs lidas, ${out.size} parlamentares encontrados${out.status.falhas.length ? ' (falhas: ' + out.status.falhas.slice(0, 3).join('; ') + ')' : ''}`);
  }
  return out;
}
export function finalizar(aut) {
  aut.cargos = aut.cargos.sort((a, b) => b.atual - a.atual || b.peso - a.peso).slice(0, 20).map(({ k, ...c }) => c);
  return aut;
}
