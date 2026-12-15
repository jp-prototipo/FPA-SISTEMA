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
  return `<svg viewBox="0 0 660 345" role="img" aria-label="${esc(rotulo || 'Hemiciclo')}" style="width:100%;height:auto">${circ}${rotulo === false ? '' : `<text x="330" y="305" text-anchor="middle" font-size="15" fill="#525252" font-family="IBM Plex Sans,sans-serif">${n} cadeiras</text>`}</svg>`;
}

// pontos: [{x 0-100, y 0-100, r, rotulo, cor, titulo}]
export function dispersao(pontos, { eixoX, eixoY, quadrantes = [] } = {}) {
  const X = v => 60 + v / 100 * 560, Y = v => 330 - v / 100 * 310;
  const q = quadrantes.map(([t, x, y, a]) => `<text x="${x}" y="${y}" font-size="12" fill="#525252" text-anchor="${a}">${esc(t)}</text>`).join('');
  const pts = pontos.map(p => `<g data-tip="${esc(p.titulo)}"><circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${p.r.toFixed(1)}" fill="${p.cor}" fill-opacity=".18" stroke="${p.cor}" stroke-width="1.5"/><text x="${X(p.x).toFixed(1)}" y="${(Y(p.y) + 4.5).toFixed(1)}" font-size="13" font-weight="600" fill="#171717" text-anchor="middle">${esc(p.rotulo)}</text></g>`).join('');
  return `<svg viewBox="0 0 640 380" role="img" aria-label="${esc(eixoX + ' por ' + eixoY)}" style="width:100%;height:auto;font-family:Inter,sans-serif">
<rect x="60" y="20" width="560" height="310" fill="none" stroke="#e5e5e5"/>
<line x1="340" y1="20" x2="340" y2="330" stroke="#e5e5e5" stroke-dasharray="4 4"/><line x1="60" y1="175" x2="620" y2="175" stroke="#e5e5e5" stroke-dasharray="4 4"/>
${q}${pts}
<text x="340" y="362" font-size="12" fill="#525252" text-anchor="middle">${esc(eixoX)} →</text>
<text x="22" y="175" font-size="12" fill="#525252" text-anchor="middle" transform="rotate(-90 22 175)">${esc(eixoY)} →</text>
<text x="60" y="346" font-size="11" fill="#525252">0</text><text x="620" y="346" font-size="11" fill="#525252" text-anchor="end">100</text></svg>`;
}

// ---------- nuvem de palavras ----------
const semAcento = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const STOP = new Set(semAcento(`a o as os um uma uns umas de da do das dos dum duma em na no nas nos num numa por pela pelo pelas pelos para pra pras pro pros com sem sob sobre entre ate até após apos perante desde contra conforme segundo durante mediante
e ou mas nem que se porque pois porém porem contudo todavia entretanto portanto logo como quando onde enquanto embora caso quanto quanta quantos quantas
não nao sim já ja ainda também tambem só so apenas mesmo mesma mesmos mesmas muito muita muitos muitas pouco pouca poucos poucas mais menos tão tao tanto tanta tantos tantas bem mal assim aqui ali lá la aí ai cá ca hoje ontem amanhã amanha agora sempre nunca jamais talvez quase depois antes logo cedo tarde
isso isto aquilo esse essa esses essas este esta estes estas aquele aquela aqueles aquelas ele ela eles elas eu tu você voce vocês voces nós nos vós me te lhe lhes meu minha meus minhas teu tua seu sua seus suas nosso nossa nossos nossas dele dela deles delas cujo cuja qual quais quem algo alguém alguem ninguém ninguem nada tudo todo toda todos todas cada outro outra outros outras algum alguma alguns algumas nenhum nenhuma qualquer quaisquer vários varios várias varias próprio propria próprios próprias
ser sou é e era eram foi foram fosse fossem será sera serão serao seria seriam sendo sido está esta estão estao estava estavam estive esteve estivemos estiveram estou estamos estar estiver estivesse ter tenho tem têm temos tinha tinham tive teve tivemos tiveram terá tera terão teria tiver tivesse havia haver há houve houver haja fazer faz fazem fazemos fez fizemos fizeram feito feita feitos feitas fazendo farei fará fara ir vai vão vao vamos vou ia iam fui foi indo poder pode podem podemos pude pôde podia poderia possa possam possamos dever deve devem devemos devia deveria precisa precisam precisamos precisar querer quer querem queremos quero queria dizer diz dizem disse dizendo dito falar fala falam falou falando falei ver vê vemos vimos visto ficar fica ficam ficou dar dá dão deu dado dada dar saber sabe sabemos sei acho acha acredito entendo entendemos colocar coloca colocou chegar chega chegou passar passa passou levar leva levou trazer traz trouxe deixar deixa deixou começar continuar tratar trata tratando lembrar lembro pedir peço peco agradecer agradeço agradeco cumprimentar cumprimento registrar registro gostaria queria
senhor senhora senhores senhoras sr sra srs sras exa exas excelência excelencia excelentíssimo excelentissimo vossa nobre nobres caro cara caros caras colega colegas companheiro companheira companheiros amigo amiga amigos amigas
presidente presidenta vice deputado deputada deputados deputadas senador senadora senadores senadoras parlamentar parlamentares líder lider liderança lideranca bancada bancadas partido partidos orador oradora relator relatora relatores relatoria autor autora ministro ministra ministros governo governos oposição oposicao maioria minoria
casa câmara camara senado plenário plenario sessão sessao sessões sessoes reunião reuniao reuniões comissão comissao comissões comissoes mesa tribuna microfone tempo minuto minutos segundos palavra palavras ordem pauta item itens votação votacao votações votacoes votar voto votos votamos votaram aprovar aprovado aprovada aprovação aprovacao requerimento requerimentos destaque destaques emenda emendas matéria materia matérias projeto projetos proposta propostas proposição proposicao texto parecer artigo art inciso parágrafo paragrafo alínea lei leis pec medida provisória
brasil brasileiro brasileira brasileiros brasileiras país pais países nacional federal estado estados união uniao município municipio municípios república republica povo população populacao sociedade cidadão cidadãos gente pessoa pessoas
ano anos dia dias mês meses semana semanas vez vezes hora horas momento momentos forma formas parte partes lado lados coisa coisas questão questao questões questoes situação situacao caso casos ponto pontos sentido fato fatos exemplo maneira modo tipo tipos nível nivel número numero maior maiores menor melhor melhores pior primeiro primeira segundo segunda último ultima novo nova novos novas importante importantes necessário necessaria possível possivel claro clara certo certa verdade realmente exatamente justamente simplesmente inclusive principalmente especialmente totalmente absolutamente obrigado obrigada boa bom bons boas tarde noite manhã manha abraço abraco parabéns parabens favor`).split(/\s+/));
const VERBAL = /(ando|endo|indo|aram|eram|iram|avam|iam|amos|emos|imos|ara|era|ira|aria|eria|iria|ariam|eriam|ou|ei|aste|este|ado|ados|ida|idas|ido|idos|amente|mente)$/;

// textos: lista de falas; opções: excluir (Set de nomes), lexico {categorias:{nome:[...]}, agro:{nome:[...]}}, soTemas
export function contarPalavras(textos, { excluir = new Set(), lexico = null, soTemas = false } = {}) {
  const chaves = [];
  if (lexico) for (const [grupo, obj] of [['agro', lexico.agro || {}], ['cat', lexico.categorias || {}]]) for (const [tema, ks] of Object.entries(obj)) for (const k of ks) chaves.push([semAcento(k.toLowerCase()), tema, grupo]);
  const temaDe = w => { const n = semAcento(w); const hit = chaves.find(([k]) => (k.includes(' ') ? n === k || n.startsWith(k) : n.startsWith(k))); return hit ? hit[1] : null; };
  const freq = new Map(), big = new Map(), docs = new Map(), temasCont = {};
  for (const t of textos) {
    const baixo = String(t).toLowerCase(), sa = semAcento(baixo);
    const temasTexto = new Set(); for (const [k, tema] of chaves) if (sa.includes(k)) temasTexto.add(tema);
    for (const tema of temasTexto) temasCont[tema] = (temasCont[tema] || 0) + 1;
    const toks = (baixo.match(/[a-zà-öø-ÿ]+/g) || []).filter(w => w.length >= 4 && !STOP.has(semAcento(w)) && !excluir.has(semAcento(w)));
    const vistos = new Set();
    toks.forEach((w, i) => {
      freq.set(w, (freq.get(w) || 0) + 1); vistos.add(w);
      if (i > 0) { const b = toks[i - 1] + ' ' + w; big.set(b, (big.get(b) || 0) + 1); vistos.add(b); }
    });
    for (const w of vistos) docs.set(w, (docs.get(w) || 0) + 1);
  }
  const minDocs = Math.min(3, Math.max(1, Math.ceil(textos.length / 25)));
  const termos = [];
  const minBig = textos.length < 30 ? 2 : 3;
  for (const [b, c] of big) { if (c < minBig || (docs.get(b) || 0) < minDocs) continue; const tema = temaDe(b) || temaDe(b.split(' ')[0]) || temaDe(b.split(' ')[1]); if (soTemas && !tema) continue; termos.push([b, c * (tema ? 2.4 : 1.5), tema, c]); }
  const usados = new Set(termos.flatMap(([b]) => b.split(' ')));
  for (const [w, c] of freq) {
    if ((docs.get(w) || 0) < minDocs) continue;
    const tema = temaDe(w);
    if (!tema && (soTemas || VERBAL.test(semAcento(w)) || w.length < 6)) continue;
    termos.push([w, (usados.has(w) ? c * 0.5 : c) * (tema ? 1.8 : 1), tema, c]);
  }
  const top = termos.filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 55);
  return { termos: top, temas: Object.entries(temasCont).sort((a, b) => b[1] - a[1]) };
}

export function nuvem(termos, selecionado) {
  if (!termos.length) return '<div class="empty">Sem falas suficientes sobre temas acompanhados para montar a nuvem.</div>';
  const max = termos[0][1], min = termos[termos.length - 1][1];
  const embaralhado = [...termos].sort((a, b) => (a[0].length * 7 + a[0].charCodeAt(0)) % 11 - (b[0].length * 7 + b[0].charCodeAt(0)) % 11);
  return embaralhado.map(([t, c, tema, bruto]) => {
    const f = max === min ? 1 : (Math.sqrt(c) - Math.sqrt(min)) / (Math.sqrt(max) - Math.sqrt(min));
    const sel = t === selecionado;
    const cor = sel ? 'var(--acento-d)' : tema ? 'var(--mata)' : '#737373';
    return `<button type="button" data-termo="${esc(t)}" data-tip="${esc(t)}: ${bruto} ${bruto === 1 ? 'menção' : 'menções'}${tema ? ' · ' + esc(tema) : ''}" style="font-size:${(13 + f * 30).toFixed(0)}px;font-weight:${tema || f > .45 ? 700 : 500};color:${cor};${sel ? 'text-decoration:underline' : ''}">${esc(t)}</button>`;
  }).join('');
}

// dispersão com eixos ajustados aos dados e rótulos que não se sobrepõem
// pontos: [{x, y (0-100), n (tamanho), rotulo, cor, titulo, href}]
export function dispersaoPartidos(pontos, { eixoX, eixoY, refX = 50, refY = 50 } = {}) {
  if (!pontos.length) return '<div class="empty">Sem dados</div>';
  const W = 720, H = 440, L = 58, R = 18, T = 18, B = 52;
  const ext = (k, ref) => { const vs = pontos.map(p => p[k]).concat(ref); let lo = Math.min(...vs), hi = Math.max(...vs); const pad = Math.max(6, (hi - lo) * 0.1); lo = Math.max(0, Math.floor((lo - pad) / 10) * 10); hi = Math.min(100, Math.ceil((hi + pad) / 10) * 10); return [lo, hi]; };
  const [x0, x1] = ext('x', refX), [y0, y1] = ext('y', refY);
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => H - B - (v - y0) / (y1 - y0) * (H - T - B);
  const rmax = Math.max(...pontos.map(p => p.n));
  const pts = pontos.map(p => ({ ...p, cx: X(p.x), cy: Y(p.y), r: 5 + 11 * Math.sqrt(p.n / rmax) }));
  const caixas = pts.map(p => ({ x: p.cx - p.r, y: p.cy - p.r, w: 2 * p.r, h: 2 * p.r }));
  const bate = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const rot = [];
  for (const p of [...pts].sort((a, b) => b.n - a.n)) {
    const w = p.rotulo.length * 7.6 + 6, h = 16;
    const cand = []; for (const d of [0, 10, 22, 36]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) cand.push([dx, dy, d]);
    let ok = null;
    for (const [dx, dy, d] of cand) {
      const ox = dx * (p.r + 4 + d), oy = dy * (p.r + 4 + d);
      const bx = dx > 0 ? p.cx + ox : dx < 0 ? p.cx + ox - w : p.cx - w / 2, by = dy < 0 ? p.cy + oy - h : dy > 0 ? p.cy + oy : p.cy - h / 2;
      const c = { x: bx, y: by, w, h };
      if (c.x < L || c.x + w > W - 4 || c.y < 2 || c.y + h > H - B) continue;
      if (rot.some(o => bate(o, c)) || caixas.some(o => bate(o, c))) continue;
      ok = { ...c, d }; break;
    }
    if (!ok) ok = { x: p.cx + p.r + 3, y: p.cy - 8, w, h, d: 0 };
    rot.push(ok); p.lab = ok;
  }
  const passo = v => (v[1] - v[0] > 50 ? 20 : 10);
  const gx = [], gy = []; for (let v = x0; v <= x1; v += passo([x0, x1])) gx.push(v); for (let v = y0; v <= y1; v += passo([y0, y1])) gy.push(v);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(eixoX)} por ${esc(eixoY)}" style="width:100%;height:auto;font-family:IBM Plex Sans,sans-serif">
${gx.map(v => `<line x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - B}" stroke="var(--linha2)"/><text x="${X(v)}" y="${H - B + 18}" font-size="12" fill="#737373" text-anchor="middle">${v}</text>`).join('')}
${gy.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--linha2)"/><text x="${L - 8}" y="${Y(v) + 4}" font-size="12" fill="#737373" text-anchor="end">${v}</text>`).join('')}
${refX > x0 && refX < x1 ? `<line x1="${X(refX)}" x2="${X(refX)}" y1="${T}" y2="${H - B}" stroke="#a3a3a3" stroke-dasharray="4 4"/>` : ''}${refY > y0 && refY < y1 ? `<line x1="${L}" x2="${W - R}" y1="${Y(refY)}" y2="${Y(refY)}" stroke="#a3a3a3" stroke-dasharray="4 4"/>` : ''}
<text x="${(L + W - R) / 2}" y="${H - 10}" font-size="12.5" fill="#525252" text-anchor="middle">${esc(eixoX)}</text>
<text x="16" y="${(T + H - B) / 2}" font-size="12.5" fill="#525252" text-anchor="middle" transform="rotate(-90 16 ${(T + H - B) / 2})">${esc(eixoY)}</text>
${pts.map(p => `<a href="${esc(p.href || '#')}" data-tip="${esc(p.titulo)}">${p.lab.d > 0 ? `<line x1="${p.cx}" y1="${p.cy}" x2="${p.lab.x + p.lab.w / 2}" y2="${p.lab.y + p.lab.h / 2}" stroke="#a3a3a3" stroke-width="1"/>` : ''}<circle cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="${p.r.toFixed(1)}" fill="${p.cor}" fill-opacity=".22" stroke="${p.cor}" stroke-width="1.8"/><circle cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="2" fill="${p.cor}"/><text x="${(p.lab.x + p.lab.w / 2).toFixed(1)}" y="${(p.lab.y + 12).toFixed(1)}" font-size="12.5" font-weight="700" fill="#171717" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="3">${esc(p.rotulo)}</text></a>`).join('')}
</svg>`;
}
