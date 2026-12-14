// Gráficos em SVG puro: hemiciclo, dispersão e nuvem de palavras.
import { esc } from './core.js';

// assentos: [{cor, borda?, titulo}] já na ordem esquerda → direita
export function hemiciclo(assentos, rotulo = '') {
  const n = assentos.length;
  if (!n) return '<div class="empty">Sem dados</div>';
  const fileiras = n > 300 ? 11 : n > 120 ? 8 : n > 40 ? 5 : 3;
  const r0 = 110, passo = (310 - r0) / Math.max(1, fileiras - 1);
  const rs = Array.from({ length: fileiras }, (_, j) => r0 + j * passo);
  const tot = rs.reduce((a, b) => a + b, 0);
  const ns = rs.map(r => Math.max(1, Math.round(n * r / tot)));
  ns[fileiras - 1] += n - ns.reduce((a, b) => a + b, 0);
  const pos = [];
  rs.forEach((r, j) => { const k = ns[j]; for (let i = 0; i < k; i++) pos.push({ a: Math.PI * (1 - (k === 1 ? 0.5 : i / (k - 1))), r }); });
  pos.sort((u, v) => (v.a - u.a) || (u.r - v.r));
  const raio = Math.min(9, Math.max(4, 6.4 * Math.sqrt(513 / n) * (fileiras / 11)));
  const circ = assentos.map((s, i) => {
    const p = pos[i];
    const x = (330 + p.r * Math.cos(p.a)).toFixed(1), y = (330 - p.r * Math.sin(p.a)).toFixed(1);
    const c = `<circle cx="${x}" cy="${y}" r="${raio.toFixed(1)}" fill="${s.cor}" stroke="${s.borda || s.cor}" stroke-width="1.2" data-tip="${esc(s.titulo)}"></circle>`;
    return s.href ? `<a href="${esc(s.href)}" aria-label="${esc(s.titulo)}">${c}</a>` : c;
  }).join('');
  return `<svg viewBox="0 0 660 345" role="img" aria-label="${esc(rotulo || 'Hemiciclo')}" style="width:100%;height:auto">${circ}${rotulo === false ? '' : `<text x="330" y="305" text-anchor="middle" font-size="15" fill="#4E5B53" font-family="IBM Plex Sans,sans-serif">${n} cadeiras</text>`}</svg>`;
}

// pontos: [{x 0-100, y 0-100, r, rotulo, cor, titulo}]
export function dispersao(pontos, { eixoX, eixoY, quadrantes = [] } = {}) {
  const X = v => 60 + v / 100 * 560, Y = v => 330 - v / 100 * 310;
  const q = quadrantes.map(([t, x, y, a]) => `<text x="${x}" y="${y}" font-size="12" fill="#55635B" text-anchor="${a}">${esc(t)}</text>`).join('');
  const pts = pontos.map(p => `<g data-tip="${esc(p.titulo)}"><circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${p.r.toFixed(1)}" fill="${p.cor}" fill-opacity=".18" stroke="${p.cor}" stroke-width="1.5"/><text x="${X(p.x).toFixed(1)}" y="${(Y(p.y) + 4.5).toFixed(1)}" font-size="13" font-weight="600" fill="#13201A" text-anchor="middle">${esc(p.rotulo)}</text></g>`).join('');
  return `<svg viewBox="0 0 640 380" role="img" aria-label="${esc(eixoX + ' por ' + eixoY)}" style="width:100%;height:auto;font-family:Inter,sans-serif">
<rect x="60" y="20" width="560" height="310" fill="none" stroke="#E1E5DE"/>
<line x1="340" y1="20" x2="340" y2="330" stroke="#E1E5DE" stroke-dasharray="4 4"/><line x1="60" y1="175" x2="620" y2="175" stroke="#E1E5DE" stroke-dasharray="4 4"/>
${q}${pts}
<text x="340" y="362" font-size="12" fill="#55635B" text-anchor="middle">${esc(eixoX)} →</text>
<text x="22" y="175" font-size="12" fill="#55635B" text-anchor="middle" transform="rotate(-90 22 175)">${esc(eixoY)} →</text>
<text x="60" y="346" font-size="11" fill="#55635B">0</text><text x="620" y="346" font-size="11" fill="#55635B" text-anchor="end">100</text></svg>`;
}

// ---------- nuvem de palavras ----------
const STOP = new Set(`a o as os um uma uns umas de da do das dos em na no nas nos por pela pelo pelas pelos para pra com sem sob sobre entre ate até e ou mas nem que se nao não sim ja já mais menos muito muita muitos muitas pouco tambem também como quando onde porque pois entao então isso isto aquilo esse essa esses essas este esta estes estas aquele aquela aqueles aquelas ele ela eles elas eu voce você voces vocês nos nós me te lhe lhes meu minha meus minhas seu sua seus suas nosso nossa nossos nossas dele dela deles delas ser sao são foi foram era eram sera será seria estar esta está estao estão estava estou estamos ter tem têm tinha temos tenho tiver havia ha há haver fazer faz feito fez vai vamos vou ir pode podem poder deve devem dever quero quer querem dizer disse diz todo toda todos todas cada outro outra outros outras mesmo mesma qual quais quem cujo aqui ali la lá hoje agora ainda sempre nunca apenas so só bem mal assim tao tão tanto tanta grande grandes ano anos dia dias vez vezes forma parte coisa coisas gente aqueles depois antes durante desde contra senhor senhora senhores senhoras sr sra srs exa exas excelência excelencia presidente presidenta deputado deputada deputados deputadas colega colegas parlamentar parlamentares orador oradora obrigado obrigada palavra minutos tempo ordem pela favor casa plenário plenario sessão sessao reunião reuniao comissão comissao requerimento votação votacao votar voto matéria materia projeto projetos lei texto relator relatora relatoria art artigo inciso item fala falar discurso pronunciamento brasil brasileiro brasileira brasileiros país pais governo estado federal nacional porque então aí né tá vamos aqui hoje sendo fazendo muito importante questão questoes questões momento possa possamos queremos estamos estão todos nossa nosso sras srs boa dia tarde noite`.split(/\s+/));

export function contarPalavras(textos) {
  const freq = new Map(), big = new Map();
  for (const t of textos) {
    const toks = (String(t).toLowerCase().match(/[a-zà-öø-ÿ]+/g) || []).filter(w => w.length >= 4 && !STOP.has(w));
    toks.forEach((w, i) => {
      freq.set(w, (freq.get(w) || 0) + 1);
      if (i > 0) { const b = toks[i - 1] + ' ' + w; big.set(b, (big.get(b) || 0) + 1); }
    });
  }
  const termos = [...big].filter(([, c]) => c >= 3).map(([b, c]) => [b, c * 1.6]);
  for (const [b] of termos) for (const w of b.split(' ')) freq.set(w, Math.max(0, (freq.get(w) || 0) - (big.get(b) || 0) * 0.6));
  return [...freq, ...termos].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 60);
}

export function nuvem(termos, selecionado) {
  if (!termos.length) return '<div class="empty">Sem falas suficientes para montar a nuvem.</div>';
  const max = termos[0][1], min = termos[termos.length - 1][1];
  const cores = ['#145C34', '#1E7A46', '#3F4A44', '#2E6B52', '#13201A'];
  const embaralhado = [...termos].sort((a, b) => (a[0].length * 7 + a[0].charCodeAt(0)) % 11 - (b[0].length * 7 + b[0].charCodeAt(0)) % 11);
  return embaralhado.map(([t, c], i) => {
    const f = max === min ? 1 : (Math.sqrt(c) - Math.sqrt(min)) / (Math.sqrt(max) - Math.sqrt(min));
    const sel = t === selecionado;
    return `<button type="button" data-termo="${esc(t)}" style="font-size:${(13 + f * 30).toFixed(0)}px;font-weight:${f > .45 ? 700 : 500};color:${sel ? '#B45309' : cores[i % 5]};${sel ? 'text-decoration:underline' : ''}">${esc(t)}</button>`;
  }).join('');
}
