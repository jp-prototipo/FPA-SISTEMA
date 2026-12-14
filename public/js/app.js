import { esc, fmt, pctTxt, dataBR, norm, VOTO_TXT, chipAlinh, corProb, loadAll, api, baixarCSV, phi, FONTES, FONTE_NOME, probVoto, probPartido, foto } from './core.js';
import { hemiciclo, dispersao, dispersaoPartidos, contarPalavras, nuvem } from './charts.js';
import * as POS from './posicoes.js';

const $view = document.getElementById('view');
let D = null;

// ---------- infraestrutura ----------
function rota() {
  const h = location.hash.replace(/^#\/?/, '');
  const [nome, ...resto] = h.split('/');
  return { nome: nome || '', arg: decodeURIComponent(resto.join('/') || '') };
}

const params = () => new URLSearchParams(location.hash.split('?')[1] || '');

// tabela ordenável: colunas [{t, v: d=>valor p/ ordenar, h: d=>html, cls}]
function tabela(el, { colunas, linhas, ordem = null, desc = true, clique = null, vazio = 'Nenhum resultado.', limite = 400 }) {
  let col = ordem, dsc = desc;
  const desenhar = () => {
    let ls = [...linhas];
    if (col != null) {
      const f = colunas[col].v;
      ls.sort((a, b) => { const x = f(a), y = f(b); if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * (dsc ? -1 : 1); });
    }
    const mais = ls.length > limite ? `<div class="empty">Mostrando ${limite} de ${fmt(ls.length)} linhas. Use os filtros ou exporte o CSV.</div>` : '';
    el.innerHTML = `<div class="scroll"><table class="t resp"><thead><tr>${colunas.map((c, i) => `<th scope="col" class="${c.v ? 'sortable' : ''} ${c.cls || ''}" data-i="${i}" ${c.w ? `style="width:${c.w}"` : ''}>${esc(c.t)}${col === i ? (dsc ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead>
<tbody>${ls.slice(0, limite).map((d, k) => `<tr class="${clique ? 'click' : ''}" data-k="${k}">${colunas.map(c => `<td class="${c.cls || ''}" data-label="${esc(c.t)}">${c.h(d)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${colunas.length}"><div class="empty">${esc(vazio)}</div></td></tr>`}</tbody></table></div>${mais}`;
    el.querySelectorAll('th.sortable').forEach(th => th.onclick = () => { const i = +th.dataset.i; if (col === i) dsc = !dsc; else { col = i; dsc = true; } desenhar(); });
    if (clique) el.querySelectorAll('tbody tr[data-k]').forEach(tr => tr.onclick = e => { if (e.target.closest('a,button,select,input,textarea')) return; clique(ls[+tr.dataset.k]); });
  };
  desenhar();
}

const linkDep = d => `<div class="pessoa">${foto(d, 36)}<div><a href="#/deputado/${d.id}" style="font-weight:600;text-decoration:none">${esc(d.nome)}</a><div class="muted" style="font-size:12px">${esc(d.partido || '–')} · ${esc(d.uf || '–')}${d.fpa ? ' · FPA' : ''}</div></div></div>`;
// cor de mapa de calor: verde acima de 50, vermelho abaixo
const calor = v => { if (v == null) return 'background:#F4F5F1;color:#8A968F'; const t = Math.min(1, Math.abs(v - 50) / 50), [r0, g0, b0] = v >= 50 ? [30, 122, 70] : [180, 35, 24]; const mix = (c, w) => Math.round(255 + (c - 255) * w * 0.75); return `background:rgb(${mix(r0, t)},${mix(g0, t)},${mix(b0, t)});color:${t > .62 ? '#fff' : '#13201A'}`; };
const celula = (v, n) => `<td class="h" style="${calor(v)}" title="${n != null ? n + ' votações' : ''}">${v == null ? '–' : v}</td>`;
const chipPos = v => v.pos ? `<span class="chip ${v.pos === 'S' ? 'g' : 'rd'}">${v.pos === 'S' ? 'Sim' : 'Não'}</span><div class="muted" style="font-size:11px;margin-top:2px">${esc(v.posFonte)}</div>` : `<span class="chip n">${esc(v.posFonte)}</span>`;
const chipRes = v => v.fpaVenceu == null ? '<span class="chip n">–</span>' : v.fpaVenceu ? '<span class="chip g">Vitória</span>' : '<span class="chip rd">Derrota</span>';
const rotProp = v => v.prop?.rotulo || 'Votação ' + v.id;
const opts = (lista, sel) => lista.map(o => { const [val, txt] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(sel) ? 'selected' : ''}>${esc(txt)}</option>`; }).join('');

// ---------- utilidades de posição ----------
const posProp = chave => D.pos?.props?.[chave] || null;
function posSeg(tipo, chave, atual, extra = {}, opcoes = [['favoravel', 'Favorável', 'fav'], ['contraria', 'Contrária', 'con'], ['indiferente', 'Indiferente', 'ind']]) {
  const dis = POS.logado() ? '' : 'aria-disabled="true" title="Entre para editar"';
  return `<div class="pos-seg" role="group" aria-label="Posição da FPA" ${dis} data-tipo="${tipo}" data-chave="${esc(chave)}" data-extra="${esc(JSON.stringify(extra))}">${opcoes.map(([v, t, c]) => `<button type="button" data-v="${v}" class="${c} ${atual === v ? 'on' : ''}" aria-pressed="${atual === v}">${t}</button>`).join('')}</div>`;
}
const quem = o => (o ? `<div class="quem">${esc(o.autor || '')}, ${dataBR(o.em)}${o.nota ? ` · ${esc(o.nota)}` : ''}</div>` : '');
// liga todos os seletores de posição da tela; ao salvar, chama de novo a tela
function ligarPosicoes(raiz = document, depois = render) {
  raiz.querySelectorAll('.pos-seg').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = async () => {
    if (!POS.logado()) { abrirLogin(); return; }
    const atual = b.classList.contains('on'), extra = JSON.parse(g.dataset.extra || '{}');
    g.querySelectorAll('button').forEach(x => x.disabled = true);
    try { D.pos = await POS.salvar(D.casa, { tipo: g.dataset.tipo, chave: g.dataset.chave, pos: atual ? null : b.dataset.v, ...extra }); depois(); }
    catch (e) { alert(e.message); g.querySelectorAll('button').forEach(x => x.disabled = false); }
  }));
}
// lista unificada de proposições: dados do build + acompanhadas + posições gravadas
function todasProposicoes() {
  const m = new Map(D.proposicoes.map(p => [p.id, { ...p }]));
  const add = (k, o) => { if (!m.has(k)) m.set(k, { id: k, rotulo: o.rotulo || k, ementa: o.ementa || '', temas: [], cats: [], votacoes: 0, ultima: null, manual: true }); };
  for (const [k, o] of Object.entries(D.pos?.acompanhadas || {})) add(k, o);
  for (const [k, o] of Object.entries(D.pos?.props || {})) add(k, o);
  for (const s of sessoesTodas()) for (const it of s.itens) add(it.chave, it);
  return [...m.values()];
}
function sessoesTodas() {
  const hoje = new Date().toISOString().slice(0, 10);
  const manuais = Object.entries(D.pos?.sessoes || {}).map(([k, o]) => ({ id: 'm-' + k, chaveManual: k, casa: D.casa, data: o.data, hora: '', orgao: 'PLEN', titulo: o.titulo || 'Sessão cadastrada', itens: (o.itens || []).map(i => ({ ...i, destaques: [] })), manual: true, autor: o.autor }));
  return [...D.pauta, ...manuais].filter(x => x.data >= hoje).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
}

// ---------- PAINEL ----------
function vPainel() {
  const T = D.T, V = D.votacoes, com = V.filter(v => v.fpaVenceu != null), vit = com.filter(v => v.fpaVenceu).length;
  const ativos = D.emExercicio, firmes = ativos.filter(d => d.alinh != null && d.alinh >= 65).length, contra = ativos.filter(d => d.alinh != null && d.alinh <= 35).length;
  const meio = ativos.length - firmes - contra, folga = firmes - T.absoluta;
  const membros = ativos.filter(d => d.fpa);
  const ord = [...ativos].sort((a, b) => (a.alinh ?? 50) - (b.alinh ?? 50));
  const seats = ord.map(d => ({ cor: d.alinh == null ? '#E7E9DE' : d.alinh >= 65 ? '#2F8F5B' : d.alinh <= 35 ? '#A8323E' : '#C9CBBB', borda: d.alinh == null ? '#C9CBBB' : null, titulo: `${d.nome} (${d.partido}-${d.uf}) · alinhamento ${d.alinh ?? 'sem dados'}${d.fpa ? ' · FPA' : ''}`, href: '#/deputado/' + d.id }));
  const sess = sessoesTodas().slice(0, 8);
  const props = todasProposicoes(), cont = { favoravel: 0, contraria: 0, indiferente: 0 };
  for (const p of props) { const o = posProp(p.id); if (o) cont[o.pos] = (cont[o.pos] || 0) + 1; }
  const semPos = props.length - cont.favoravel - cont.contraria - cont.indiferente;
  const naPauta = new Set(sess.flatMap(x => x.itens.map(i => i.chave))), naPautaSem = [...naPauta].filter(k => !posProp(k)).length;
  const meses = D.serie.slice(-24), maxM = Math.max(1, ...meses.map(m => Math.max(m.v, m.d)));
  const partidos = D.partidos.filter(p => p.sigla && p.alinh != null && p.n >= (D.casa === 'senado' ? 1 : 3)).sort((a, b) => b.alinh - a.alinh);
  const porUF = {}; for (const d of ativos) if (d.alinh != null) { const o = porUF[d.uf] ||= [0, 0]; o[0] += d.alinh; o[1]++; }
  const temas = D.meta.taxonomia.map(t => { const vs = V.filter(v => v.temas.includes(t) && v.fpaVenceu != null); return { t, n: vs.length, p: vs.length ? Math.round(100 * vs.filter(v => v.fpaVenceu).length / vs.length) : null }; }).filter(x => x.n >= 2).sort((a, b) => b.p - a.p);
  const corA = a => (a >= 65 ? '#2F8F5B' : a <= 35 ? '#A8323E' : '#A3A690');
  const W = 640, H = 200, mid = 100, bw = meses.length ? Math.min(22, (W - 40) / meses.length - 4) : 10;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const barras = meses.map((m, i) => { const x = 30 + i * ((W - 40) / Math.max(1, meses.length)); const hv = (mid - 16) * m.v / maxM, hd = (mid - 16) * m.d / maxM; const rot = `${MES[+m.mes.slice(5) - 1]}/${m.mes.slice(2, 4)}`;
    return `<g data-tip="${rot}: ${m.v} vitórias, ${m.d} derrotas"><rect x="${x - 2}" y="6" width="${bw + 4}" height="${H - 30}" fill="transparent"/><rect x="${x}" y="${mid - hv}" width="${bw}" height="${hv}" rx="3" fill="#2F8F5B"/><rect x="${x}" y="${mid + 2}" width="${bw}" height="${hd}" rx="3" fill="#A8323E"/>${i % 3 === 0 ? `<text x="${x + bw / 2}" y="${H - 6}" font-size="11" fill="#6E7A72" text-anchor="middle">${rot}</text>` : ''}</g>`; }).join('');
  const TILES = { RR: [1, 0], AP: [3, 0], AM: [1, 1], PA: [2, 1], MA: [3, 1], CE: [4, 1], RN: [5, 1], AC: [0, 2], RO: [1, 2], MT: [2, 2], TO: [3, 2], PI: [4, 2], PB: [5, 2], MS: [1, 3], GO: [2, 3], DF: [3, 3], BA: [4, 3], PE: [5, 3], PR: [1, 4], SP: [2, 4], MG: [3, 4], ES: [4, 4], AL: [5, 4], SC: [1, 5], RJ: [3, 5], SE: [5, 5], RS: [1, 6] };
  const RAMPA = ['#EDF2EA', '#C6DDCB', '#8FC3A1', '#4E9A6D', '#1F6B45'];
  const tiles = Object.entries(TILES).map(([uf, [c, r]]) => { const o = porUF[uf], m = o ? Math.round(o[0] / o[1]) : null; const k = m == null ? -1 : Math.min(4, Math.floor(m / 20));
    return `<a href="#/deputados?uf=${uf}" style="grid-column:${c + 1};grid-row:${r + 1};background:${k < 0 ? '#F3F4EE' : RAMPA[k]};color:${k >= 3 ? '#fff' : '#17261F'}" data-tip="${uf}: alinhamento médio ${m ?? 'sem dados'}${o ? ` · ${o[1]} ${T.pluralMin}` : ''}">${uf}<small>${m ?? '–'}</small></a>`; }).join('');
  $view.innerHTML = `
<section class="radar">
<div>
<div class="contexto">${T.nome}, votações nominais do agro de ${D.meta.anos[0]} a ${D.meta.anos.at(-1)}</div>
<p class="manchete"><span class="nfav">${firmes}</span> ${T.pluralMin} votam com a FPA em pelo menos 2 de cada 3 votações${D.casa === 'camara' || D.casa === 'senado' ? `, ${Math.abs(folga)} ${folga >= 0 ? 'acima' : 'abaixo'} da maioria absoluta` : ''}.</p>
<div class="fatos">
<div class="fato"><b>${com.length ? Math.round(100 * vit / com.length) + '%' : '–'}</b><span>das votações do agro vencidas pela FPA (${vit} de ${com.length})</span></div>
<div class="fato"><b>${meio}</b><span>${T.pluralMin} no meio do caminho, entre 35 e 65</span></div>
<div class="fato"><b>${membros.length}</b><span>membros da FPA em exercício${D.meta.fpa ? '' : ' (lista pendente)'}</span></div>
</div>
<div class="legend" style="margin-top:18px"><span><i style="background:#2F8F5B"></i>Alinhado (65 ou mais)</span><span><i style="background:#C9CBBB"></i>Entre 35 e 65</span><span><i style="background:#A8323E"></i>Contrário (35 ou menos)</span></div>
</div>
<div>${hemiciclo(seats, `Alinhamento ao agro de cada ${T.singMin}`)}<div class="sub" style="text-align:center;margin:0 auto">Cada ponto é um ${T.singMin}, do menos ao mais alinhado. Clique para abrir o perfil.</div></div>
</section>

<section>
<div class="pnl-h" style="margin-bottom:10px"><div><h2>Próximas sessões</h2><div class="sub">${sess.length ? `${naPauta.size} proposições em pauta, ${naPautaSem} ainda sem posição da FPA` : 'Nenhuma sessão com pauta publicada para as próximas semanas'}</div></div><a class="btn peq" href="#/pauta">Abrir pauta</a></div>
<div class="sessoes">${sess.map(x => { const d = new Date(x.data + 'T12:00:00'); const sem = x.itens.filter(i => !posProp(i.chave)).length;
  return `<a class="sessao" href="#/pauta/${encodeURIComponent(x.id)}"><div><div class="dia">${String(d.getDate()).padStart(2, '0')}</div><div class="mes">${MES[d.getMonth()]}${x.hora ? ', ' + x.hora : ''}</div></div><div><div style="font-weight:600">${esc(x.orgao === 'PLEN' ? 'Plenário' : x.orgao)}</div><div class="muted" style="font-size:13px">${x.itens.length} ${x.itens.length === 1 ? 'item' : 'itens'}${sem ? `, <b style="color:var(--con-d)">${sem} sem posição</b>` : ', todos com posição'}</div></div></a>`; }).join('') || '<div class="pnl empty" style="flex:1">Cadastre uma sessão na aba Pauta quando a ordem do dia for divulgada.</div>'}</div>
</section>

<div class="cols">
<section class="pnl c2"><div class="pnl-h"><div><h2>Vitórias e derrotas por mês</h2><div class="sub">Votações do agro com posição da FPA. Para cima, vitórias; para baixo, derrotas.</div></div><div class="legend"><span><i style="background:#2F8F5B"></i>Vitórias</span><span><i style="background:#A8323E"></i>Derrotas</span></div></div>
${meses.length ? `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Vitórias e derrotas da FPA por mês" style="width:100%;height:auto;margin-top:10px;font-family:IBM Plex Sans,sans-serif"><line x1="24" x2="${W - 6}" y1="${mid + 1}" y2="${mid + 1}" stroke="#4E5B53"/>${barras}</svg>` : '<div class="empty">Sem votações com resultado conhecido.</div>'}</section>
<section class="pnl c1"><div class="pnl-h"><div><h2>Posições da FPA</h2><div class="sub">${props.length} proposições acompanhadas</div></div><a class="btn peq" href="#/proposicoes?f=sem">Definir posições</a></div>
<div class="resumo-pos" style="margin:18px 0 12px">${[['favoravel', '#2F8F5B'], ['contraria', '#A8323E'], ['indiferente', '#8C8F7A']].map(([k, c]) => cont[k] ? `<span style="flex:${cont[k]};background:${c}" data-tip="${POS.POS_TXT[k]}: ${cont[k]}"></span>` : '').join('')}${semPos ? `<span style="flex:${semPos};background:#E7E9DE" data-tip="Sem posição: ${semPos}"></span>` : ''}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${[['Favorável', cont.favoravel, '#2F8F5B', 'favoravel'], ['Contrária', cont.contraria, '#A8323E', 'contraria'], ['Indiferente', cont.indiferente, '#8C8F7A', 'indiferente'], ['Sem posição', semPos, '#C9CBBB', 'sem']].map(([t, n, c, f]) => `<a href="#/proposicoes?f=${f}" style="text-decoration:none;color:var(--tinta);border-left:4px solid ${c};padding:4px 10px"><b class="num" style="font-size:24px">${n}</b><div class="muted" style="font-size:12.5px">${t}</div></a>`).join('')}</div>
${naPautaSem ? `<p class="aviso" style="margin:14px 0 0">${naPautaSem} ${naPautaSem === 1 ? 'proposição na pauta está' : 'proposições na pauta estão'} sem posição.</p>` : ''}</section>
</div>

<div class="cols">
<section class="pnl c1"><div class="pnl-h"><div><h2>Partidos</h2><div class="sub">Alinhamento médio ao agro. Clique para ver os ${T.pluralMin}.</div></div></div>
<div style="margin-top:12px">${partidos.map(p => `<a class="hbar" href="#/deputados?partido=${encodeURIComponent(p.sigla)}" data-tip="${esc(p.sigla)}: ${p.n} ${T.pluralMin}, ${p.fpa} na FPA, governismo ${pctTxt(p.gov)}"><b>${esc(p.sigla)}</b><span class="trilho"><span style="width:${p.alinh}%;background:${corA(p.alinh)}"></span></span><span class="num" style="text-align:right">${p.alinh}</span></a>`).join('')}</div></section>
<section class="pnl c1"><div class="pnl-h"><div><h2>Mapa por estado</h2><div class="sub">Alinhamento médio da bancada de cada UF. Clique para filtrar.</div></div></div>
<div style="display:flex;gap:20px;align-items:flex-end;flex-wrap:wrap;margin-top:14px"><div class="tiles">${tiles}</div>
<div class="legend" style="flex-direction:column;gap:6px">${RAMPA.map((c, i) => `<span><i style="background:${c};border:1px solid #D9DCCD"></i>${i * 20} a ${i * 20 + 20}</span>`).reverse().join('')}</div></div></section>
<section class="pnl c1"><div class="pnl-h"><div><h2>Onde a FPA ganha</h2><div class="sub">Taxa de vitória por tema do agro</div></div></div>
<div style="margin-top:12px">${temas.map(x => `<a class="hbar" style="grid-template-columns:150px 1fr 40px" href="#/votacoes?tema=${encodeURIComponent(x.t)}" data-tip="${esc(x.t)}: ${x.p}% de vitórias em ${x.n} votações"><span style="font-size:13px">${esc(x.t)}</span><span class="trilho"><span style="width:${x.p}%;background:${corA(x.p)}"></span></span><span class="num" style="text-align:right">${x.p}%</span></a>`).join('') || '<div class="empty">Sem dados</div>'}</div></section>
</div>`;
}

// ---------- VOTAÇÕES ----------
function vVotacoes() {
  const p = params();
  const anos = [...new Set(D.votacoes.map(v => v.data.slice(0, 4)))].sort().reverse();
  const st = { ano: p.get('ano') || '', tema: p.get('tema') || '', tipo: '', res: '', q: '' };
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${fmt(D.votacoes.length)} votações nominais identificadas como do agro</div><h1>Votações do agro</h1></div><button class="btn" id="exp">Exportar CSV</button></div>
<div class="filters card">
<label class="field">Ano<select id="fAno"><option value="">Todos</option>${opts(anos, st.ano)}</select></label>
<label class="field">Tema<select id="fTema"><option value="">Todos</option>${opts(D.meta.taxonomia.concat('Outros temas do agro'), st.tema)}</select></label>
<label class="field">Tipo<select id="fTipo"><option value="">Todos</option>${opts([['merito', 'Mérito'], ['destaque', 'Destaque'], ['procedimento', 'Procedimento']])}</select></label>
<label class="field">Resultado para a FPA<select id="fRes"><option value="">Todos</option>${opts([['v', 'Vitória'], ['d', 'Derrota'], ['s', 'Sem posição FPA']])}</select></label>
<label class="field" style="flex:1 1 220px">Buscar<input type="search" id="fQ" placeholder="Número, ementa ou descrição"></label>
</div>
<section class="card flush"><div id="tV"></div></section>`;
  const filtrar = () => D.votacoes.filter(v => (!st.ano || v.data.startsWith(st.ano)) && (!st.tema || v.temas.includes(st.tema)) && (!st.tipo || v.tipo === st.tipo)
    && (!st.res || (st.res === 'v' ? v.fpaVenceu === true : st.res === 'd' ? v.fpaVenceu === false : !v.pos))
    && (!st.q || norm(rotProp(v) + ' ' + (v.prop?.ementa || '') + ' ' + v.descricao).includes(norm(st.q))));
  const desenhar = () => tabela(document.getElementById('tV'), {
    linhas: filtrar(), ordem: 0, clique: v => location.hash = '#/votacao/' + v.id, colunas: [
      { t: 'Data', v: v => v.data, h: v => dataBR(v.data), w: '9%' },
      { t: 'Proposição', v: v => rotProp(v), h: v => `<div style="font-weight:600">${esc(rotProp(v))}</div><div class="muted" style="font-size:13px">${esc((v.prop?.ementa || '').slice(0, 120))}</div>`, w: '30%' },
      { t: 'Votação', h: v => `<span style="font-size:13px">${esc(v.descricao.slice(0, 110))}</span>`, w: '24%' },
      { t: 'Tema', v: v => v.temas[0], h: v => esc(v.temas.join(', ')) },
      { t: 'Placar', v: v => v.placar.S, h: v => `<span class="num">${v.placar.S} × ${v.placar.N + v.placar.O}</span>` },
      { t: 'FPA', h: chipPos }, { t: 'Resultado', v: v => v.fpaVenceu == null ? null : +v.fpaVenceu, h: chipRes }]
  });
  const bind = (id, k, ev = 'change') => document.getElementById(id).addEventListener(ev, e => { st[k] = e.target.value; desenhar(); });
  bind('fAno', 'ano'); bind('fTema', 'tema'); bind('fTipo', 'tipo'); bind('fRes', 'res'); bind('fQ', 'q', 'input');
  document.getElementById('exp').onclick = () => baixarCSV('votacoes-agro.csv', [
    { titulo: 'id', valor: 'id' }, { titulo: 'data', valor: 'data' }, { titulo: 'proposicao', valor: rotProp }, { titulo: 'ementa', valor: v => v.prop?.ementa }, { titulo: 'descricao', valor: 'descricao' },
    { titulo: 'temas', valor: v => v.temas.join(', ') }, { titulo: 'tipo', valor: 'tipo' }, { titulo: 'sim', valor: v => v.placar.S }, { titulo: 'nao', valor: v => v.placar.N }, { titulo: 'obstrucao', valor: v => v.placar.O },
    { titulo: 'posicao_fpa', valor: 'pos' }, { titulo: 'fonte_posicao', valor: 'posFonte' }, { titulo: 'fpa_venceu', valor: 'fpaVenceu' }], filtrar());
  desenhar();
}

// ---------- VOTAÇÃO (detalhe) ----------
function vVotacao(id) {
  const v = D.votacoes.find(x => x.id === id);
  if (!v) { $view.innerHTML = '<div class="card empty">Votação não encontrada.</div>'; return; }
  const ordemP = new Map(D.partidos.map(p => [p.sigla, p.alinh ?? 50]));
  const votantes = D.deputados.map(d => ({ d, c: D.votoDe(v.id, d.id) })).filter(x => x.c !== '-');
  const lado = c => (c === 'S' ? 'S' : c === 'N' || c === 'O' ? 'N' : null);
  const cor = c => { const l = lado(c); if (!l) return '#B8C2BC'; if (!v.pos) return l === 'S' ? '#2F6FB0' : '#D9822B'; return l === v.pos ? '#1E7A46' : '#B42318'; };
  const seats = votantes.sort((a, b) => (ordemP.get(a.d.partido) ?? 50) - (ordemP.get(b.d.partido) ?? 50) || (cor(a.c) > cor(b.c) ? 1 : -1))
    .map(x => ({ cor: cor(x.c), titulo: `${x.d.nome} (${x.d.partido}-${x.d.uf}): ${VOTO_TXT[x.c]}` }));
  const porP = {};
  for (const x of votantes) { const o = porP[x.d.partido] || (porP[x.d.partido] = { sigla: x.d.partido, S: 0, N: 0, O: 0, A: 0, com: 0, val: 0 }); if (o[x.c] != null) o[x.c]++; if (v.pos && lado(x.c)) { o.val++; if (lado(x.c) === v.pos) o.com++; } }
  const linhasP = Object.values(porP).map(o => ({ ...o, ori: v.orient[o.sigla] || null, pct: o.val ? Math.round(100 * o.com / o.val) : null }));
  const diverg = v.pos ? votantes.filter(x => x.d.fpa && lado(x.c) && lado(x.c) !== v.pos) : [];
  const legenda = v.pos ? '<span><i style="background:#1E7A46"></i>Votou com a FPA</span><span><i style="background:#B42318"></i>Votou contra a FPA</span><span><i style="background:#B8C2BC"></i>Abstenção ou Art. 17</span>'
    : '<span><i style="background:#2F6FB0"></i>Sim</span><span><i style="background:#D9822B"></i>Não ou obstrução</span><span><i style="background:#B8C2BC"></i>Outros</span>';
  const oriTxt = c => c ? `<span class="chip ${c === 'S' ? (v.pos === 'S' ? 'g' : v.pos ? 'rd' : 'n') : c === 'N' || c === 'O' ? (v.pos === 'N' ? 'g' : v.pos ? 'rd' : 'n') : 'n'}">${VOTO_TXT[c]}</span>` : '–';
  $view.innerHTML = `
<div><a href="#/votacoes" style="font-size:13px;text-decoration:none">← Votações do agro</a>
<div class="head" style="margin-top:8px"><div><div class="eyebrow">${dataBR(v.data)} · ${esc(v.orgao)} · ${esc(v.temas.join(', '))} · ${esc(v.tipo)}</div><h1>${esc(rotProp(v))}</h1>
<div class="sub" style="max-width:820px;font-size:14px">${esc(v.prop?.ementa || '')}</div><div class="sub" style="max-width:820px">${esc(v.descricao)}</div></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="exp">Exportar votos</button>${v.prop?.id ? `<a class="btn" target="_blank" rel="noopener" href="${D.casa === 'senado' ? 'https://www25.senado.leg.br/web/atividade/materias/-/materia/' : 'https://www.camara.leg.br/proposicoesWeb/fichadetramitacao?idProposicao='}${encodeURIComponent(v.prop.id)}">Ficha no ${D.casa === 'senado' ? 'Senado' : 'site da Câmara'}</a>` : ''}<span class="chip n" style="align-self:center">código ${esc(v.id)}</span></div></div></div>
<div class="grid-kpi">
<div class="card kpi"><div class="l">Sim</div><div class="v">${v.placar.S}</div></div>
<div class="card kpi"><div class="l">Não + obstrução</div><div class="v">${v.placar.N + v.placar.O}</div></div>
<div class="card kpi"><div class="l">Posição FPA</div><div class="v" style="font-size:24px;margin-top:12px">${chipPos(v)}</div><div class="s">Núcleo da FPA: ${v.nucleoSim ?? 0} Sim, ${v.nucleoNao ?? 0} Não · membros: ${v.fpaSim} Sim, ${v.fpaNao} Não</div></div>
<div class="card kpi"><div class="l">Posição da FPA nesta votação</div><div style="margin-top:10px">${posSeg('votacao', v.id, D.pos?.votacoes?.[v.id]?.pos, {}, [['S', 'Sim', 'fav'], ['N', 'Não', 'con'], ['indiferente', 'Indiferente', 'ind']])}${quem(D.pos?.votacoes?.[v.id])}</div><div class="s">Vale na próxima atualização dos índices</div></div>
<div class="card kpi"><div class="l">Resultado para a FPA</div><div class="v" style="font-size:24px;margin-top:12px">${chipRes(v)}</div></div>
</div>
<div class="cols">
<section class="card c2"><h2>Mapa de votos</h2><div class="sub">Partidos ordenados do menos ao mais alinhado ao agro; passe o mouse para ver o nome</div>${hemiciclo(seats, `Votos por ${D.T.singMin}`)}<div class="legend">${legenda}</div></section>
<section class="card c1"><h2>Orientações</h2><div style="margin-top:8px">${Object.entries(v.orient).sort((a, b) => (norm(a[0]).startsWith('gov') ? -1 : 0) - (norm(b[0]).startsWith('gov') ? -1 : 0)).map(([b, c]) => `<div class="list-row"><span style="font-weight:${norm(b).startsWith('gov') ? 700 : 500}">${esc(b)}</span>${oriTxt(c)}</div>`).join('') || '<div class="empty">Sem orientações registradas</div>'}</div></section>
</div>
<section class="card flush"><div class="card-h"><h2>Votos por partido</h2></div><div id="tP"></div></section>
<section class="card flush"><div class="card-h"><div><h2>Membros da FPA que votaram contra a posição da frente</h2><div class="sub">${diverg.length} ${D.T.pluralMin}</div></div></div><div id="tD"></div></section>`;
  tabela(document.getElementById('tP'), { linhas: linhasP, ordem: 1, colunas: [
    { t: 'Partido', v: o => o.sigla, h: o => `<span style="font-weight:600">${esc(o.sigla)}</span>` }, { t: 'Sim', v: o => o.S, h: o => o.S, cls: 'r' }, { t: 'Não', v: o => o.N, h: o => o.N, cls: 'r' },
    { t: 'Obstrução', v: o => o.O, h: o => o.O, cls: 'r' }, { t: 'Abstenção', v: o => o.A, h: o => o.A, cls: 'r' }, { t: 'Orientação', h: o => oriTxt(o.ori) },
    { t: 'Com a FPA', v: o => o.pct, h: o => o.pct == null ? '–' : `<div style="display:flex;align-items:center;gap:8px"><div class="bar" style="flex:1"><span style="width:${o.pct}%"></span></div><span class="num">${o.pct}%</span></div>` }] });
  tabela(document.getElementById('tD'), { linhas: diverg, limite: 100, vazio: v.pos ? 'Nenhum membro divergiu.' : 'Sem posição FPA definida para esta votação.', colunas: [
    { t: D.T.sing, v: x => x.d.nome, h: x => linkDep(x.d) }, { t: 'Voto', h: x => VOTO_TXT[x.c] }, { t: 'Orientação do partido', h: x => oriTxt(v.orient[x.d.partido]) }, { t: 'Alinhamento geral', v: x => x.d.alinh, h: x => chipAlinh(x.d.alinh) }] });
  ligarPosicoes(document.getElementById('view'));
  document.getElementById('exp').onclick = () => baixarCSV(`votos-${v.id}.csv`, [
    { titulo: D.T.singMin, valor: x => x.d.nome }, { titulo: 'partido', valor: x => x.d.partido }, { titulo: 'uf', valor: x => x.d.uf }, { titulo: 'voto', valor: x => VOTO_TXT[x.c] },
    { titulo: 'membro_fpa', valor: x => (x.d.fpa ? 'sim' : 'não') }, { titulo: 'com_a_fpa', valor: x => (v.pos && lado(x.c) ? (lado(x.c) === v.pos ? 'sim' : 'não') : '') }], votantes);
}

// ---------- PARTIDOS ----------
function vPartidos() {
  const P = D.partidos.filter(p => p.sigla);
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${D.T.plural} em exercício, por partido atual · ${D.T.nome}</div><h1>Partidos</h1></div><button class="btn" id="exp">Exportar CSV</button></div>
<div class="cols">
<section class="card c3"><div class="pnl-h"><div><h2>Governismo × alinhamento ao agro</h2><div class="sub">Cada círculo é um partido, do tamanho da bancada; o eixo se ajusta aos dados. Acima e à direita das linhas tracejadas estão os partidos que seguem o governo e ainda assim votam com o agro. Clique para ver os ${D.T.pluralMin}.</div></div>
<div class="legend"><span><i style="background:#2F8F5B;border-radius:50%"></i>Alinhado (65 ou mais)</span><span><i style="background:#A3A690;border-radius:50%"></i>Entre 35 e 65</span><span><i style="background:#A8323E;border-radius:50%"></i>Contrário</span></div></div>
${dispersaoPartidos(P.filter(p => p.gov != null && p.alinh != null).map(p => ({ x: p.gov, y: p.alinh, n: p.n, rotulo: p.sigla, href: '#/deputados?partido=' + encodeURIComponent(p.sigla), cor: p.alinh >= 65 ? '#2F8F5B' : p.alinh <= 35 ? '#A8323E' : '#8C8F7A', titulo: `${p.sigla}: ${p.n} ${D.T.pluralMin}, alinhamento ${p.alinh}, governismo ${p.gov}%, ${p.fpa} na FPA` })), { eixoX: 'Governismo geral (% de votos com a orientação do governo)', eixoY: 'Alinhamento ao agro' })}
</section>
<section class="card c1 prose"><h2>Como ler</h2><ul style="padding-left:18px;font-size:14px">
<li><b>Alinhamento:</b> média dos ${D.T.pluralMin} do partido; percentual de votos iguais à posição da FPA.</li>
<li><b>Governismo geral:</b> todas as votações nominais em que o governo orientou Sim ou Não; <b>no agro:</b> só as votações do agro.</li>
<li><b>Coesão:</b> índice de Rice nas votações do agro; 100 = bancada vota unida.</li>
<li><b>Votos negociáveis:</b> ${D.T.pluralMin} que votaram com o agro em pelo menos metade das vezes em que o próprio partido orientou contra.</li></ul></section>
</div>
<section class="card flush"><div id="tP"></div></section>`;
  const cols = [
    { t: 'Partido', v: p => p.sigla, h: p => `<a href="#/deputados?partido=${encodeURIComponent(p.sigla)}" style="font-weight:600;text-decoration:none">${esc(p.sigla)}</a>` },
    { t: 'Bancada', v: p => p.n, h: p => p.n, cls: 'r' },
    { t: 'Alinhamento agro', v: p => p.alinh, h: p => p.alinh == null ? '–' : `<div style="display:flex;align-items:center;gap:8px"><div class="bar" style="flex:1"><span style="width:${p.alinh}%"></span></div><span class="num">${p.alinh}</span></div>`, w: '22%' },
    { t: 'Coesão', v: p => p.coesao, h: p => fmt(p.coesao), cls: 'r' }, { t: 'Governismo geral', v: p => p.gov, h: p => pctTxt(p.gov), cls: 'r' }, { t: 'Governismo no agro', v: p => p.govAgro, h: p => pctTxt(p.govAgro), cls: 'r' },
    { t: 'Segue Oposição', v: p => p.opos, h: p => pctTxt(p.opos), cls: 'r' }, { t: 'Segue Maioria', v: p => p.mai, h: p => pctTxt(p.mai), cls: 'r' }, { t: 'Segue Minoria', v: p => p.min, h: p => pctTxt(p.min), cls: 'r' }, { t: 'Fidelidade', v: p => p.fid, h: p => pctTxt(p.fid), cls: 'r' },
    { t: 'Votos negociáveis', v: p => p.negociaveis, h: p => (p.negociaveis ? `<span class="chip g">${p.negociaveis}</span>` : '0'), cls: 'r' },
    { t: 'Membros FPA', v: p => p.fpa, h: p => `${p.fpa} <span class="muted">(${p.n ? Math.round(100 * p.fpa / p.n) : 0}%)</span>`, cls: 'r' }];
  tabela(document.getElementById('tP'), { linhas: P, ordem: 2, colunas: cols });
  document.getElementById('exp').onclick = () => baixarCSV('partidos.csv', [{ titulo: 'partido', valor: 'sigla' }, { titulo: 'bancada', valor: 'n' }, { titulo: 'alinhamento', valor: 'alinh' }, { titulo: 'coesao', valor: 'coesao' }, { titulo: 'governismo_geral', valor: 'gov' }, { titulo: 'governismo_agro', valor: 'govAgro' }, { titulo: 'negociaveis', valor: 'negociaveis' }, { titulo: 'membros_fpa', valor: 'fpa' }], P);
}

// ---------- DEPUTADOS ----------
function vDeputados() {
  const p = params();
  const st = { partido: p.get('partido') || '', uf: p.get('uf') || '', f: p.get('f') || '', q: '', cat: '', fala: p.get('fala') || '' };
  const partidos = [...new Set(D.emExercicio.map(d => d.partido))].filter(Boolean).sort();
  const ufs = [...new Set(D.emExercicio.map(d => d.uf))].filter(Boolean).sort();
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${fmt(D.emExercicio.length)} ${D.T.pluralMin} em exercício · ${D.T.nome} · % de votos iguais a cada orientação</div><h1>${D.T.plural}</h1></div><button class="btn" id="exp">Exportar CSV</button></div>
<div class="filters card">
<label class="field" style="flex:1 1 200px">Buscar<input type="search" id="fQ" placeholder="Nome do ${D.T.singMin}"></label>
<label class="field">Partido<select id="fP"><option value="">Todos</option>${opts(partidos, st.partido)}</select></label>
<label class="field">UF<select id="fU"><option value="">Todas</option>${opts(ufs, st.uf)}</select></label>
<label class="field">Grupo<select id="fF"><option value="">Todos</option>${opts([['membros', 'Membros da FPA'], ['nao', 'Não membros'], ['denome', 'Membros que votam contra (alinh. < 50)'], ['aliados', 'Aliados fora da FPA (alinh. ≥ 80)'], ['negociaveis', 'Votos negociáveis']], st.f)}</select></label>
<label class="field">Quem mais fala sobre<select id="fS"><option value="">Escolha um tema</option>${opts([...Object.keys(D.meta.lexico?.agro || {}), ...Object.keys(D.meta.lexico?.categorias || {})], st.fala)}</select></label>
<label class="field">Fidelidades no tema<select id="fC"><option value="">Todas as votações</option>${opts(D.meta.categorias || [])}</select></label>
</div>
<section class="card flush"><div id="tD"></div></section>`;
  const val = (d, k) => (st.cat ? d.fontesCat?.[k]?.[st.cat]?.[0] : d.fontes?.[k]?.[0]) ?? null;
  const nOf = (d, k) => (st.cat ? d.fontesCat?.[k]?.[st.cat]?.[1] : d.fontes?.[k]?.[1]) ?? null;
  const filtrar = () => D.emExercicio.filter(d => (!st.partido || d.partido === st.partido) && (!st.uf || d.uf === st.uf) && (!st.q || norm(d.nome).includes(norm(st.q)))
    && (!st.f || (st.f === 'membros' ? d.fpa : st.f === 'nao' ? !d.fpa : st.f === 'denome' ? d.fpa && d.alinh != null && d.n >= 10 && d.alinh < 50 : st.f === 'aliados' ? !d.fpa && d.alinh != null && d.n >= 10 && d.alinh >= 80 : d.negociavel)));
  const colF = k => ({ t: FONTE_NOME[k], v: d => val(d, k), h: d => { const v = val(d, k); return `<span class="chip" style="${calor(v)}" title="${nOf(d, k) ?? 0} votações">${v ?? '–'}</span>`; }, cls: 'r' });
  const colFala = { t: `Falas sobre ${st.fala}`, v: d => d.falas?.temas?.[st.fala] ?? 0, h: d => { const n = d.falas?.temas?.[st.fala] || 0, tot = d.falas?.n || 0; return `<b class="num" style="font-size:16px">${n}</b> <span class="muted" style="font-size:12px">de ${tot} discursos${tot ? ` (${Math.round(100 * n / tot)}%)` : ''}</span>`; } };
  const desenhar = () => tabela(document.getElementById('tD'), {
    linhas: filtrar(), ordem: 2, clique: d => location.hash = '#/deputado/' + d.id, colunas: [
      { t: D.T.sing, v: d => d.nome, h: linkDep, w: '24%' }, { t: 'FPA', v: d => (d.fpa ? 1 : 0), h: d => (d.fpa ? '<span class="chip g">Membro</span>' : '<span class="chip n">Não</span>') }, ...(st.fala ? [colFala] : []),
      { t: 'Alinhamento agro', v: d => d.alinh, h: d => chipAlinh(d.alinh) }, colF('GOV'), colF('OPOS'), colF('MAI'), colF('MIN'), colF('PART'),
      { t: 'Presença', v: d => d.presGeral, h: d => pctTxt(d.presGeral), cls: 'r' }, { t: 'Autoridade', v: d => calcAutoridade().get(d.id)?.total ?? null, h: d => chipAut(calcAutoridade().get(d.id)?.total) }]
  });
  const bind = (id, k, ev = 'change') => document.getElementById(id).addEventListener(ev, e => { st[k] = e.target.value; desenhar(); });
  bind('fQ', 'q', 'input'); bind('fP', 'partido'); bind('fU', 'uf'); bind('fF', 'f'); bind('fC', 'cat'); bind('fS', 'fala');
  document.getElementById('exp').onclick = () => baixarCSV(`${D.T.pluralMin}${st.cat ? '-' + norm(st.cat).replace(/\W+/g, '-') : ''}.csv`, [{ titulo: 'id', valor: 'id' }, { titulo: 'nome', valor: 'nome' }, { titulo: 'partido', valor: 'partido' }, { titulo: 'uf', valor: 'uf' }, { titulo: 'fpa', valor: d => d.fpa || '' },
    { titulo: 'alinhamento_agro', valor: 'alinh' }, ...FONTES.map(k => ({ titulo: 'fidelidade_' + norm(FONTE_NOME[k]), valor: d => val(d, k) })), { titulo: 'governismo_agro', valor: 'govAgro' }, { titulo: 'presenca', valor: 'presGeral' }, { titulo: 'negociavel', valor: d => (d.negociavel ? 'sim' : 'não') }], filtrar());
  desenhar();
}

// ---------- ÍNDICE DE AUTORIDADE ----------
// Nota de 0 a 100 do poder de um parlamentar de fazer avançar propostas e reunir votos.
// Cada métrica vira percentil dentro da Casa (comparação com os colegas), e as dimensões são combinadas pelos pesos do config.
const DIM_AUT = [
  ['avanco', 'Avanço de propostas', 'Propostas e relatorias aprovadas e quanto do que pega anda, sem ficar parado'],
  ['votos', 'Força de voto e alcance', 'Votos na eleição, seguidores, votos no lado vencedor e colegas que votam junto'],
  ['cargos', 'Cargos e liderança', 'Mesa, lideranças, presidências de comissão e da frente, atuais e anteriores'],
  ['experiencia', 'Experiência', 'Tempo de casa e presença nas votações']];
function calcAutoridade() {
  const ref = D.pos?.metricas || null;
  if (D._autC && D._autRef === ref) return D._autC;
  const L = D.emExercicio.filter(d => d.aut), M = id => D.pos?.metricas?.[id] || {};
  const seg = d => { const m = M(d.id).seguidores; const t = m ? Object.values(m).reduce((s, v) => s + (Number(v) || 0), 0) : 0; return t || null; };
  const votos = d => M(d.id).votos ?? d.aut?.eleicao?.votos ?? null, pctUF = d => d.aut?.eleicao?.pct ?? null;
  const rank = f => { const vs = L.map(f).filter(v => v != null).sort((a, b) => a - b); return v => { if (v == null || vs.length < 3) return null; let lo = 0, eq = 0; for (const x of vs) { if (x < v) lo++; else if (x === v) eq++; } return Math.round(100 * (lo + eq / 2) / vs.length); }; };
  const R = { pa: rank(d => d.aut.propAprov), ra: rank(d => d.aut.relAprov), vo: rank(votos), pu: rank(pctUF), se: rank(seg), px: rank(d => d.aut.puxa), vi: rank(d => d.aut.vitoria) };
  const P = { avanco: 0.3, votos: 0.3, cargos: 0.25, experiencia: 0.15, ...(D.meta.autoridade?.pesos || {}) };
  const media = pares => { const ok = pares.filter(([v]) => v != null); const w = ok.reduce((s, [, p]) => s + p, 0); return w ? Math.round(ok.reduce((s, [v, p]) => s + v * p, 0) / w) : null; };
  const out = new Map();
  for (const d of L) {
    const a = d.aut, conc = a.propAprov + a.relAprov, ef = Math.round(100 * (conc + 1) / (conc + a.propParadas + a.relParadas + 2));
    const eleicao = media([[R.vo(votos(d)), 0.5], [R.pu(pctUF(d)), 0.5]]);
    const sub = {
      avanco: media([[R.pa(a.propAprov), 0.35], [R.ra(a.relAprov), 0.35], [ef, 0.3]]),
      votos: media([[eleicao, 0.35], [R.se(seg(d)), 0.25], [R.vi(a.vitoria), 0.2], [R.px(a.puxa), 0.2]]),
      cargos: Math.min(100, Math.round(a.cargos.reduce((s, c) => s + (c.atual ? c.peso : c.peso / 2), 0))),
      experiencia: a.anosCasa != null ? Math.round(0.75 * Math.min(100, a.anosCasa / 16 * 100) + 0.25 * (d.presGeral ?? 80)) : null
    };
    out.set(d.id, { total: media(Object.entries(sub).map(([k, v]) => [v, P[k]])), sub, ef, eleicaoR: eleicao, seg: seg(d), votos: votos(d), pctUF: pctUF(d) });
  }
  const ord = [...out.entries()].filter(([, x]) => x.total != null).sort((a, b) => b[1].total - a[1].total);
  ord.forEach(([, x], i) => { x.pos = i + 1; }); D._autN = ord.length;
  D._autC = out; D._autRef = ref; return out;
}
const faixaAut = v => (v == null ? ['sem dados', 'n'] : v >= 70 ? ['autoridade alta', 'g'] : v >= 45 ? ['autoridade média', 'am'] : ['autoridade baixa', 'n']);
const chipAut = v => (v == null ? '<span class="muted">–</span>' : `<span class="chip ${faixaAut(v)[1]}" style="min-width:38px;justify-content:center">${v}</span>`);
function autoridadeHTML(d) {
  const x = calcAutoridade().get(d.id), a = d.aut;
  if (!a || !x) return `<h2>Índice de autoridade</h2><p class="muted">Ainda sem dados. O índice aparece depois da próxima atualização dos dados.</p>`;
  const P = { avanco: 0.3, votos: 0.3, cargos: 0.25, experiencia: 0.15, ...(D.meta.autoridade?.pesos || {}) };
  const m = D.pos?.metricas?.[d.id] || {}, segs = m.seguidores || {};
  const num = (v, s = '') => (v == null ? '–' : fmt(v) + s);
  const kpi = (l, v, s) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  const desde = a.legislaturaInicial ? `desde a ${a.legislaturaInicial}ª legislatura (${1987 + 4 * (a.legislaturaInicial - 48)})` : '';
  const dias = D.meta.autoridade?.diasParada || 180, ano0 = D.meta.autoridade?.anoInicial || 2019;
  return `<div class="card-h" style="padding:0"><div><h2>Índice de autoridade</h2><div class="sub">Poder de fazer propostas avançarem e de reunir votos, comparado com os outros ${D.T.pluralMin} da ${D.T.curto}</div></div>${POS.logado() ? '<button class="btn peq" id="btnMet">Informar seguidores e votos</button>' : ''}</div>
<div class="aut">
<div class="aut-nota"><div class="aut-n" style="color:${x.total >= 70 ? 'var(--fav-d,#1E7A46)' : 'var(--tinta,#13201A)'}">${x.total ?? '–'}</div><div class="aut-r">${x.pos ? `${x.pos}º de ${D._autN}` : ''}</div><span class="chip ${faixaAut(x.total)[1]}">${faixaAut(x.total)[0]}</span></div>
<div class="aut-dims">${DIM_AUT.map(([k, t, s]) => `<div><div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><b>${t}</b><span class="num">${x.sub[k] ?? '–'} <span class="muted" style="font-size:12px">peso ${Math.round(100 * P[k])}%</span></span></div><div class="bar" style="margin-top:4px"><span style="width:${x.sub[k] || 0}%;background:var(--mata)"></span></div><div class="sub" style="font-size:12px;margin-top:2px">${s}</div></div>`).join('')}</div></div>
<div class="grid-kpi" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:16px">
${kpi('Propostas aprovadas', num(a.propAprov), `de ${num(a.propTotal)} como autor principal desde ${ano0}`)}
${kpi('Propostas paradas', num(a.propParadas), `sem andamento há mais de ${dias} dias · ${num(a.propTramitando)} andando`)}
${kpi('Relatorias aprovadas', num(a.relAprov), `de ${num(a.relTotal)} relatorias`)}
${kpi('Relatorias paradas', num(a.relParadas), `aproveitamento de ${x.ef}% entre aprovadas e paradas`)}
${kpi('Tempo de casa', a.anosCasa != null ? `${a.anosCasa} ${a.anosCasa === 1 ? 'ano' : 'anos'}` : '–', desde)}
${kpi('Votos na eleição', num(x.votos), m.votos ? 'informado pela equipe' : a.eleicao ? `${a.eleicao.pct != null ? String(a.eleicao.pct).replace('.', ',') + '% dos válidos na UF · ' : ''}${a.eleicao.ano}` : 'não encontrado no TSE')}
${kpi('Seguidores', num(x.seg), Object.keys(segs).length ? Object.entries(segs).map(([k, v]) => `${REDE_NOME[k] || k}: ${fmt(v)}`).join(' · ') : 'informe na edição')}
${kpi('Votos no lado vencedor', a.vitoria != null ? a.vitoria + '%' : '–', `em ${num(a.votosPlenario)} votações nominais`)}
${kpi('Colegas que votam junto', num(a.puxa), 'votam igual em 90% ou mais das votações em comum')}</div>
<h3 style="margin-top:16px">Cargos</h3>${a.cargos.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${a.cargos.map(c => `<span class="chip ${c.atual ? 'g' : 'n'}" title="${esc(c.orgao)}${c.inicio ? ' · desde ' + dataBR(c.inicio) : ''}">${esc(c.titulo)} · ${esc(c.sigla || c.orgao)}${c.atual ? '' : ' (anterior)'}</span>`).join('')}</div>` : '<p class="muted" style="margin:6px 0 0">Nenhum cargo de direção encontrado nas últimas três legislaturas.</p>'}
<form id="fMet" class="pnl" hidden style="margin-top:14px"><h3>Seguidores e votos</h3><div class="sub">Os números informados pela equipe entram no índice na hora. Votos só precisam ser preenchidos se o TSE não trouxer o dado.</div>
<div class="filters" style="margin-top:10px;padding:0;border:0;background:none;box-shadow:none">${['instagram', 'x', 'facebook', 'youtube', 'tiktok'].map(k => `<label class="field" style="flex:1 1 130px">${REDE_NOME[k]}<input type="number" min="0" step="1" name="${k}" value="${segs[k] || ''}"></label>`).join('')}
<label class="field" style="flex:1 1 150px">Votos na eleição<input type="number" min="0" step="1" name="votos" value="${m.votos || ''}"></label></div>
<div style="display:flex;gap:8px;margin-top:10px"><button class="btn pri" type="submit">Salvar</button><button class="btn" type="button" id="fMetX">Cancelar</button></div>${m.autor ? `<div class="quem">${esc(m.autor)}, ${dataBR(m.em)}</div>` : ''}</form>`;
}
function ligarAutoridade(d) {
  const f = document.getElementById('fMet'), b = document.getElementById('btnMet'); if (!f || !b) return;
  b.onclick = () => { f.hidden = !f.hidden; };
  document.getElementById('fMetX').onclick = () => { f.hidden = true; };
  f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f);
    const seguidores = Object.fromEntries(['instagram', 'x', 'facebook', 'youtube', 'tiktok'].map(k => [k, Number(fd.get(k)) || 0]));
    try { D.pos = await POS.salvar(D.casa, { tipo: 'metrica', chave: String(d.id), seguidores, votos: Number(fd.get('votos')) || 0 }); render(); } catch (er) { alert(er.message); }
  };
}

// ---------- REDES SOCIAIS ----------
const REDE_NOME = { instagram: 'Instagram', x: 'X (Twitter)', facebook: 'Facebook', youtube: 'YouTube', tiktok: 'TikTok' };
const ICONE = { instagram: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>', x: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>', facebook: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 8V6c0-.9.3-1.5 1.6-1.5H17V1.2C16.6 1.1 15.5 1 14.4 1 11.9 1 10.2 2.5 10.2 5.3V8H7.5v3.6h2.7V23H14V11.6h2.8l.4-3.6z"/></svg>', youtube: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15V9l5.8 3z"/></svg>', tiktok: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.5 2h-3.3v13.4a3 3 0 1 1-2.6-3V9.1a6.3 6.3 0 1 0 5.9 6.3V8.7a7.9 7.9 0 0 0 4.5 1.4V6.8a4.6 4.6 0 0 1-4.5-4.8z"/></svg>' };
const redesDo = d => ({ ...(d.redes || {}), ...(D.pos?.redes?.[d.id] || {}) });
const arroba = u => { try { const p = new URL(u).pathname.split('/').filter(Boolean)[0]; return p ? '@' + p.replace(/^@/, '') : null; } catch { return null; } };
function redesHTML(d) {
  const r = Object.entries(redesDo(d)).filter(([, u]) => u);
  return r.length ? `<div class="redes" style="margin-top:10px">${r.map(([k, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${ICONE[k] || ''}${esc(k === 'instagram' || k === 'x' || k === 'tiktok' ? (arroba(u) || REDE_NOME[k]) : REDE_NOME[k] || k)}</a>`).join('')}</div>` : '';
}
function desenharRedes(d) {
  const el = document.getElementById('redesCard'); if (!el) return;
  const posts = D.pos?.posts?.[d.id] || [];
  const lex = D.meta.lexico;
  const anal = contarPalavras(posts.map(p => p.texto || ''), { lexico: lex, soTemas: true, excluir: new Set(d.nome.split(/\s+/).map(w => norm(w))) });
  const tP = Object.fromEntries(anal.temas), tF = d.falas?.temas || {};
  const nP = posts.length || 1, nF = d.falas?.n || 1;
  const temas = [...new Set([...Object.keys(tP), ...Object.keys(tF)])].map(t => ({ t, p: Math.round(100 * (tP[t] || 0) / nP), f: Math.round(100 * (tF[t] || 0) / nF) })).sort((a, b) => (b.p + b.f) - (a.p + a.f)).slice(0, 9);
  const temasPost = p => { const t = norm(p.texto || ''); return [...Object.entries(lex.agro), ...Object.entries(lex.categorias)].filter(([, ks]) => ks.some(k => t.includes(norm(k)))).map(([n]) => n).slice(0, 3); };
  el.innerHTML = `<div class="pnl-h"><div><h2>Redes sociais e publicações</h2><div class="sub">Compara os temas que o ${D.T.singMin} publica com os temas dos discursos no plenário nos últimos 12 meses.</div></div>${redesHTML(d) || '<span class="muted" style="font-size:13px">Nenhum perfil nos dados oficiais</span>'}</div>
<div class="cols" style="margin-top:14px">
<div class="c1"><h3>Temas: publicações × plenário</h3><div class="sub" style="margin-top:2px">% das publicações e % dos discursos que citam cada tema. ${posts.length} publicações registradas, ${d.falas?.n || 0} discursos.</div>
${temas.length ? `<div class="comp" style="margin-top:10px"><span></span><span class="muted" style="font-size:12px">Publicações</span><span class="muted" style="font-size:12px">Discursos</span>${temas.map(x => `<span>${esc(x.t)}</span><span style="display:flex;gap:6px;align-items:center"><span class="trilho" style="flex:1;height:10px"><span style="width:${x.p}%;background:#B7791F"></span></span><span class="num" style="width:34px;text-align:right">${x.p}%</span></span><span style="display:flex;gap:6px;align-items:center"><span class="trilho" style="flex:1;height:10px"><span style="width:${x.f}%;background:var(--mata3)"></span></span><span class="num" style="width:34px;text-align:right">${x.f}%</span></span>`).join('')}</div>` : '<div class="empty">Ainda não há publicações nem discursos com temas acompanhados.</div>'}
${posts.length ? `<h3 style="margin-top:16px">Termos mais usados nas publicações</h3><div class="cloud" style="min-height:120px;margin-top:8px">${nuvem(anal.termos.slice(0, 30))}</div>` : ''}</div>
<div class="c1"><h3>Publicações registradas</h3>
${POS.logado() ? `<form id="fPost" style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
<label class="field">Cole a legenda de uma ou mais publicações (separe cada uma por uma linha em branco)<textarea id="pTexto" style="min-height:110px" required></textarea></label>
<div class="filters"><label class="field">Rede<select id="pRede">${opts(Object.entries(REDE_NOME))}</select></label><label class="field">Data<input type="date" id="pData"></label><label class="field" style="flex:1 1 200px">Link (opcional, para uma publicação)<input type="text" id="pLink" placeholder="https://www.instagram.com/p/..."></label></div>
<div><button class="btn pri peq" type="submit">Registrar publicações</button></div></form>` : `<p class="aviso" style="margin-top:10px">Entre para registrar publicações deste ${D.T.singMin}.</p>`}
<div style="margin-top:10px;max-height:420px;overflow:auto">${posts.slice(0, 40).map(p => `<div class="post"><div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px;color:var(--tinta3)"><span>${esc(REDE_NOME[p.rede] || p.rede)}${p.data ? ', ' + dataBR(p.data) : ''}${p.link ? ` · <a href="${esc(p.link)}" target="_blank" rel="noopener">abrir</a>` : ''}</span>${POS.logado() ? `<button class="btn peq" data-delpost="${esc(p.id)}" style="min-height:26px;padding:0 8px">Remover</button>` : ''}</div><div style="margin-top:4px">${esc((p.texto || '').slice(0, 400))}${(p.texto || '').length > 400 ? '…' : ''}</div><div style="margin-top:6px">${temasPost(p).map(t => `<span class="chip n" style="margin-right:4px">${esc(t)}</span>`).join('')}</div></div>`).join('') || '<div class="empty">Nenhuma publicação registrada.</div>'}</div></div>
</div>`;
  document.getElementById('fPost')?.addEventListener('submit', async e => {
    e.preventDefault();
    const blocos = document.getElementById('pTexto').value.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
    const rede = document.getElementById('pRede').value, data = document.getElementById('pData').value || null, link = blocos.length === 1 ? document.getElementById('pLink').value.trim() || null : null;
    try { D.pos = await POS.salvar(D.casa, { tipo: 'post', chave: String(d.id), itens: blocos.map(texto => ({ texto, rede, data, link })) }); desenharRedes(d); } catch (er) { alert(er.message); }
  });
  el.querySelectorAll('[data-delpost]').forEach(b => b.onclick = async () => { D.pos = await POS.salvar(D.casa, { tipo: 'post', chave: String(d.id), remover: b.dataset.delpost }); desenharRedes(d); });
}

// ---------- PERFIL DO DEPUTADO ----------
function pesosHTML(d) {
  if (!d.w) return '<div class="empty">Sem votos suficientes para estimar.</div>';
  const sg = z => 1 / (1 + Math.exp(-z)), w0 = d.w[0];
  const linhas = FONTES.map((k, i) => { const wk = d.w[i + 1], pS = sg(w0 + wk), pN = sg(w0 - wk); return { k, nome: FONTE_NOME[k], wk, pS, pN, efeito: Math.round(100 * Math.abs(pS - pN)) }; }).sort((a, b) => b.efeito - a.efeito);
  const fortes = linhas.filter(l => l.efeito >= 20 && l.wk > 0).map(l => l.nome), contrarias = linhas.filter(l => l.efeito >= 20 && l.wk < 0).map(l => l.nome), fracas = linhas.filter(l => l.efeito < 10).map(l => l.nome);
  const lista = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' e ' + a.at(-1) : a[0];
  const frase = [fortes.length ? `Segue principalmente ${lista(fortes)}.` : 'Nenhuma orientação pesa muito no voto.', contrarias.length ? `Costuma votar ao contrário de ${lista(contrarias)}.` : '', fracas.length ? `${lista(fracas)} quase não ${fracas.length > 1 ? 'alteram' : 'altera'} o voto.` : ''].filter(Boolean).join(' ');
  const linha = l => `<div style="padding:8px 0;border-bottom:1px solid var(--linha2)" data-tip="Quando ${l.nome} orienta Sim, a chance de votar Sim é ${Math.round(100 * l.pS)}%. Quando orienta Não, é ${Math.round(100 * l.pN)}%.">
<div style="display:flex;justify-content:space-between;font-size:13.5px"><b>${l.nome}</b><span class="${l.efeito >= 20 ? '' : 'muted'}">${l.efeito < 10 ? 'quase não muda' : l.wk < 0 ? `vota ao contrário (${l.efeito} pontos)` : `muda ${l.efeito} pontos`}</span></div>
<div style="position:relative;height:18px;margin:6px 6% 0" aria-hidden="true"><span style="position:absolute;left:0;right:0;top:8px;height:2px;background:var(--linha)"></span><span style="position:absolute;top:7px;height:4px;border-radius:2px;left:${(100 * Math.min(l.pN, l.pS)).toFixed(1)}%;width:${(100 * Math.abs(l.pS - l.pN)).toFixed(1)}%;background:${l.wk >= 0 ? '#2F8F5B' : '#A8323E'}"></span><span style="position:absolute;top:3px;left:calc(${(100 * l.pN).toFixed(1)}% - 6px);width:12px;height:12px;border-radius:50%;background:#fff;border:2px solid #A8323E;box-sizing:border-box"></span><span style="position:absolute;top:3px;left:calc(${(100 * l.pS).toFixed(1)}% - 6px);width:12px;height:12px;border-radius:50%;background:#2F8F5B"></span></div></div>`;
  const temas = Object.entries(d.off || {}).map(([c, z]) => [c, Math.round(100 * (sg(z) - 0.5))]).filter(([, p]) => Math.abs(p) >= 4).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4);
  return `<p style="margin:0 0 6px;font-size:14.5px;line-height:1.5">${esc(frase)}</p>
<div class="legend" style="font-size:12px;margin-bottom:2px"><span><i style="background:#fff;border:1.6px solid #A8323E;border-radius:50%"></i>chance de votar Sim quando a orientação é Não</span><span><i style="background:#2F8F5B;border-radius:50%"></i>quando é Sim</span></div>
${linhas.map(linha).join('')}
<div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--tinta3);padding:0 6%"><span>0%</span><span>50%</span><span>100%</span></div>
${temas.length ? `<h3 style="margin-top:14px;font-size:14px">Tendência própria por tema</h3><div class="sub" style="margin-top:2px">Quanto vota mais Sim (ou mais Não) do que as orientações indicariam.</div>${temas.map(([c, p]) => `<div class="list-row" style="font-size:13.5px"><span>${esc(c)}</span><b class="${p > 0 ? '' : ''}" style="color:${p > 0 ? 'var(--fav-d)' : 'var(--con-d)'}">${p > 0 ? '+' : ''}${p} pontos ${p > 0 ? 'para o Sim' : 'para o Não'}</b></div>`).join('')}` : ''}`;
}

// ---------- PERFIL DO DEPUTADO ----------
function vDeputado(arg) {
  const d = D.depById.get(Number(arg));
  if (!d) { $view.innerHTML = `<div class="card empty">${D.T.sing} não encontrado nesta Casa.</div>`; return; }
  const coms = D.comissoes.filter(c => c.membros.some(m => m.id === d.id)).map(c => `${c.sigla}${/presid/i.test(c.membros.find(m => m.id === d.id).cargo) ? ' (presidência)' : ''}`);
  const temas = Object.entries(d.temas).map(([t, [ok, n]]) => ({ t, n, p: n ? Math.round(100 * ok / n) : null })).sort((a, b) => b.n - a.n);
  const hist = D.votacoes.map(v => ({ v, c: D.votoDe(v.id, d.id) })).filter(x => x.c !== '-');
  const lado = c => (c === 'S' ? 'S' : c === 'N' || c === 'O' ? 'N' : null);
  const iniciais = d.nome.split(' ').map(s => s[0]).slice(0, 2).join('');
  $view.innerHTML = `
<a href="#/deputados" style="font-size:13px;text-decoration:none">← ${D.T.plural}</a>
<section class="card" style="display:flex;flex-wrap:wrap;gap:20px;align-items:center">
${foto(d, 88)}
<div style="flex:1 1 280px"><h1>${esc(d.nome)}</h1><div class="sub" style="font-size:14px">${esc(d.partido)} · ${esc(d.uf)}${d.exercicio ? '' : ' · fora de exercício'}</div>
<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">${d.fpa ? `<span class="chip g">FPA · ${esc(d.fpa)}</span>` : '<span class="chip n">Não é membro da FPA</span>'}${d.negociavel ? '<span class="chip am">Voto negociável</span>' : ''}${coms.map(c => `<span class="chip n">${esc(c)}</span>`).join('')}</div>${redesHTML(d)}</div>
<div class="grid-kpi" style="flex:2 1 520px;grid-template-columns:repeat(auto-fit,minmax(110px,1fr))">
<div class="kpi"><div class="l">Alinhamento agro</div><div class="v" style="color:${d.alinh >= 65 ? '#1E7A46' : d.alinh <= 35 && d.alinh != null ? '#B42318' : '#13201A'}">${d.alinh ?? '–'}</div></div>
<div class="kpi"><div class="l">Governismo geral</div><div class="v">${pctTxt(d.gov)}</div><div class="s">no agro: ${pctTxt(d.govAgro)}</div></div>
<div class="kpi"><div class="l">Fidelidade</div><div class="v">${pctTxt(d.fid)}</div><div class="s">no agro: ${pctTxt(d.fidAgro)}</div></div>
<div class="kpi"><div class="l">Presença</div><div class="v">${pctTxt(d.pres)}</div></div>
<div class="kpi"><div class="l">Votações</div><div class="v">${fmt(d.n)}</div></div></div>
</section>
<section class="card" id="autCard">${autoridadeHTML(d)}</section>
<div class="cols">
<section class="card c3" id="nuvemCard"><div class="card-h"><div><h2>Nuvem de palavras</h2><div class="sub" id="nuvemSub">${D.casa === 'senado' ? 'Pronunciamentos (resumos e indexação)' : 'Discursos em plenário'} desde ${D.meta.anos[0]}, da API de Dados Abertos</div></div><button class="btn" id="btnNuvem">Carregar discursos</button></div>
<div class="cloud" id="nuvem" style="margin-top:12px"><div class="muted">Clique em “Carregar discursos” para montar a nuvem.</div></div><div id="pesoPalavras"></div><div id="temasFala"></div><div id="trechos"></div></section>
<section class="card c1"><h2>Alinhamento por tema</h2><div class="sub">Percentual de votos com a FPA em cada tema</div><div style="margin-top:12px;display:flex;flex-direction:column;gap:12px">
${temas.map(x => `<div><div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(x.t)}</span><span class="num">${x.p ?? '–'} <span class="muted">(${x.n})</span></span></div><div class="bar" style="margin-top:4px"><span style="width:${x.p || 0}%;background:${corProb((x.p || 0) / 100) === '#B8C2BC' ? '#8A968F' : corProb((x.p || 0) / 100)}"></span></div></div>`).join('') || '<div class="empty">Sem votações com posição FPA</div>'}</div></section>
</div>
<div class="cols">
<section class="card flush c3"><div class="card-h"><div><h2>Como vota em relação a cada orientação</h2><div class="sub">% de votos iguais à orientação, em todas as votações nominais e por tema. Passe o mouse para ver quantas votações.</div></div></div><div id="tF"></div></section>
<section class="card c1"><h2>O que move o voto</h2><div class="sub">Estimado pelo histórico de votações: quanto a chance de votar Sim muda conforme cada liderança orienta. Passe o mouse para ver os números.</div><div style="margin-top:12px">${pesosHTML(d)}</div></section>
</div>
<section class="card" id="redesCard"></section>
<section class="card flush"><div class="card-h"><div><h2>Histórico de votos do agro</h2><div class="sub">${hist.length} votações</div></div><button class="btn" id="exp">Exportar CSV</button></div><div id="tH"></div></section>`;
  const oriDe = v => v.orient[d.partido] ? VOTO_TXT[v.orient[d.partido]] : '–';
  const govDe = v => { const k = Object.keys(v.orient).find(b => norm(b).startsWith('gov')); return k ? VOTO_TXT[v.orient[k]] : '–'; };
  tabela(document.getElementById('tH'), { linhas: hist, limite: 100, ordem: 0, clique: x => location.hash = '#/votacao/' + x.v.id, colunas: [
    { t: 'Data', v: x => x.v.data, h: x => dataBR(x.v.data) }, { t: 'Votação', h: x => `<div style="font-weight:600">${esc(rotProp(x.v))}</div><div class="muted" style="font-size:12px">${esc(x.v.descricao.slice(0, 90))}</div>` },
    { t: 'Voto', h: x => VOTO_TXT[x.c] }, { t: 'Partido', h: x => oriDe(x.v) }, { t: 'Governo', h: x => govDe(x.v) },
    { t: 'Com a FPA?', v: x => (x.v.pos && lado(x.c) ? +(lado(x.c) === x.v.pos) : null), h: x => (!x.v.pos || !lado(x.c) ? '<span class="chip n">–</span>' : lado(x.c) === x.v.pos ? '<span class="chip g">Sim</span>' : '<span class="chip rd">Não</span>') }] });
  document.getElementById('exp').onclick = () => baixarCSV(`historico-${d.id}.csv`, [{ titulo: 'data', valor: x => x.v.data }, { titulo: 'proposicao', valor: x => rotProp(x.v) }, { titulo: 'descricao', valor: x => x.v.descricao },
    { titulo: 'voto', valor: x => VOTO_TXT[x.c] }, { titulo: 'orientacao_partido', valor: x => oriDe(x.v) }, { titulo: 'orientacao_governo', valor: x => govDe(x.v) }, { titulo: 'posicao_fpa', valor: x => x.v.pos || '' }], hist);
  document.getElementById('btnNuvem').onclick = () => carregarNuvem(d);
  desenharRedes(d); ligarAutoridade(d);
  const catsD = (D.meta.categorias || []).filter(c => FONTES.some(k => d.fontesCat?.[k]?.[c])).sort((a, b) => (d.fontesCat?.GOV?.[b]?.[1] || 0) - (d.fontesCat?.GOV?.[a]?.[1] || 0)).slice(0, 9);
  document.getElementById('tF').innerHTML = `<div class="scroll"><table class="t heat"><thead><tr><th scope="col">Orientação</th><th scope="col" class="v">Geral</th>${catsD.map(c => `<th scope="col" class="v">${esc(c)}</th>`).join('')}</tr></thead><tbody>${FONTES.map(k => `<tr><th scope="row" style="text-align:left;font-size:14px;color:#13201A">${FONTE_NOME[k]}</th>${celula(d.fontes?.[k]?.[0] ?? null, d.fontes?.[k]?.[1])}${catsD.map(c => celula(d.fontesCat?.[k]?.[c]?.[0] ?? null, d.fontesCat?.[k]?.[c]?.[1])).join('')}</tr>`).join('')}</tbody></table></div>`;
}

async function carregarNuvem(d) {
  const btn = document.getElementById('btnNuvem'), el = document.getElementById('nuvem'), sub = document.getElementById('nuvemSub');
  btn.disabled = true; btn.textContent = 'Carregando…';
  try {
    const inicio = `${D.meta.anos[0]}-01-01`, fim = new Date().toISOString().slice(0, 10);
    let discursos = [];
    if (D.casa === 'senado') {
      const j = await api('senado', `/senador/${d.id}/discursos.json?dataInicio=${inicio.replace(/-/g, '')}&dataFim=${fim.replace(/-/g, '')}`);
      const achar = (o, out = []) => { if (Array.isArray(o)) o.forEach(x => achar(x, out)); else if (o && typeof o === 'object') { if (o.TextoResumo || o.Indexacao) out.push(o); Object.values(o).forEach(v => achar(v, out)); } return out; };
      discursos = achar(j).map(x => ({ transcricao: `${x.TextoResumo || ''} ${x.Indexacao || ''}`, dataHoraInicio: x.DataPronunciamento, faseEvento: { titulo: x.SiglaCasaPronunciamento === 'CN' ? 'Congresso' : (x.TipoUsoPalavra?.Descricao || 'Senado') }, urlTexto: x.UrlTexto || x.UrlTextoBinario }));
    } else {
      for (let pag = 1; pag <= 5; pag++) {
        const j = await api('camara', `/deputados/${d.id}/discursos?dataInicio=${inicio}&dataFim=${fim}&ordenarPor=dataHoraInicio&ordem=DESC&itens=100&pagina=${pag}`);
        discursos = discursos.concat(j.dados || []);
        if (!(j.links || []).some(l => l.rel === 'next')) break;
      }
    }
    const textos = discursos.map(x => x.transcricao || x.sumario || '').filter(Boolean);
    const sa = w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const excluir = new Set(D.deputados.flatMap(p => p.nome.split(/\s+/).map(sa)).concat(d.nome.split(/\s+/).map(sa)).filter(w => w.length >= 3));
    let soTemas = true, sel = null;
    const montar = () => {
      const { termos, temas } = contarPalavras(textos, { excluir, lexico: D.meta.lexico, soTemas });
      sub.innerHTML = `${discursos.length} ${D.casa === 'senado' ? 'pronunciamentos' : 'discursos em plenário'} analisados. Em verde, termos dos temas acompanhados. <label style="margin-left:8px;cursor:pointer"><input type="checkbox" id="soTemas" ${soTemas ? 'checked' : ''}> só termos temáticos</label>`;
      document.getElementById('soTemas').onchange = e => { soTemas = e.target.checked; montar(); };
      el.innerHTML = nuvem(termos, sel);
      const topo = [...termos].sort((a, b) => b[3] - a[3]).slice(0, 12), mx = topo[0]?.[3] || 1;
      document.getElementById('pesoPalavras').innerHTML = topo.length ? `<h3 style="margin-top:16px">Peso das palavras</h3><div class="sub" style="margin-top:2px">Quantas vezes cada termo aparece nas falas analisadas.</div><div style="margin-top:8px;columns:2;column-gap:24px">${topo.map(([t, , tema, n]) => `<div class="hbar" style="grid-template-columns:130px 1fr 34px;break-inside:avoid" data-tip="${esc(t)}: ${n} menções${tema ? ' · ' + esc(tema) : ''}"><span style="font-size:13px">${esc(t)}</span><span class="trilho"><span style="width:${Math.round(100 * n / mx)}%;background:${tema ? 'var(--mata3)' : '#A3A690'}"></span></span><span class="num" style="text-align:right">${n}</span></div>`).join('')}</div>` : '';
      el.querySelectorAll('button[data-termo]').forEach(b => b.onclick = () => { sel = b.dataset.termo; montar(); mostrarTrechos(discursos, sel); });
      const max = temas[0]?.[1] || 1;
      document.getElementById('temasFala').innerHTML = temas.length ? `<h3 style="margin-top:16px">Temas mais citados nas falas</h3><div style="margin-top:8px">${temas.slice(0, 8).map(([t, n]) => `<div class="hbar" style="grid-template-columns:190px 1fr 40px" data-tip="${esc(t)}: citado em ${n} falas"><span style="font-size:13px">${esc(t)}</span><span class="trilho"><span style="width:${Math.round(100 * n / max)}%;background:var(--mata3)"></span></span><span class="num" style="text-align:right">${n}</span></div>`).join('')}</div>` : '';
    };
    montar();
    btn.textContent = 'Atualizar';
  } catch (e) {
    el.innerHTML = `<div class="empty">Não foi possível buscar os discursos na API ${D.casa === 'senado' ? 'do Senado' : 'da Câmara'} agora (${esc(e.message)}). Tente de novo em instantes.</div>`;
    btn.textContent = 'Tentar de novo';
  }
  btn.disabled = false;
}

function mostrarTrechos(discursos, termo) {
  const re = new RegExp(termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'), 'i');
  const achados = [];
  for (const x of discursos) {
    const t = (x.transcricao || '').replace(/\s+/g, ' '); const m = t.match(re);
    if (m) { const i = m.index; achados.push({ x, antes: t.slice(Math.max(0, i - 180), i), palavra: m[0], depois: t.slice(i + m[0].length, i + m[0].length + 180) }); }
    if (achados.length >= 3) break;
  }
  document.getElementById('trechos').innerHTML = `<div style="border-top:1px solid var(--line2);margin-top:14px;padding-top:12px"><h3>Trechos com “${esc(termo)}”</h3>${achados.map(a => `<div class="quote">…${esc(a.antes)}<mark>${esc(a.palavra)}</mark>${esc(a.depois)}…<div class="muted" style="font-size:12px;margin-top:6px">${dataBR(a.x.dataHoraInicio)} · ${esc(a.x.faseEvento?.titulo || 'Plenário')}${a.x.urlTexto ? ` · <a href="${esc(a.x.urlTexto)}" target="_blank" rel="noopener">texto integral</a>` : ''}</div></div>`).join('') || '<div class="empty">Nenhum trecho encontrado.</div>'}</div>`;
}

// ---------- COMISSÕES ----------
function vComissoes() {
  const cards = D.comissoes.map(c => {
    const ms = c.membros.map(m => ({ ...m, d: D.depById.get(m.id) })).filter(m => m.d);
    const fav = ms.filter(m => m.d.alinh != null && m.d.alinh >= 65).length, con = ms.filter(m => m.d.alinh != null && m.d.alinh <= 35).length, ind = ms.length - fav - con;
    const maj = Math.floor(ms.length / 2) + 1, st = fav >= maj ? ['Maioria', 'g'] : fav + ind >= maj ? ['Em disputa', 'n'] : ['Minoria', 'rd'];
    return { c, ms, fav, con, ind, maj, st };
  });
  let sel = cards[0]?.c.sigla;
  const w = (a, n) => `${n ? (100 * a / n).toFixed(1) : 0}%`;
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">Membros atuais · favorável = alinhamento 65 ou mais; contrário = 35 ou menos</div><h1>Comissões</h1></div></div>
<div class="grid-kpi" style="grid-template-columns:repeat(auto-fill,minmax(290px,1fr))">${cards.map(k => `
<button type="button" class="card" data-s="${esc(k.c.sigla)}" style="text-align:left;font:inherit;cursor:pointer;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;justify-content:space-between;gap:12px;width:100%"><div><div class="num" style="font-size:20px;font-weight:700">${esc(k.c.sigla)}</div><div class="muted" style="font-size:13px">${esc(k.c.nome)}</div></div><span class="chip ${k.st[1]}" style="align-self:flex-start">${k.st[0]}</span></div>
<div><span class="num" style="font-size:28px;font-weight:700">${k.fav}</span> <span class="muted">favoráveis de ${k.ms.length} · maioria com ${k.maj}</span></div>
<div class="stack" aria-hidden="true"><span style="width:${w(k.fav, k.ms.length)};background:#1E7A46"></span><span style="width:${w(k.ind, k.ms.length)};background:#B8C2BC"></span><span style="width:${w(k.con, k.ms.length)};background:#B42318"></span><span class="mark" style="left:${w(k.maj, k.ms.length)}"></span></div>
<div class="muted" style="font-size:12px">${k.fav} a favor · ${k.ind} indecisos ou sem dados · ${k.con} contra</div></button>`).join('') || '<div class="card empty">Nenhuma comissão carregada.</div>'}</div>
<section class="card flush"><div class="card-h"><h2 id="tit"></h2><button class="btn" id="exp">Exportar CSV</button></div><div id="tM"></div></section>`;
  const desenhar = () => {
    const k = cards.find(x => x.c.sigla === sel); if (!k) return;
    document.getElementById('tit').textContent = `${k.c.sigla} · membros`;
    document.querySelectorAll('button[data-s]').forEach(b => b.style.borderColor = b.dataset.s === sel ? '#1E7A46' : '');
    tabela(document.getElementById('tM'), { linhas: k.ms, ordem: 2, clique: m => location.hash = '#/deputado/' + m.id, colunas: [
      { t: D.T.sing, v: m => m.d.nome, h: m => linkDep(m.d) }, { t: 'Cargo', v: m => m.cargo, h: m => esc(m.cargo) }, { t: 'Alinhamento agro', v: m => m.d.alinh, h: m => chipAlinh(m.d.alinh) },
      { t: 'Governismo', v: m => m.d.gov, h: m => pctTxt(m.d.gov), cls: 'r' }, { t: 'Presença', v: m => m.d.pres, h: m => pctTxt(m.d.pres), cls: 'r' }, { t: 'FPA', h: m => (m.d.fpa ? '<span class="chip g">Membro</span>' : '<span class="chip n">Não</span>') }] });
    document.getElementById('exp').onclick = () => baixarCSV(`${k.c.sigla}-membros.csv`, [{ titulo: D.T.singMin, valor: m => m.d.nome }, { titulo: 'partido', valor: m => m.d.partido }, { titulo: 'uf', valor: m => m.d.uf }, { titulo: 'cargo', valor: 'cargo' }, { titulo: 'alinhamento', valor: m => m.d.alinh }, { titulo: 'membro_fpa', valor: m => (m.d.fpa ? 'sim' : 'não') }], k.ms);
  };
  document.querySelectorAll('button[data-s]').forEach(b => b.onclick = () => { sel = b.dataset.s; desenhar(); document.getElementById('tit').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  desenhar();
}

// ---------- PREVISÃO ----------
function vPrevisao() {
  const partidos = D.partidos.filter(p => p.sigla).map(p => p.sigla);
  const pq = params();
  const props = todasProposicoes();
  const prop = pq.get('prop') ? props.find(x => String(x.id) === pq.get('prop')) || { id: pq.get('prop'), rotulo: pq.get('rotulo') || pq.get('prop'), ementa: '', temas: [], cats: [] } : null;
  const posP = prop ? posProp(prop.id)?.pos : null;
  const fpaIni = pq.has('fpa') ? Number(pq.get('fpa')) : posP === 'favoravel' ? 1 : posP === 'contraria' ? -1 : prop ? 0 : 1;
  const st = { cat: prop?.cats?.[0] || 'Agro e abastecimento', universo: 'PLEN', quorum: /^PEC/i.test(prop?.rotulo || '') ? String(D.T.pec) : /^PLP/i.test(prop?.rotulo || '') ? String(D.T.absoluta) : 'simples', aus: 10, c: { GOV: 0, OPOS: 0, MAI: 0, MIN: 0, FPA: fpaIni, partidos: {} } };
  if (!(D.meta.categorias || []).includes(st.cat)) st.cat = '';
  const rotulo = prop?.rotulo || pq.get('rotulo') || '';
  const q = D.meta.modelo?.qualidade;
  const segOri = k => `<div class="seg-ori" data-k="${k}">${[[1, 'Sim', ''], [-1, 'Não', 'nao'], [0, 'Não orienta', 'lib']].map(([v, t, c]) => `<button type="button" data-v="${v}" class="${c}">${t}</button>`).join('')}</div>`;
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">O modelo aprende quanto cada ${D.T.singMin} segue Governo, Oposição, Maioria, Minoria, partido e FPA.</div><h1>Previsão de placar</h1></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ouro" id="pdf">Exportar PDF</button><button class="btn" id="exp">Exportar planilha</button></div></div>
<section class="card proj"><div class="filters" style="margin:0;padding:0;border:0;background:none;box-shadow:none">
<label class="field" style="flex:1 1 320px">Projeto<input type="search" id="pProj" list="pProjL" placeholder="Digite o número, ex.: PL 2159/2021" value="${esc(rotulo)}"><datalist id="pProjL">${props.slice(0, 600).map(x => `<option value="${esc(x.rotulo)}">${esc((x.ementa || '').slice(0, 90))}</option>`).join('')}</datalist></label></div>
${prop ? `<div style="margin-top:10px"><div style="font-family:var(--display);font-size:20px;font-weight:700">${esc(prop.rotulo)} ${posP ? `<span class="chip ${posP === 'favoravel' ? 'g' : posP === 'contraria' ? 'rd' : 'n'}">FPA ${esc(POS.POS_TXT[posP])}</span>` : '<span class="chip n">sem posição da FPA registrada</span>'}</div>
<p style="margin:6px 0 0;max-width:80ch">${esc(prop.ementa || 'Ementa não disponível.')} <a href="${linkProp(prop.id)}">Ver tramitação e detalhes</a></p><div class="sub" style="margin-top:4px">${esc([(prop.temas || []).join(', '), prop.ultima ? 'última votação em ' + dataBR(prop.ultima.data) : 'ainda não votada'].filter(Boolean).join(' · '))}</div></div>` : '<div class="sub" style="margin-top:6px">Escolha um projeto para preencher tema, quórum e posição da FPA automaticamente, ou simule um cenário livre.</div>'}</section>
<div class="filters card">
<label class="field">Tema da matéria<select id="pC"><option value="">Sem tema específico</option>${opts(D.meta.categorias || [], st.cat)}</select></label>
<label class="field">Onde<select id="pU"><option value="PLEN">Plenário</option>${opts(D.comissoes.map(c => [c.sigla, c.sigla]))}</select></label>
<label class="field">Quórum de aprovação<select id="pQ">${opts([['simples', 'Maioria dos presentes'], [String(D.T.absoluta), `Maioria absoluta (${D.T.absoluta})`], [String(D.T.pec), `Três quintos, PEC (${D.T.pec})`]], st.quorum)}</select></label>
<label class="field" style="flex:1 1 200px">Ausências previstas: <span id="pAusV">10%</span><input type="range" id="pAus" min="0" max="40" step="1" value="10"></label>
</div>
<div class="cols">
<section class="card c1"><h2>Orientações esperadas</h2><div class="sub">Como cada liderança deve orientar a votação (Sim = aprovar a matéria)</div>
<div style="margin-top:10px">${['FPA', 'GOV', 'OPOS', 'MAI', 'MIN'].map(k => `<div class="ori-row"><span style="font-weight:600">${FONTE_NOME[k]}</span>${segOri(k)}</div>`).join('')}</div>
<h3 style="margin-top:18px">Partidos</h3><div class="sub">Sem escolha, o sistema estima a orientação provável de cada partido a partir das lideranças acima.</div>
<div style="margin-top:8px" id="partidosOri"></div></section>
<section class="card c2"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px">
<div><div class="muted" style="font-size:13px">Votos Sim previstos</div><div class="big" id="rSim">–</div><div class="muted" style="font-size:13px" id="rFaixa"></div></div>
<div style="text-align:right"><div class="muted" style="font-size:13px">Chance de aprovação</div><div class="big" id="rChance">–</div><div class="muted" style="font-size:13px" id="rNec"></div></div></div>
<div id="rFPA" style="margin-top:10px"></div>
<div id="rHemi"></div><div class="legend" id="rLeg"></div>
${q ? `<div style="margin-top:14px;padding:12px;border-radius:10px;background:var(--ground);font-size:13px;line-height:1.5"><b>Confiabilidade:</b> treinado com votações até ${dataBR(q.corte)} e testado em ${fmt(q.votacoesTeste)} votações posteriores, o modelo acertou <b>${q.acerto}%</b> dos votos individuais (seguir só a orientação do partido acerta ${q.acertoSegueOPartido ?? '–'}%). Erro médio do placar: <b>${String(q.erroMedioPlacar).replace('.', ',')} votos</b>.</div>` : ''}
</section>
</div>
<section class="card flush"><div class="card-h"><div><h2>Indecisos</h2><div class="sub" id="indSub"></div></div></div><div id="tI"></div></section>`;
  let ultimo = [], res = null;
  const desenharPartidos = () => {
    document.getElementById('partidosOri').innerHTML = partidos.map(sg => {
      const pS = probPartido(D, sg, st.c), ov = st.c.partidos[sg] ?? '';
      return `<div class="ori-row"><span><b>${esc(sg)}</b> <span class="muted" style="font-size:12px">${ov === '' ? `provável ${pS >= .5 ? 'Sim' : 'Não'} (${Math.round(100 * Math.max(pS, 1 - pS))}%)` : ''}</span></span><select data-p="${esc(sg)}" style="min-height:36px"><option value="" ${ov === '' ? 'selected' : ''}>Estimar</option><option value="1" ${ov === '1' ? 'selected' : ''}>Sim</option><option value="-1" ${ov === '-1' ? 'selected' : ''}>Não</option><option value="0" ${ov === '0' ? 'selected' : ''}>Libera</option></select></div>`;
    }).join('');
    document.querySelectorAll('#partidosOri select').forEach(x => x.onchange = () => { st.c.partidos[x.dataset.p] = x.value; calc(); });
  };
  const calc = () => {
    document.querySelectorAll('.seg-ori').forEach(g => g.querySelectorAll('button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === st.c[g.dataset.k])));
    desenharPartidos();
    const universo = st.universo === 'PLEN' ? D.emExercicio : (D.comissoes.find(c => c.sigla === st.universo)?.membros || []).map(m => D.depById.get(m.id)).filter(d => d && d.exercicio);
    const qs = universo.map(d => (d.presGeral ?? 90) / 100), mq = qs.reduce((a, b) => a + b, 0) / Math.max(1, qs.length);
    const linhas = universo.map((d, i) => { const r = probVoto(D, d, st.c, st.cat); return { d, ...r, q: Math.min(1, Math.max(0.2, qs[i] * (1 - st.aus / 100) / mq)) }; });
    let mu = 0, va = 0, muN = 0, dM = 0, dV = 0;
    for (const l of linhas) { const a = l.q * l.p; mu += a; va += a * (1 - a); muN += l.q * (1 - l.p); const m = l.q * (2 * l.p - 1); dM += m; dV += l.q - m * m; }
    const N = universo.length; let chance, nec;
    if (st.quorum === 'simples' || st.universo !== 'PLEN') { chance = 1 - phi(-dM / Math.sqrt(Math.max(dV, 1e-6))); nec = `maioria dos presentes · previsão de ${Math.round(muN)} Não`; }
    else { const k = Number(st.quorum); chance = 1 - phi((k - 0.5 - mu) / Math.sqrt(Math.max(va, 1e-6))); nec = `precisa de ${k} · ${mu >= k ? 'sobram' : 'faltam'} ${Math.abs(k - Math.round(mu))}`; }
    const sd = Math.sqrt(va), pc = Math.round(chance * 100);
    res = { mu, muN, sd, N, pc, nec, faixa: [Math.max(0, Math.round(mu - 1.2816 * sd)), Math.min(N, Math.round(mu + 1.2816 * sd))] };
    document.getElementById('rSim').textContent = Math.round(mu);
    document.getElementById('rFaixa').textContent = `faixa provável de ${Math.max(0, Math.round(mu - 1.2816 * sd))} a ${Math.min(N, Math.round(mu + 1.2816 * sd))} · ${N} membros`;
    const rc = document.getElementById('rChance'); rc.textContent = pc + '%'; rc.style.color = '#13201A';
    document.getElementById('rNec').textContent = nec;
    const fpa = st.c.FPA;
    const pF = fpa > 0 ? pc : fpa < 0 ? 100 - pc : null;
    document.getElementById('rFPA').innerHTML = pF == null ? '<span class="chip n">Sem orientação da FPA definida</span>'
      : `<span class="chip ${pF >= 70 ? 'g' : pF >= 40 ? 'n' : 'rd'}" style="font-size:14px;padding:6px 14px">FPA orienta ${fpa > 0 ? 'Sim' : 'Não'} · chance de vitória da FPA: ${pF}%</span>`;
    const ordemP = new Map(D.partidos.map(p => [p.sigla, p.alinh ?? 50]));
    const pFav = l => (fpa < 0 ? 1 - l.p : l.p);
    const cor = l => (fpa ? corProb(pFav(l)) : (l.p >= .65 ? '#2F6FB0' : l.p <= .35 ? '#D9822B' : '#B8C2BC'));
    const seats = [...linhas].sort((a, b) => (ordemP.get(a.d.partido) ?? 50) - (ordemP.get(b.d.partido) ?? 50) || pFav(a) - pFav(b))
      .map(l => ({ cor: l.q < 0.5 ? '#FFFFFF' : cor(l), borda: l.q < 0.5 ? '#B8C2BC' : cor(l), titulo: `${l.d.nome} (${l.d.partido}-${l.d.uf}): ${Math.round(l.p * 100)}% Sim` }));
    document.getElementById('rHemi').innerHTML = hemiciclo(seats, `Voto previsto por ${D.T.singMin}`);
    document.getElementById('rLeg').innerHTML = fpa ? '<span><i style="background:#1E7A46"></i>Provável com a FPA</span><span><i style="background:#B8C2BC"></i>Indeciso</span><span><i style="background:#B42318"></i>Provável contra a FPA</span><span><i style="background:#fff;border:1.5px solid #B8C2BC"></i>Ausência provável</span>'
      : '<span><i style="background:#2F6FB0"></i>Provável Sim</span><span><i style="background:#B8C2BC"></i>Indeciso</span><span><i style="background:#D9822B"></i>Provável Não</span>';
    const ind = linhas.filter(l => l.p >= 0.35 && l.p <= 0.65).sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5));
    document.getElementById('indSub').textContent = `${ind.length} ${D.T.pluralMin} entre 35% e 65% de chance de votar Sim · os mais próximos de 50% primeiro`;
    const fatores = l => l.contrib.filter(([, v]) => Math.abs(v) >= 0.15).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3)
      .map(([k, v]) => `<span class="chip ${v > 0 ? 'g' : 'rd'}" style="margin:0 4px 4px 0">${k === 'TEMA' ? 'tema' : FONTE_NOME[k]} → ${v > 0 ? 'Sim' : 'Não'}</span>`).join('') || '<span class="muted">sem fator forte</span>';
    tabela(document.getElementById('tI'), { linhas: ind, limite: 80, clique: l => location.hash = '#/deputado/' + l.d.id, colunas: [
      { t: D.T.sing, v: l => l.d.nome, h: l => linkDep(l.d) }, { t: 'Chance de Sim', v: l => l.p, h: l => `<span class="chip n">${Math.round(l.p * 100)}%</span>` },
      { t: 'O que mais pesa', h: fatores, w: '34%' }, { t: 'Alinhamento agro', v: l => l.d.alinh, h: l => chipAlinh(l.d.alinh) }, { t: 'Presença', v: l => l.d.presGeral, h: l => pctTxt(l.d.presGeral), cls: 'r' }] });
    ultimo = linhas;
  };
  document.querySelectorAll('.seg-ori').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = () => { st.c[g.dataset.k] = Number(b.dataset.v); calc(); }));
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
  on('pC', 'change', e => { st.cat = e.target.value; calc(); });
  on('pU', 'change', e => { st.universo = e.target.value; calc(); });
  on('pQ', 'change', e => { st.quorum = e.target.value; calc(); });
  on('pAus', 'input', e => { st.aus = +e.target.value; document.getElementById('pAusV').textContent = st.aus + '%'; calc(); });
  on('pProj', 'change', e => { const v = norm(e.target.value).replace(/\s+/g, ' '); const x = props.find(y => norm(y.rotulo).replace(/\s+/g, ' ') === v); if (x) location.hash = linkPrev(x.id); });
  on('pdf', 'click', () => exportarPrevisaoPDF({ prop, rotulo, posP, st, res, linhas: ultimo }));
  on('exp', 'click', () => baixarCSV('previsao.csv', [{ titulo: D.T.singMin, valor: l => l.d.nome }, { titulo: 'partido', valor: l => l.d.partido }, { titulo: 'uf', valor: l => l.d.uf },
    { titulo: 'chance_sim', valor: l => Math.round(l.p * 100) }, { titulo: 'chance_presenca', valor: l => Math.round(l.q * 100) }, { titulo: 'membro_fpa', valor: l => (l.d.fpa ? 'sim' : 'não') }, { titulo: 'por_que', valor: l => porQue(l, st) }], ultimo));
  calc();
}

// explica em palavras o que mais pesa na previsão de um parlamentar
const ART = { GOV: 'o Governo', OPOS: 'a Oposição', MAI: 'a Maioria', MIN: 'a Minoria', FPA: 'a FPA' };
function porQue(l, st) {
  const d = l.d, w = d.w || D.meta.modelo?.geral || [], ori = { GOV: st.c.GOV, OPOS: st.c.OPOS, MAI: st.c.MAI, MIN: st.c.MIN, PART: l.part, FPA: st.c.FPA };
  const sn = v => (v > 0 ? 'Sim' : 'Não');
  const frases = l.contrib.filter(([, v]) => Math.abs(v) >= 0.15).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map(([k, v]) => {
    if (k === 'TEMA') return v > 0 ? `em ${st.cat.toLowerCase()} vota mais a favor do que costuma` : `em ${st.cat.toLowerCase()} tende a votar contra`;
    const peso = w[FONTES.indexOf(k) + 1] || 0, f = d.fontes?.[k]?.[0], quem = k === 'PART' ? `o ${d.partido}` : ART[k];
    const oriTxt = k === 'PART' && st.c.partidos?.[d.partido] in { '': 1, undefined: 1 } ? `orientação provável ${sn(ori[k])}` : `orienta ${sn(ori[k])}`;
    return peso >= 0 ? `segue ${quem}${f != null ? ` em ${f}% das votações` : ''} (${oriTxt})` : `costuma votar contra ${quem}${f != null ? ` (concorda em ${f}%)` : ''}, que ${oriTxt}`;
  });
  if (d.fpa && st.c.FPA && !l.contrib.some(([k, v]) => k === 'FPA' && Math.abs(v) >= 0.15)) frases.push('membro da FPA');
  if (l.q < 0.5) frases.push(`presença baixa (${d.presGeral ?? '–'}%), pode faltar`);
  const t = frases.join('; ') || 'sem fator forte; previsão pelo histórico geral';
  return t[0].toUpperCase() + t.slice(1) + '.';
}
const ORI_TXT = v => (v > 0 ? 'Sim' : v < 0 ? 'Não' : 'não orienta');
function exportarPrevisaoPDF({ prop, rotulo, posP, st, res, linhas }) {
  if (!res) return;
  const fpa = st.c.FPA, hoje = new Date().toLocaleDateString('pt-BR');
  const voto = p => (p >= 0.65 ? 'Sim' : p <= 0.35 ? 'Não' : 'Indeciso');
  const ord = [...linhas].sort((a, b) => (fpa < 0 ? a.p - b.p : b.p - a.p) || a.d.nome.localeCompare(b.d.nome));
  const cont = { Sim: 0, Não: 0, Indeciso: 0 }; for (const l of linhas) cont[voto(l.p)]++;
  const porPart = new Map(); for (const l of linhas) { const k = l.d.partido || '–'; const o = porPart.get(k) || { n: 0, Sim: 0, Não: 0, Indeciso: 0 }; o.n++; o[voto(l.p)]++; porPart.set(k, o); }
  const pF = fpa > 0 ? res.pc : fpa < 0 ? 100 - res.pc : null;
  const onde = st.universo === 'PLEN' ? 'Plenário' : st.universo;
  const quorum = st.quorum === 'simples' ? 'maioria dos presentes' : st.quorum === String(D.T.pec) ? `três quintos (${D.T.pec} votos)` : `maioria absoluta (${D.T.absoluta} votos)`;
  const cenario = ['FPA', 'GOV', 'OPOS', 'MAI', 'MIN'].map(k => `${FONTE_NOME[k]}: <b>${ORI_TXT(st.c[k])}</b>`).join(' · ');
  const resumo = `${fpa ? `Com a FPA orientando <b>${fpa > 0 ? 'Sim' : 'Não'}</b>, o` : 'O'} modelo prevê <b>${Math.round(res.mu)} votos Sim</b> (faixa provável de ${res.faixa[0]} a ${res.faixa[1]}) e cerca de <b>${Math.round(res.muN)} Não</b> entre ${res.N} ${D.T.pluralMin}, com ${st.aus}% de ausências previstas. A chance de aprovação é de <b>${res.pc}%</b>, considerando quórum de ${quorum}.${pF != null ? ` A chance de vitória da posição da FPA é de <b>${pF}%</b>.` : ''} ${cont.Indeciso} ${D.T.pluralMin} estão indecisos (entre 35% e 65%).`;
  const el = document.getElementById('relatorio') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'relatorio' }));
  el.innerHTML = `<header class="rel-cab"><div><div class="rel-marca">Radar FPA · ${esc(D.T.nome)}</div><h1>${esc(rotulo || 'Cenário de votação')}</h1></div><div class="rel-data">Previsão gerada em ${hoje}</div></header>
${prop?.ementa ? `<p class="rel-ementa">${esc(prop.ementa)}</p>` : ''}
<div class="rel-meta">${[posP ? `Posição da FPA: <b>${esc(POS.POS_TXT[posP])}</b>` : '', st.cat ? `Tema: ${esc(st.cat)}` : '', `Onde: ${esc(onde)}`, prop?.ultima ? `Última votação: ${dataBR(prop.ultima.data)}` : ''].filter(Boolean).join(' · ')}</div>
<h2>Resumo</h2><p>${resumo}</p><p class="rel-cen">Orientações consideradas: ${cenario}</p>
<div class="rel-num"><div><b>${Math.round(res.mu)}</b><span>votos Sim previstos</span></div><div><b>${Math.round(res.muN)}</b><span>votos Não previstos</span></div><div><b>${res.pc}%</b><span>chance de aprovação</span></div>${pF != null ? `<div><b>${pF}%</b><span>chance de vitória da FPA</span></div>` : ''}</div>
<h2>Cadeiras</h2><div class="rel-hemi">${document.getElementById('rHemi').innerHTML}</div><div class="legend">${document.getElementById('rLeg').innerHTML}</div>
<h2>Por partido</h2><table class="rel-t"><thead><tr><th>Partido</th><th>Membros</th><th>Provável Sim</th><th>Indecisos</th><th>Provável Não</th></tr></thead><tbody>${[...porPart].sort((a, b) => b[1].n - a[1].n).map(([k, o]) => `<tr><td>${esc(k)}</td><td>${o.n}</td><td>${o.Sim}</td><td>${o.Indeciso}</td><td>${o.Não}</td></tr>`).join('')}</tbody></table>
<h2 class="rel-quebra">${D.T.plural} e probabilidade de voto</h2><p class="rel-nota">Ordenado ${fpa ? 'do mais provável a votar com a FPA ao menos provável' : 'da maior para a menor chance de votar Sim'}. “Por quê” resume os fatores que mais pesam no modelo para cada ${D.T.singMin}: quanto ele segue cada orientação no histórico de votações e seu comportamento no tema.</p>
<table class="rel-t rel-lista"><thead><tr><th>${D.T.sing}</th><th>Partido</th><th>Sim</th><th>Não</th><th>Voto provável</th><th>Por quê</th></tr></thead><tbody>${ord.map(l => { const v = voto(l.p); return `<tr><td><div class="rel-par">${foto(l.d, 30).replace(' loading="lazy"', '')}<div><b>${esc(l.d.nome)}</b>${l.d.fpa ? ' <span class="rel-fpa">FPA</span>' : ''}</div></div></td><td>${esc(l.d.partido)}-${esc(l.d.uf)}</td><td>${Math.round(l.p * 100)}%</td><td>${100 - Math.round(l.p * 100)}%</td><td class="rel-v ${v === 'Sim' ? 's' : v === 'Não' ? 'n' : ''}">${v}</td><td>${esc(porQue(l, st))}</td></tr>`; }).join('')}</tbody></table>
<p class="rel-nota">Previsão estatística a partir das votações nominais desde ${D.meta.anos[0]}${D.meta.modelo?.qualidade ? `; em teste com votações posteriores ao treino, o modelo acertou ${D.meta.modelo.qualidade.acerto}% dos votos individuais` : ''}. É uma estimativa de apoio à articulação, não um resultado garantido.</p>`;
  const tituloAnt = document.title; document.title = `Previsao ${(rotulo || 'cenario').replace(/[^A-Za-z0-9 ]+/g, ' ').trim()}`;
  document.body.classList.add('imprimindo');
  const fim = () => { document.body.classList.remove('imprimindo'); document.title = tituloAnt; window.removeEventListener('afterprint', fim); };
  window.addEventListener('afterprint', fim);
  // espera as fotos carregarem (no máximo 6 segundos) antes de abrir a impressão
  const imgs = [...el.querySelectorAll('img')].map(i => i.complete ? null : new Promise(r => { i.onload = r; i.addEventListener('error', r); }));
  const btn = document.getElementById('pdf'); if (btn) { btn.disabled = true; btn.textContent = 'Preparando PDF…'; }
  Promise.race([Promise.all(imgs), new Promise(r => setTimeout(r, 6000))]).then(() => { if (btn) { btn.disabled = false; btn.textContent = 'Exportar PDF'; } window.print(); });
}

// ---------- ORIENTAÇÕES POR TEMA ----------
function vOrientacoes() {
  const O = D.orientacoes;
  if (!O) { $view.innerHTML = '<div class="card empty">Dados de orientações indisponíveis nesta atualização.</div>'; return; }
  const cats = O.cats.filter(c => c === 'Todas' || Object.values(O.m).some(f => f[c]));
  const metricas = [['fpa', 'Concordância com a FPA'], ['gov', 'Concordância com o Governo'], ['vit', 'Taxa de vitória'], ['ades', 'Adesão do plenário'], ['sim', 'Orientou Sim'], ['n', 'Nº de orientações']];
  const st = { m: 'fpa', min: 5 };
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${D.T.nome} · todas as votações nominais desde ${D.meta.anos[0]}, classificadas por tema</div><h1>Orientações por tema</h1></div><button class="btn" id="exp">Exportar CSV</button></div>
<div class="filters card">
<label class="field">Medida<select id="oM">${opts(metricas, st.m)}</select></label>
<label class="field">Mínimo de votações por célula<select id="oN">${opts([[1, '1'], [5, '5'], [10, '10'], [20, '20']], st.min)}</select></label>
<div class="sub" id="oDesc" style="flex:1 1 300px;margin:0"></div>
</div>
<section class="card flush"><div id="tO"></div></section>
<section class="card prose"><h2>Como ler</h2><ul style="padding-left:18px;font-size:14px">
<li><b>Concordância com a FPA:</b> nas votações do agro com posição FPA, quantas vezes a orientação foi no mesmo sentido da frente. Mostra quem é aliado em cada tema.</li>
<li><b>Concordância com o Governo:</b> quantas vezes orientou igual ao Governo.</li>
<li><b>Taxa de vitória:</b> quantas vezes o resultado da votação foi o que essa liderança orientou.</li>
<li><b>Adesão do plenário:</b> em média, que parcela dos votantes votou como essa liderança orientou. Mede a força de puxar votos.</li>
<li>Cada votação é classificada por um robô a partir dos temas oficiais da proposição${D.casa === 'senado' ? ' (no Senado, pelo texto da ementa)' : ''} e de palavras-chave da ementa; uma votação pode estar em mais de um tema.</li></ul></section>`;
  const desc = { fpa: '% de votações em que a orientação coincidiu com a posição da FPA', gov: '% de votações em que a orientação coincidiu com a do Governo', vit: '% de votações vencidas pela orientação', ades: '% médio dos votantes que seguiram a orientação', sim: '% das orientações que foram Sim', n: 'quantidade de votações com orientação Sim ou Não' };
  const desenhar = () => {
    document.getElementById('oDesc').textContent = desc[st.m];
    const val = (f, c) => { const x = O.m[f]?.[c]; if (!x || x.n < st.min) return [null, x?.n ?? 0]; return [st.m === 'n' ? x.n : x[st.m], x.n]; };
    const fontes = O.fontes.filter(f => O.m[f]).sort((a, b) => (a.startsWith('P:') - b.startsWith('P:')) || ((O.m[b].Todas?.n || 0) - (O.m[a].Todas?.n || 0)));
    const maxN = Math.max(...fontes.map(f => O.m[f].Todas?.n || 0));
    document.getElementById('tO').innerHTML = `<div class="scroll"><table class="t heat"><thead><tr><th scope="col">Orientação</th>${cats.map(c => `<th scope="col" class="v">${esc(c === 'Todas' ? 'Todos os temas' : c)}</th>`).join('')}</tr></thead><tbody>
${fontes.map(f => `<tr><th scope="row" style="text-align:left;font-size:14px;color:#13201A;white-space:nowrap">${esc(O.nomes[f])}${f.startsWith('P:') ? '' : ' <span class="chip n" style="font-size:10.5px">liderança</span>'}</th>${cats.map(c => { const [v, n] = val(f, c); return st.m === 'n' ? `<td class="h" style="${calor(v == null ? null : 50 + 50 * v / maxN)}">${v ?? '–'}</td>` : celula(v, n); }).join('')}</tr>`).join('')}
</tbody></table></div>`;
  };
  document.getElementById('oM').onchange = e => { st.m = e.target.value; desenhar(); };
  document.getElementById('oN').onchange = e => { st.min = +e.target.value; desenhar(); };
  document.getElementById('exp').onclick = () => { const linhas = []; for (const f of O.fontes) for (const c of cats) { const x = O.m[f]?.[c]; if (x) linhas.push({ fonte: O.nomes[f], tema: c, ...x }); }
    baixarCSV(`orientacoes-por-tema-${D.casa}.csv`, [{ titulo: 'orientacao', valor: 'fonte' }, { titulo: 'tema', valor: 'tema' }, { titulo: 'votacoes', valor: 'n' }, { titulo: 'orientou_sim', valor: 'sim' }, { titulo: 'taxa_vitoria', valor: 'vit' }, { titulo: 'adesao', valor: 'ades' }, { titulo: 'concordancia_governo', valor: 'gov' }, { titulo: 'concordancia_fpa', valor: 'fpa' }], linhas); };
  desenhar();
}

const linkPrev = id => '#/previsao?prop=' + encodeURIComponent(id);
const linkProp = id => '#/proposicao/' + encodeURIComponent(id);
const acomp = id => D.pos?.acompanhadas?.[id] || null;
const PRIO = { alta: ['Prioridade alta', 'rd'], media: ['Prioridade média', 'am'], baixa: ['Prioridade baixa', 'n'] };
const chipsInteresse = a => (a ? `${a.interesse ? `<span class="chip g">${esc(a.interesse)}</span> ` : ''}${PRIO[a.prioridade] ? `<span class="chip ${PRIO[a.prioridade][1]}">${PRIO[a.prioridade][0]}</span>` : ''}` : '');
const interessesUsados = () => [...new Set(Object.values(D.pos?.acompanhadas || {}).map(a => a.interesse).filter(Boolean))].sort();

// ---------- PROPOSIÇÕES ----------
function vProposicoes() {
  const p = params();
  const st = { q: '', tema: '', f: p.get('f') || '', vot: '', int: p.get('int') || '' };
  const temas = D.meta.taxonomia.concat('Outros temas do agro');
  $view.innerHTML = `
<div class="head"><div><div class="contexto">${D.T.nome}. A posição vale para a proposição inteira e entra no cálculo dos índices na próxima atualização.</div><h1>Proposições</h1></div>
<div style="display:flex;gap:8px;flex-wrap:wrap">${POS.logado() ? '<button class="btn" id="btnRecalc">Recalcular índices agora</button>' : '<button class="btn ouro" id="btnEntrar2">Entrar para editar</button>'}<button class="btn" id="exp">Exportar CSV</button></div></div>
${POS.ehLocal() ? '<p class="aviso">Modo de demonstração: fora do Netlify, as posições ficam guardadas só neste navegador.</p>' : ''}
<section class="pnl"><div id="resumo"></div></section>
<div class="filters">
<label class="field" style="flex:1 1 260px">Buscar<input type="search" id="fQ" placeholder="Número, ano ou palavra da ementa"></label>
<label class="field">Tema<select id="fT"><option value="">Todos</option>${opts(temas)}</select></label>
<label class="field">Posição da FPA<select id="fF"><option value="">Todas</option>${opts([['sem', 'Sem posição'], ['favoravel', 'Favorável'], ['contraria', 'Contrária'], ['indiferente', 'Indiferente'], ['pauta', 'Na pauta das próximas sessões']], st.f)}</select></label>
<label class="field">Votações<select id="fV"><option value="">Todas</option><option value="com">Já votadas</option><option value="sem">Ainda não votadas</option></select></label>
<label class="field">Tema de interesse<select id="fI"><option value="">Todas</option><option value="*">Só as acompanhadas pela equipe</option>${opts(interessesUsados(), st.int)}</select></label>
</div>
<details class="pnl" id="addBox"><summary style="cursor:pointer;font-weight:600">Acompanhar outra proposição</summary>
<div class="filters" style="margin-top:12px">
<label class="field">Tipo<input type="text" id="aS" placeholder="PL" style="width:90px"></label>
<label class="field">Número<input type="text" id="aN" placeholder="2159" style="width:110px"></label>
<label class="field">Ano<input type="text" id="aA" placeholder="2021" style="width:90px"></label>
<label class="field" style="flex:1 1 220px">Tema de interesse<input type="text" id="aI" list="aIL" placeholder="Ex.: Licenciamento ambiental"><datalist id="aIL">${[...new Set([...interessesUsados(), ...temas])].map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
<label class="field">Prioridade<select id="aP"><option value="">–</option><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option></select></label>
<button class="btn pri" id="aBusca" type="button">Buscar e adicionar</button></div>
<p class="sub" id="aMsg"></p></details>
<section class="pnl flush"><div id="tP"></div></section>`;
  const naPauta = new Set(sessoesTodas().flatMap(x => x.itens.map(i => i.chave)));
  const desenhar = () => {
    const todas = todasProposicoes();
    const cont = { favoravel: 0, contraria: 0, indiferente: 0 }; for (const x of todas) { const o = posProp(x.id); if (o) cont[o.pos]++; }
    const sem = todas.length - cont.favoravel - cont.contraria - cont.indiferente;
    document.getElementById('resumo').innerHTML = `<div class="pnl-h"><div><h2>${todas.length} proposições acompanhadas</h2><div class="sub">Do agro na ${D.T.curto}, votadas desde ${D.meta.anos[0]}, em pauta ou adicionadas pela equipe</div></div>
<div class="legend">${[['Favorável', cont.favoravel, '#2F8F5B'], ['Contrária', cont.contraria, '#A8323E'], ['Indiferente', cont.indiferente, '#8C8F7A'], ['Sem posição', sem, '#C9CBBB']].map(([t, n, c]) => `<span><i style="background:${c}"></i>${t}: <b>${n}</b></span>`).join('')}</div></div>
<div class="resumo-pos" style="margin-top:12px">${[[cont.favoravel, '#2F8F5B'], [cont.contraria, '#A8323E'], [cont.indiferente, '#8C8F7A'], [sem, '#E1E3D6']].map(([n, c]) => n ? `<span style="flex:${n};background:${c}"></span>` : '').join('')}</div>`;
    const ls = todas.filter(x => {
      const o = posProp(x.id);
      if (st.f === 'sem' && o) return false; if (['favoravel', 'contraria', 'indiferente'].includes(st.f) && o?.pos !== st.f) return false; if (st.f === 'pauta' && !naPauta.has(x.id)) return false;
      if (st.tema && !(x.temas || []).includes(st.tema)) return false;
      if (st.int === '*' && !acomp(x.id)) return false; if (st.int && st.int !== '*' && acomp(x.id)?.interesse !== st.int) return false; if (st.vot === 'com' && !x.votacoes) return false; if (st.vot === 'sem' && x.votacoes) return false;
      return !st.q || norm(x.rotulo + ' ' + x.ementa).includes(norm(st.q));
    });
    tabela(document.getElementById('tP'), { linhas: ls, limite: 300, vazio: 'Nenhuma proposição com esses filtros.', clique: x => location.hash = linkProp(x.id), colunas: [
      { t: 'Proposição', v: x => x.rotulo, w: '42%', h: x => `<div style="font-weight:600"><a href="${linkProp(x.id)}">${esc(x.rotulo)}</a> ${chipsInteresse(acomp(x.id))}${naPauta.has(x.id) ? ' <span class="chip am">em pauta</span>' : ''}${x.manual ? ' <span class="chip n">adicionada</span>' : ''}</div><div class="ementa" style="font-size:13px">${esc(x.ementa)}</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><a class="btn peq" href="${linkProp(x.id)}">Tramitação e detalhes</a><a class="btn peq" href="${linkPrev(x.id)}">Prever placar</a></div>` },
      { t: 'Tema', v: x => x.temas?.[0] || '', h: x => `<span style="font-size:13px">${esc((x.temas || []).join(', ') || '–')}</span>` },
      { t: 'Última votação', v: x => x.ultima?.data || '', h: x => (x.ultima ? `<a href="#/votacao/${encodeURIComponent(x.ultima.id)}">${dataBR(x.ultima.data)}</a><div>${chipRes(x.ultima)}</div>` : '<span class="muted">não votada</span>') },
      { t: 'Posição da FPA', v: x => posProp(x.id)?.pos || '', h: x => { const o = posProp(x.id); const nuc = !o && x.nucleo ? `<div class="quem">Núcleo votou <b>${x.nucleo.pos === 'S' ? 'Sim' : 'Não'}</b> no mérito em ${dataBR(x.nucleo.data)} (${x.nucleo.sim} a ${x.nucleo.nao})</div>` : ''; return posSeg('prop', x.id, o?.pos, { rotulo: x.rotulo, ementa: x.ementa }) + quem(o) + nuc; } }] });
    ligarPosicoes(document.getElementById('tP'), desenhar);
  };
  const bind = (id, k, ev = 'change') => document.getElementById(id).addEventListener(ev, e => { st[k] = e.target.value; desenhar(); });
  bind('fQ', 'q', 'input'); bind('fT', 'tema'); bind('fF', 'f'); bind('fV', 'vot'); bind('fI', 'int');
  document.getElementById('btnEntrar2')?.addEventListener('click', abrirLogin);
  document.getElementById('btnRecalc')?.addEventListener('click', async e => { e.target.disabled = true; try { await POS.salvar(D.casa, { acao: 'recalcular', chave: 'build' }); alert('Atualização iniciada. Os índices ficam prontos em alguns minutos.'); } catch (er) { alert(er.message); } e.target.disabled = false; });
  document.getElementById('aBusca').onclick = async () => {
    const sg = document.getElementById('aS').value.trim().toUpperCase(), n = document.getElementById('aN').value.trim(), an = document.getElementById('aA').value.trim(), msg = document.getElementById('aMsg');
    if (!POS.logado()) { abrirLogin(); return; }
    if (!sg || !n || !an) { msg.textContent = 'Informe tipo, número e ano.'; return; }
    msg.textContent = 'Buscando…';
    let chave = null, ementa = '';
    try {
      if (D.casa === 'camara') { const j = await api('camara', `/proposicoes?siglaTipo=${encodeURIComponent(sg)}&numero=${encodeURIComponent(n)}&ano=${encodeURIComponent(an)}`); const x = j.dados?.[0]; if (x) { chave = String(x.id); ementa = x.ementa; } }
      else { const j = await api('senado', `/processo?sigla=${encodeURIComponent(sg)}&numero=${encodeURIComponent(n)}&ano=${encodeURIComponent(an)}`); const x = Array.isArray(j) ? j[0] : null; if (x) { chave = String(x.codigoMateria || x.id); ementa = x.ementa || ''; } }
    } catch {}
    if (!chave) { chave = `${sg}-${n}-${an}`; msg.textContent = 'Não encontrei na API agora; a proposição foi adicionada só com o número.'; } else msg.textContent = 'Adicionada.';
    try { D.pos = await POS.salvar(D.casa, { tipo: 'acompanhar', chave, rotulo: `${sg} ${n}/${an}`, ementa, interesse: document.getElementById('aI').value.trim(), prioridade: document.getElementById('aP').value }); desenhar(); } catch (e) { msg.textContent = e.message; }
  };
  document.getElementById('exp').onclick = () => baixarCSV(`proposicoes-${D.casa}.csv`, [{ titulo: 'proposicao', valor: 'rotulo' }, { titulo: 'ementa', valor: 'ementa' }, { titulo: 'temas', valor: x => (x.temas || []).join(', ') },
    { titulo: 'ultima_votacao', valor: x => x.ultima?.data || '' }, { titulo: 'posicao_fpa', valor: x => POS.POS_TXT[posProp(x.id)?.pos] || '' }, { titulo: 'registrado_por', valor: x => posProp(x.id)?.autor || '' }, { titulo: 'tema_de_interesse', valor: x => acomp(x.id)?.interesse || '' }, { titulo: 'prioridade', valor: x => acomp(x.id)?.prioridade || '' }, { titulo: 'nota', valor: x => posProp(x.id)?.nota || '' }], todasProposicoes());
  desenhar();
}

// ---------- PROPOSIÇÃO (detalhe, tramitação e acompanhamento) ----------
function siteOficial(id) {
  if (!/^\d+$/.test(String(id))) return null;
  return D.casa === 'camara' ? `https://www.camara.leg.br/propostas-legislativas/${id}` : `https://www25.senado.leg.br/web/atividade/materias/-/materia/${id}`;
}
// procura recursivamente listas de objetos (respostas do Senado variam de formato)
function acharObjs(o, f, out = []) { if (Array.isArray(o)) o.forEach(x => acharObjs(x, f, out)); else if (o && typeof o === 'object') { if (f(o)) out.push(o); Object.values(o).forEach(x => acharObjs(x, f, out)); } return out; }
async function idCamara(x) {
  if (/^\d+$/.test(String(x.id))) return String(x.id);
  const m = String(x.rotulo || '').match(/([A-Za-z]+)\s*(\d+)\s*\/\s*(\d{4})/); if (!m) return null;
  const j = await api('camara', `/proposicoes?siglaTipo=${m[1].toUpperCase()}&numero=${m[2]}&ano=${m[3]}`); return j.dados?.[0] ? String(j.dados[0].id) : null;
}
async function tramitacao(x) {
  if (D.casa === 'camara') {
    const id = await idCamara(x); if (!id) throw new Error('Proposição não encontrada nos dados da Câmara.');
    const [t, d] = await Promise.all([api('camara', `/proposicoes/${id}/tramitacoes`), api('camara', `/proposicoes/${id}`).catch(() => null)]);
    const st = d?.dados?.statusProposicao;
    return { id, situacao: st ? { texto: st.descricaoSituacao || st.descricaoTramitacao, orgao: st.siglaOrgao, data: st.dataHora, despacho: st.despacho } : null,
      itens: (t.dados || []).map(e => ({ data: e.dataHora, orgao: e.siglaOrgao, texto: e.descricaoTramitacao, detalhe: e.despacho, situacao: e.descricaoSituacao, url: e.url })).sort((a, b) => String(b.data).localeCompare(String(a.data))) };
  }
  let cod = /^\d+$/.test(String(x.id)) ? String(x.id) : null, proc = null;
  const m = String(x.rotulo || '').match(/([A-Za-z]+)\s*(\d+)\s*\/\s*(\d{4})/);
  const lista = await api('senado', cod ? `/processo?codigoMateria=${cod}` : m ? `/processo?sigla=${m[1].toUpperCase()}&numero=${m[2]}&ano=${m[3]}` : '/processo?codigoMateria=0').catch(() => null);
  const p0 = Array.isArray(lista) ? lista[0] : acharObjs(lista, o => o.idProcesso || o.id && o.identificacao)[0];
  if (p0) { cod = cod || String(p0.codigoMateria || ''); proc = await api('senado', `/processo/${p0.idProcesso || p0.id}`).catch(() => null); }
  if (!proc) throw new Error('Tramitação não encontrada nos dados do Senado.');
  const infos = acharObjs(proc, o => o.data && (o.descricao || o.texto) && !o.idProcesso);
  const vistos = new Set();
  const itens = infos.map(e => ({ data: e.data, orgao: e.colegiado?.sigla || e.siglaColegiado || e.ente?.sigla || e.siglaEnte || '', texto: e.descricao || e.texto, detalhe: e.situacao?.descricao || '' }))
    .filter(e => { const k = e.data + e.texto; if (vistos.has(k)) return false; vistos.add(k); return true; }).sort((a, b) => String(b.data).localeCompare(String(a.data)));
  const sit = acharObjs(proc, o => o.situacaoAtual || o.descricaoSituacao)[0];
  return { id: cod, situacao: sit ? { texto: sit.situacaoAtual?.descricao || sit.descricaoSituacao || '', orgao: '', data: '' } : null, itens };
}
function vProposicao(arg) {
  const x = todasProposicoes().find(y => String(y.id) === arg) || { id: arg, rotulo: arg, ementa: '', temas: [], cats: [], votacoes: 0, ultima: null };
  const o = posProp(x.id), a = acomp(x.id), url = siteOficial(x.id);
  const vots = D.votacoes.filter(v => String(v.prop?.id) === String(x.id)).sort((p, q) => q.data.localeCompare(p.data));
  const temasSug = [...new Set([...interessesUsados(), ...D.meta.taxonomia])];
  $view.innerHTML = `
<div class="head"><div><div class="contexto"><a href="#/proposicoes">Proposições</a> · ${D.T.nome}</div><h1>${esc(x.rotulo)}</h1></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn ouro" href="${linkPrev(x.id)}">Prever placar</a>${url ? `<a class="btn" href="${url}" target="_blank" rel="noopener">Abrir no site ${D.casa === 'camara' ? 'da Câmara' : 'do Senado'}</a>` : ''}</div></div>
<div class="cols">
<section class="pnl c1"><h2>Resumo</h2><p style="margin:8px 0">${esc(x.ementa || 'Ementa não disponível.')}</p>
<div class="sub">${esc([(x.temas || []).join(', '), (x.cats || []).join(', ')].filter(Boolean).join(' · ') || 'Sem tema identificado')}</div>
<h3 style="margin-top:16px">Posição da FPA</h3>${posSeg('prop', x.id, o?.pos, { rotulo: x.rotulo, ementa: x.ementa })}${quem(o)}
${!o && x.nucleo ? `<div class="quem">Núcleo votou <b>${x.nucleo.pos === 'S' ? 'Sim' : 'Não'}</b> no mérito em ${dataBR(x.nucleo.data)} (${x.nucleo.sim} a ${x.nucleo.nao})</div>` : ''}</section>
<section class="pnl c2"><h2>Acompanhamento</h2><div class="sub">Marque o tema de interesse da FPA para filtrar e organizar a lista de proposições.</div>
<form id="fAc" class="filters" style="margin-top:12px;padding:0;border:0;background:none;box-shadow:none">
<label class="field" style="flex:1 1 220px">Tema de interesse<input type="text" id="acI" list="acIL" value="${esc(a?.interesse || '')}" placeholder="Ex.: Marco temporal"><datalist id="acIL">${temasSug.map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
<label class="field">Prioridade<select id="acP"><option value="">–</option>${opts([['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']], a?.prioridade || '')}</select></label>
<label class="field" style="flex:1 1 100%">Observação<input type="text" id="acN" value="${esc(a?.nota || '')}" placeholder="Ex.: aguardar parecer do relator na CAPADR"></label>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" type="submit">${a ? 'Salvar acompanhamento' : 'Acompanhar esta proposição'}</button>${a ? '<button class="btn" type="button" id="acX">Parar de acompanhar</button>' : ''}</div></form>
${a ? `<div class="quem">${esc(a.autor || '')}, ${dataBR(a.em)}</div>` : ''}<p class="sub" id="acMsg"></p></section>
</div>
<section class="pnl"><div class="pnl-h"><div><h2>Tramitação</h2><div class="sub">Direto dos dados abertos ${D.casa === 'camara' ? 'da Câmara' : 'do Senado'}, do andamento mais recente ao mais antigo</div></div></div>
<div id="tram"><p class="muted">Carregando tramitação…</p></div></section>
<section class="pnl flush"><div class="card-h"><div><h2>Votações nominais</h2><div class="sub">${vots.length ? `${vots.length} votação${vots.length > 1 ? 'ões' : ''} registrada${vots.length > 1 ? 's' : ''}` : 'Nenhuma votação nominal registrada para esta proposição'}</div></div></div><div id="tV"></div></section>`;
  ligarPosicoes(document.getElementById('view'));
  if (vots.length) tabela(document.getElementById('tV'), { linhas: vots, clique: v => location.hash = '#/votacao/' + v.id, colunas: [
    { t: 'Data', v: v => v.data, h: v => dataBR(v.data) }, { t: 'Votação', h: v => `<span style="font-size:13px">${esc(v.descricao || '')}</span>`, w: '50%' }, { t: 'Órgão', h: v => esc(v.orgao) }, { t: 'FPA', h: v => chipRes(v) }] });
  const salvarAc = async extra => { if (!POS.logado()) return abrirLogin(); try { D.pos = await POS.salvar(D.casa, { tipo: 'acompanhar', chave: x.id, rotulo: x.rotulo, ementa: x.ementa, ...extra }); render(); } catch (e) { document.getElementById('acMsg').textContent = e.message; } };
  document.getElementById('fAc').onsubmit = e => { e.preventDefault(); salvarAc({ interesse: document.getElementById('acI').value.trim(), prioridade: document.getElementById('acP').value, nota: document.getElementById('acN').value.trim() }); };
  document.getElementById('acX')?.addEventListener('click', () => salvarAc({ remover: true }));
  const el = document.getElementById('tram');
  tramitacao(x).then(t => {
    if (!document.body.contains(el)) return;
    const n0 = 12, linha = e => `<li><div class="tr-d">${e.data ? dataBR(String(e.data).slice(0, 10)) : ''}${e.orgao ? `<span class="chip n">${esc(e.orgao)}</span>` : ''}</div><div><div>${esc(e.texto || '')}</div>${e.detalhe && e.detalhe !== e.texto ? `<div class="sub">${esc(e.detalhe)}</div>` : ''}${e.url ? `<a class="sub" href="${esc(e.url)}" target="_blank" rel="noopener">documento</a>` : ''}</div></li>`;
    el.innerHTML = `${t.situacao?.texto ? `<div class="tr-sit"><span class="muted">Situação atual</span><b>${esc(t.situacao.texto)}</b>${t.situacao.orgao ? ` <span class="chip n">${esc(t.situacao.orgao)}</span>` : ''}</div>` : ''}
${t.itens.length ? `<ol class="tram">${t.itens.slice(0, n0).map(linha).join('')}</ol>${t.itens.length > n0 ? `<button class="btn peq" id="trMais">Ver os ${t.itens.length} andamentos</button>` : ''}` : '<p class="muted">Sem andamentos publicados.</p>'}`;
    document.getElementById('trMais')?.addEventListener('click', e => { el.querySelector('ol').innerHTML = t.itens.map(linha).join(''); e.target.remove(); });
  }).catch(e => { if (document.body.contains(el)) el.innerHTML = `<p class="muted">Não foi possível carregar a tramitação agora (${esc(e.message)}).${url ? ` <a href="${url}" target="_blank" rel="noopener">Ver no site oficial</a>.` : ''}</p>`; });
}

// ---------- PAUTA ----------
function vPauta(arg) {
  const lista = sessoesTodas();
  const sel = lista.find(x => x.id === arg) || lista[0];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const quando = x => { const d = new Date(x.data + 'T12:00:00'); return `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()]}, ${d.getDate()} ${MES[d.getMonth()]}${x.hora ? ', ' + x.hora : ''}`; };
  $view.innerHTML = `
<div class="head"><div><div class="contexto">${D.T.nome}. Pauta publicada nas próximas três semanas${D.casa === 'camara' ? ', no plenário e nas comissões acompanhadas' : ''}, mais as sessões cadastradas pela equipe.</div><h1>Pauta</h1></div>
<button class="btn ouro" id="novaSessao">Cadastrar sessão</button></div>
<form class="pnl" id="formSessao" hidden>
<h2>Cadastrar sessão</h2><div class="sub">Use quando a ordem do dia sair antes de aparecer nos dados abertos. Digite as proposições uma por linha, no formato PL 2159/2021.</div>
<div class="filters" style="margin-top:12px"><label class="field">Data<input type="date" id="sData" required></label><label class="field" style="flex:1 1 260px">Título<input type="text" id="sTit" placeholder="Sessão deliberativa extraordinária"></label></div>
<label class="field" style="margin-top:10px">Proposições<textarea id="sItens" placeholder="PL 2159/2021&#10;PLP 22/2025"></textarea></label>
<div style="display:flex;gap:8px;margin-top:12px"><button class="btn pri" type="submit">Salvar sessão</button><button class="btn" type="button" id="sCancela">Cancelar</button></div></form>
${lista.length ? `<div class="pauta">
<nav class="lista-sessoes" aria-label="Sessões">${lista.map(x => { const sem = x.itens.filter(i => !posProp(i.chave)).length; return `<a href="#/pauta/${encodeURIComponent(x.id)}" class="${x === sel ? 'on' : ''}"><div style="font-weight:600">${quando(x)}</div><div class="muted" style="font-size:13px">${esc(x.orgao === 'PLEN' ? 'Plenário' : x.orgao)} · ${x.itens.length} itens${sem ? ` · <span style="color:var(--con-d)">${sem} sem posição</span>` : ''}${x.manual ? ' · cadastrada' : ''}</div></a>`; }).join('')}</nav>
<div style="display:flex;flex-direction:column;gap:14px">
<div class="pnl-h"><div><h2>${esc(sel.titulo)}</h2><div class="sub">${quando(sel)} · ${esc(sel.orgao === 'PLEN' ? 'Plenário' : sel.orgao)}${sel.manual ? ` · cadastrada por ${esc(sel.autor || 'equipe')}` : ''}</div></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ouro" id="btnBoletim">Boletim para WhatsApp</button>${sel.manual && POS.logado() ? '<button class="btn peq" id="delSessao">Remover sessão</button>' : ''}</div></div>
${sel.itens.map((it, i) => itemPauta(it, i)).join('')}
</div></div>` : '<div class="pnl empty">Nenhuma sessão com pauta publicada. Quando a ordem do dia sair, cadastre a sessão aqui.</div>'}`;
  ligarPosicoes(document.getElementById('view'));
  document.querySelectorAll('[data-prever]').forEach(b => b.onclick = () => { const o = posProp(b.dataset.prever); location.hash = linkPrev(b.dataset.prever) + `&rotulo=${encodeURIComponent(b.dataset.rotulo)}`; });
  document.querySelectorAll('form[data-dest]').forEach(f => f.onsubmit = async e => {
    e.preventDefault(); if (!POS.logado()) { abrirLogin(); return; }
    const pos = f.querySelector('select').value;
    try { D.pos = await POS.salvar(D.casa, { tipo: 'destaque', chave: f.dataset.dest, texto: f.querySelector('[name=texto]').value, bancada: f.querySelector('[name=bancada]').value, pos }); render(); } catch (er) { alert(er.message); }
  });
  document.querySelectorAll('[data-deldest]').forEach(b => b.onclick = async () => { if (!POS.logado()) return abrirLogin(); const [ch, id] = b.dataset.deldest.split('|'); D.pos = await POS.salvar(D.casa, { tipo: 'destaque', chave: ch, remover: id }); render(); });
  document.querySelectorAll('[data-destauto]').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = async () => {
    if (!POS.logado()) return abrirLogin(); const [ch, id, rot] = g.dataset.destauto.split('|');
    D.pos = await POS.salvar(D.casa, { tipo: 'destaque', chave: ch, id, texto: rot, bancada: '', pos: b.dataset.v }); render();
  }));
  const form = document.getElementById('formSessao');
  document.getElementById('novaSessao').onclick = () => { if (!POS.logado()) return abrirLogin(); form.hidden = false; document.getElementById('sData').focus(); };
  document.getElementById('sCancela').onclick = () => { form.hidden = true; };
  form.onsubmit = async e => {
    e.preventDefault();
    const conhecidas = todasProposicoes();
    const itens = document.getElementById('sItens').value.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => {
      const k = norm(l).replace(/\s+/g, ' '); const p = conhecidas.find(x => norm(x.rotulo).replace(/\s+/g, ' ') === k);
      return p ? { chave: p.id, rotulo: p.rotulo, ementa: p.ementa } : { chave: l.toUpperCase().replace(/[^A-Z0-9]+/g, '-'), rotulo: l.toUpperCase(), ementa: '' };
    });
    const data = document.getElementById('sData').value, chave = data + '-' + Math.random().toString(36).slice(2, 6);
    try { D.pos = await POS.salvar(D.casa, { tipo: 'sessao', chave, data, titulo: document.getElementById('sTit').value || 'Sessão deliberativa', itens }); location.hash = '#/pauta/m-' + chave; } catch (er) { alert(er.message); }
  };
  document.getElementById('btnBoletim')?.addEventListener('click', () => abrirBoletim(sel));
  document.getElementById('delSessao')?.addEventListener('click', async () => { if (!confirm('Remover esta sessão cadastrada?')) return; D.pos = await POS.salvar(D.casa, { tipo: 'sessao', chave: sel.chaveManual, remover: true }); location.hash = '#/pauta'; });
}

// ---------- boletim para WhatsApp ----------
function textoBoletim(sess, op) {
  const d = new Date(sess.data + 'T12:00:00');
  const DIA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  const ORI = { favoravel: ['✅', 'SIM'], contraria: ['❌', 'NÃO'], indiferente: ['⚪', 'LIBERADO'] };
  const curto = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t);
  const L = [`*🌾 FPA | ORIENTAÇÃO DE VOTO*`, `*${D.T.nome} · ${sess.orgao === 'PLEN' ? 'Plenário' : sess.orgao}*`, `📅 ${DIA[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}${sess.hora ? ` às ${sess.hora.replace(':', 'h')}` : ''}`];
  if (sess.titulo) L.push(`_${sess.titulo}_`);
  L.push('');
  let n = 0;
  for (const it of sess.itens) {
    const o = posProp(it.chave); if (op.soPos && !o) continue; n++;
    const [ic, tx] = ORI[o?.pos] || ['⏳', 'EM ANÁLISE'];
    L.push(`*${n}. ${it.rotulo}*`);
    if (op.ementa && it.ementa) L.push(curto(it.ementa, 150));
    if (op.relator && it.relator) L.push(`Relator: ${it.relator}`);
    L.push(`${ic} *FPA: ${tx}*`);
    if (o?.nota) L.push(`_${o.nota}_`);
    if (op.dest) {
      const ds = D.pos?.destaques?.[it.chave] || [];
      for (const x of ds) L.push(`    ↳ ${x.bancada ? x.bancada + ': ' : ''}${curto(x.texto || 'Destaque', 80)} → ${x.pos === 'S' ? '✅ *SIM*' : '❌ *NÃO*'}`);
    }
    L.push('');
  }
  if (!n) L.push('_Nenhum item com orientação definida ainda._', '');
  L.push('━━━━━━━━━━━━━━', '✅ Sim   ❌ Não   ⚪ Liberado   ⏳ Em análise', '_Frente Parlamentar da Agropecuária_');
  return L.join('\n');
}
function zapParaHTML(t) {
  return esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1<i>$2</i>').replace(/\n/g, '<br>');
}
function abrirBoletim(sess) {
  const dlg = document.getElementById('dlgBoletim');
  const op = () => ({ ementa: document.getElementById('bEmenta').checked, dest: document.getElementById('bDest').checked, relator: document.getElementById('bRelator').checked, soPos: document.getElementById('bSoPos').checked });
  let texto = '';
  const atualizar = () => { texto = textoBoletim(sess, op()); document.getElementById('bPrevia').innerHTML = zapParaHTML(texto); document.getElementById('bZap').href = 'https://wa.me/?text=' + encodeURIComponent(texto); document.getElementById('bMsg').textContent = ''; };
  ['bEmenta', 'bDest', 'bRelator', 'bSoPos'].forEach(id => document.getElementById(id).onchange = atualizar);
  document.getElementById('bCopiar').onclick = async () => { try { await navigator.clipboard.writeText(texto); document.getElementById('bMsg').textContent = 'Texto copiado.'; } catch { const ta = Object.assign(document.createElement('textarea'), { value: texto }); document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); document.getElementById('bMsg').textContent = 'Texto copiado.'; } };
  const sh = document.getElementById('bShare'); sh.hidden = !navigator.share; sh.onclick = () => navigator.share({ text: texto }).catch(() => {});
  document.getElementById('bFechar').onclick = () => dlg.close();
  atualizar(); dlg.showModal();
}

function itemPauta(it, i) {
  const o = posProp(it.chave), dests = D.pos?.destaques?.[it.chave] || [];
  const doAuto = id => dests.find(x => x.id === id);
  const manuais = dests.filter(x => !(it.destaques || []).some(a => a.id === x.id));
  const segSN = (atual, attrs) => `<div class="pos-seg" ${attrs} ${POS.logado() ? '' : 'aria-disabled="true"'}>${[['S', 'FPA vota Sim', 'fav'], ['N', 'FPA vota Não', 'con']].map(([v, t, c]) => `<button type="button" data-v="${v}" class="${c} ${atual === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  return `<article class="item">
<div class="item-h"><div><div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><span class="num muted">${i + 1}</span><h3 style="font-size:18px">${esc(it.rotulo)}</h3>${it.regime ? `<span class="chip n">${esc(it.regime)}</span>` : ''}</div>
<div class="ementa" style="margin-top:4px">${esc(it.ementa || 'Ementa não informada')}</div>${it.relator ? `<div class="quem" style="font-size:12.5px">Relator: ${esc(it.relator)}</div>` : ''}</div>
<div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">${posSeg('prop', it.chave, o?.pos, { rotulo: it.rotulo, ementa: it.ementa })}${quem(o)}<button class="btn peq" data-prever="${esc(it.chave)}" data-rotulo="${esc(it.rotulo)}">Prever placar</button></div></div>
<div class="destaques"><div style="font-weight:600;font-size:13.5px">Destaques e emendas</div>
${(it.destaques || []).map(d => `<div class="dest"><span>${esc(d.rotulo)} <span class="muted">${esc(d.ementa.slice(0, 140))}</span></span>${segSN(doAuto(d.id)?.pos, `data-destauto="${esc(it.chave)}|${esc(d.id)}|${esc(d.rotulo)}"`)}</div>`).join('')}
${manuais.map(d => `<div class="dest"><span><b>${esc(d.bancada || 'Destaque')}</b> ${esc(d.texto || '')} <span class="quem">${esc(d.autor)}</span></span><span style="display:flex;gap:8px;align-items:center"><span class="chip ${d.pos === 'S' ? 'fav' : 'con'}">${d.pos === 'S' ? 'FPA vota Sim' : 'FPA vota Não'}</span>${POS.logado() ? `<button class="btn peq" data-deldest="${esc(it.chave)}|${esc(d.id)}">Remover</button>` : ''}</span></div>`).join('')}
${!(it.destaques || []).length && !manuais.length ? '<div class="muted" style="font-size:13px">Nenhum destaque registrado.</div>' : ''}
${POS.logado() ? `<details><summary style="cursor:pointer;font-size:13.5px;color:var(--mata3);font-weight:600">Adicionar destaque</summary><form class="filters" style="margin-top:10px" data-dest="${esc(it.chave)}"><label class="field" style="flex:0 1 160px">Bancada<input type="text" name="bancada" placeholder="PT"></label><label class="field" style="flex:1 1 240px">Destaque<input type="text" name="texto" placeholder="Supressão do art. 3º" required></label><label class="field">Voto da FPA<select><option value="S">Sim</option><option value="N">Não</option></select></label><button class="btn peq" type="submit">Adicionar destaque</button></form></details>` : ''}
</div></article>`;
}

// ---------- INDICAÇÃO DE AUTOR OU RELATOR ----------
function vIndicacao() {
  const sa = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lex = D.meta.lexico || { categorias: {}, agro: {} };
  const props = todasProposicoes();
  const st = { texto: '', universo: 'PLEN', papel: 'relator', soAliados: true, pesos: { tema: 30, fala: 15, alinh: 25, cargo: 10, aut: 15, pres: 5 } };
  $view.innerHTML = `
<div class="head"><div><div class="contexto">${D.T.nome}. O sistema lê a descrição, identifica os temas e cruza com o que cada ${D.T.singMin} já propôs, como vota e onde tem cargo.</div><h1>Indicação de autor ou relator</h1></div></div>
<div class="cols">
<section class="pnl c2">
<h2>Descreva o projeto</h2><div class="sub">Cole a ementa, a justificativa ou um resumo da ideia. Também dá para partir de uma proposição já acompanhada.</div>
<label class="field" style="margin-top:12px" for="iBusca">Partir de uma proposição (opcional)</label><div class="busca-ac" style="margin-top:4px"><input type="search" id="iBusca" placeholder="Digite o número ou uma palavra: PL 2159, bioinsumos, seguro rural" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="iSug"><div class="ac-lista" id="iSug" role="listbox" hidden></div></div>
<label class="field" style="margin-top:10px">Descrição<textarea id="iTexto" style="min-height:130px" placeholder="Ex.: Cria linha de crédito com juros subsidiados para armazenagem de grãos em cooperativas de pequenos produtores, com garantia do Fundo Constitucional."></textarea></label>
<div id="iTemas" style="margin-top:10px"></div>
</section>
<section class="pnl c1">
<h2>Onde e para quê</h2>
<label class="field" style="margin-top:10px">Indicação para<select id="iPapel"><option value="relator">Relatoria</option><option value="autor">Autoria de projeto</option></select></label>
<label class="field" style="margin-top:10px">Colegiado<select id="iU"><option value="PLEN">Plenário (todos os ${D.T.pluralMin})</option>${opts(D.comissoes.map(c => [c.sigla, `${c.sigla}: ${c.nome}`]))}</select></label>
<label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:14px"><input type="checkbox" id="iAliados" checked> Só quem tem alinhamento ao agro de 65 ou mais</label>
<h3 style="margin-top:18px">Pesos</h3>
${[['tema', 'Afinidade com o tema (projetos de autoria)'], ['fala', 'Fala sobre o tema (discursos nos últimos 12 meses)'], ['alinh', 'Alinhamento com a FPA nos temas'], ['cargo', 'Posição estratégica (cargo, FPA)'], ['aut', 'Índice de autoridade'], ['pres', 'Presença nas votações']].map(([k, t]) => `<label class="field" style="margin-top:8px">${t}: <span id="pv-${k}">${st.pesos[k]}</span><input type="range" min="0" max="60" step="5" value="${st.pesos[k]}" data-peso="${k}"></label>`).join('')}
</section></div>
<section class="pnl flush"><div class="pnl-h"><div><h2 id="iTit">Indicados</h2><div class="sub" id="iSub">Escreva a descrição para ver a recomendação.</div></div><button class="btn" id="exp">Exportar CSV</button></div><div id="tI"></div></section>`;
  let ultimo = [];
  const detectar = texto => {
    const t = sa(texto), cats = {}, agro = {};
    for (const [c, ks] of Object.entries(lex.categorias)) for (const k of ks) { const n = t.split(sa(k)).length - 1; if (n) cats[c] = (cats[c] || 0) + n; }
    for (const [a, ks] of Object.entries(lex.agro)) for (const k of ks) { const n = t.split(sa(k)).length - 1; if (n) agro[a] = (agro[a] || 0) + n; }
    return { cats, agro };
  };
  const calc = () => {
    const { cats, agro } = detectar(st.texto);
    const nc = Object.keys(cats).length + Object.keys(agro).length;
    document.getElementById('iTemas').innerHTML = st.texto.trim() ? (nc ? `<div class="sub">Temas identificados:</div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${Object.keys(agro).map(a => `<span class="chip fav">${esc(a)}</span>`).join('')}${Object.keys(cats).map(c => `<span class="chip n">${esc(c)}</span>`).join('')}</div>` : '<p class="aviso">Nenhum tema reconhecido. Use termos como crédito rural, defensivos, licenciamento, tributação, ferrovia.</p>') : '';
    if (!st.texto.trim()) { document.getElementById('tI').innerHTML = ''; return; }
    const com = D.comissoes.find(c => c.sigla === st.universo);
    let universo = st.universo === 'PLEN' ? D.emExercicio : (com?.membros || []).map(m => ({ d: D.depById.get(m.id), cargo: m.cargo })).filter(x => x.d?.exercicio).map(x => ({ ...x.d, _cargo: x.cargo }));
    if (st.soAliados) universo = universo.filter(d => d.alinh != null && d.alinh >= 65);
    const cargoCom = new Map(); for (const c of D.comissoes) for (const m of c.membros) { const a = cargoCom.get(m.id) || []; a.push([c.sigla, m.cargo]); cargoCom.set(m.id, a); }
    const brutos = universo.map(d => {
      const au = d.autoria || { n: 0, cats: {}, agro: {} };
      let tema = 0; const porque = [];
      for (const [a, w] of Object.entries(agro)) { const n = au.agro?.[a] || 0; tema += n * w * 2; if (n) porque.push(`${n} ${n === 1 ? 'projeto' : 'projetos'} em ${a}`); }
      for (const [c, w] of Object.entries(cats)) { const n = au.cats?.[c] || 0; tema += n * w; if (n && !Object.keys(agro).length) porque.push(`${n} ${n === 1 ? 'projeto' : 'projetos'} em ${c}`); }
      const ts = Object.keys(agro).map(a => d.temas?.[a]).filter(Boolean);
      const ok = ts.reduce((s, x) => s + x[0], 0), n = ts.reduce((s, x) => s + x[1], 0);
      const alinh = d.alinh == null ? 50 : (ok + 6 * d.alinh / 100) / (n + 6) * 100;
      const cs = cargoCom.get(d.id) || [];
      const cargoAqui = d._cargo || null, presid = /presid/i.test(cargoAqui || ''), vice = /vice/i.test(cargoAqui || '');
      let cargo = (presid ? 100 : vice ? 80 : cargoAqui ? 60 : 0) + (d.fpa ? (/presid|vice|coord/i.test(d.fpa) ? 40 : 25) : 0) + (st.universo === 'PLEN' && cs.length ? 20 : 0);
      cargo = Math.min(100, cargo);
      if (cargoAqui && cargoAqui !== 'Titular') porque.push(`${cargoAqui} da ${st.universo}`);
      if (d.fpa) porque.push(d.fpa === 'Membro' ? 'membro da FPA' : `FPA: ${d.fpa}`);
      if (st.universo === 'PLEN' && cs.length) porque.push(`na ${cs.map(x => x[0]).slice(0, 2).join(' e ')}`);
      if (n >= 3) porque.push(`alinhamento ${Math.round(alinh)} no tema`);
      let fala = 0, nf = 0;
      for (const [a, w] of Object.entries(agro)) { const n = d.falas?.temas?.[a] || 0; fala += n * w * 2; nf += n; }
      for (const [c, w] of Object.entries(cats)) { const n = d.falas?.temas?.[c] || 0; fala += n * w; if (!Object.keys(agro).length) nf += n; }
      if (nf) porque.push(`citou o tema em ${nf} ${nf === 1 ? 'discurso' : 'discursos'}`);
      const autT = calcAutoridade().get(d.id)?.total; if (autT >= 70) porque.push(`autoridade ${autT}`);
      return { d, tema, fala, alinh, cargo, aut: autT ?? 50, pres: d.presGeral ?? 80, porque };
    });
    const maxT = Math.max(1, ...brutos.map(b => b.tema));
    const P = st.pesos, soma = Math.max(1, P.tema + P.fala + P.alinh + P.cargo + P.aut + P.pres);
    const maxF = Math.max(1, ...brutos.map(b => b.fala));
    const lista = brutos.map(b => ({ ...b, temaN: Math.round(100 * Math.sqrt(b.tema / maxT)), falaN: Math.round(100 * Math.sqrt(b.fala / maxF)) })).map(b => ({ ...b, score: Math.round((P.tema * b.temaN + P.fala * b.falaN + P.alinh * b.alinh + P.cargo * b.cargo + P.aut * b.aut + P.pres * b.pres) / soma) })).sort((a, b) => b.score - a.score);
    ultimo = lista;
    document.getElementById('iTit').textContent = `${st.papel === 'relator' ? 'Relatores' : 'Autores'} indicados${st.universo === 'PLEN' ? ' para o plenário' : ' na ' + st.universo}`;
    document.getElementById('iSub').textContent = `${lista.length} ${D.T.pluralMin} avaliados${st.soAliados ? ' (só aliados)' : ''}. A nota vai de 0 a 100 e combina os critérios com os pesos escolhidos.`;
    const barra = (v, c) => `<div style="display:flex;align-items:center;gap:6px"><span class="trilho" style="flex:1;height:8px"><span style="width:${Math.round(v)}%;background:${c}"></span></span><span class="num" style="width:26px;text-align:right;font-size:12.5px">${Math.round(v)}</span></div>`;
    tabela(document.getElementById('tI'), { linhas: lista, limite: 40, clique: x => location.hash = '#/deputado/' + x.d.id, vazio: 'Ninguém neste colegiado atende aos filtros.', colunas: [
      { t: '', h: x => `<span class="num" style="font-size:20px;color:var(--tinta3)">${lista.indexOf(x) + 1}</span>`, w: '3%' },
      { t: D.T.sing, v: x => x.d.nome, h: x => linkDep(x.d), w: '22%' },
      { t: 'Nota', v: x => x.score, h: x => `<span class="num" style="font-size:24px;font-weight:700;color:var(--mata)">${x.score}</span>` },
      { t: 'Projetos', v: x => x.temaN, h: x => barra(x.temaN, 'var(--mata3)'), w: '9%' }, { t: 'Falas', v: x => x.falaN, h: x => barra(x.falaN, '#5B6F8F'), w: '9%' }, { t: 'Alinhamento', v: x => x.alinh, h: x => barra(x.alinh, '#2F8F5B'), w: '11%' },
      { t: 'Posição', v: x => x.cargo, h: x => barra(x.cargo, '#B7791F'), w: '10%' }, { t: 'Autoridade', v: x => x.aut, h: x => barra(x.aut, '#7A4E9C'), w: '10%' }, { t: 'Presença', v: x => x.pres, h: x => barra(x.pres, '#8C8F7A'), w: '11%' },
      { t: 'Por quê', h: x => x.porque.slice(0, 4).map(p => `<span class="chip n" style="margin:0 4px 4px 0">${esc(p)}</span>`).join('') || '<span class="muted">sem destaque</span>' }] });
  };
  const deb = (() => { let t; return () => { clearTimeout(t); t = setTimeout(calc, 250); }; })();
  document.getElementById('iTexto').addEventListener('input', e => { st.texto = e.target.value; deb(); });
  const busca = document.getElementById('iBusca'), sug = document.getElementById('iSug');
  let achados = [], ativo = -1;
  const escolher = p => { busca.value = p.rotulo; sug.hidden = true; busca.setAttribute('aria-expanded', 'false'); document.getElementById('iTexto').value = p.ementa; st.texto = p.ementa; calc(); };
  const listar = () => {
    const q = norm(busca.value).trim(); if (q.length < 2) { sug.hidden = true; return; }
    const ps = q.split(/\s+/);
    achados = props.filter(p => { const t = norm(p.rotulo + ' ' + p.ementa); return ps.every(w => t.includes(w)); }).slice(0, 8); ativo = -1;
    sug.innerHTML = achados.map((p, i) => `<button type="button" role="option" data-i="${i}"><b>${esc(p.rotulo)}</b> <span class="muted">${esc(p.ementa.slice(0, 120))}</span></button>`).join('') || '<div class="empty" style="padding:12px">Nenhuma proposição encontrada.</div>';
    sug.hidden = false; busca.setAttribute('aria-expanded', 'true');
    sug.querySelectorAll('button').forEach(b => b.onclick = () => escolher(achados[+b.dataset.i]));
  };
  busca.addEventListener('input', listar);
  busca.addEventListener('keydown', e => {
    if (sug.hidden) return; const bs = [...sug.querySelectorAll('button')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ativo = (ativo + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length; bs.forEach((b, i) => b.classList.toggle('ativo', i === ativo)); }
    if (e.key === 'Enter' && achados.length) { e.preventDefault(); escolher(achados[Math.max(0, ativo)]); }
    if (e.key === 'Escape') sug.hidden = true;
  });
  document.addEventListener('click', e => { if (!e.target.closest('.busca-ac')) sug.hidden = true; });
  document.getElementById('iPapel').onchange = e => { st.papel = e.target.value; calc(); };
  document.getElementById('iU').onchange = e => { st.universo = e.target.value; calc(); };
  document.getElementById('iAliados').onchange = e => { st.soAliados = e.target.checked; calc(); };
  document.querySelectorAll('[data-peso]').forEach(r => r.oninput = () => { st.pesos[r.dataset.peso] = +r.value; document.getElementById('pv-' + r.dataset.peso).textContent = r.value; calc(); });
  document.getElementById('exp').onclick = () => baixarCSV('indicacao.csv', [{ titulo: 'posicao', valor: x => ultimo.indexOf(x) + 1 }, { titulo: D.T.singMin, valor: x => x.d.nome }, { titulo: 'partido', valor: x => x.d.partido }, { titulo: 'uf', valor: x => x.d.uf }, { titulo: 'nota', valor: 'score' },
    { titulo: 'projetos_no_tema', valor: 'temaN' }, { titulo: 'falas_no_tema', valor: 'falaN' }, { titulo: 'alinhamento', valor: x => Math.round(x.alinh) }, { titulo: 'posicao_estrategica', valor: 'cargo' }, { titulo: 'presenca', valor: 'pres' }, { titulo: 'justificativa', valor: x => x.porque.join('; ') }], ultimo);
}

// ---------- EQUIPE (administração de acessos) ----------
async function vEquipe() {
  if (!POS.ehAdmin()) { $view.innerHTML = `<div class="pnl empty">Só administradores gerenciam a equipe. ${POS.logado() ? '' : '<button class="btn ouro" id="eqEntrar">Entrar</button>'}</div>`; document.getElementById('eqEntrar')?.addEventListener('click', abrirLogin); return; }
  $view.innerHTML = `<div class="head"><div><div class="contexto">Quem pode editar posições, pauta, destaques e publicações. Cada alteração fica registrada com o nome da pessoa.</div><h1>Equipe</h1></div></div>
${POS.ehLocal() ? '<p class="aviso">Modo de demonstração: fora do Netlify, a lista fica só neste navegador.</p>' : ''}
<div class="cols">
<section class="pnl c1"><h2>Adicionar pessoa</h2>
<form id="fUser" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
<label class="field">Nome completo<input type="text" id="uNome" required></label>
<label class="field">Usuário (para entrar)<input type="text" id="uLogin" placeholder="maria.silva" autocapitalize="none" spellcheck="false" required></label>
<label class="field">Senha inicial (mínimo 8 caracteres)<input type="text" id="uSenha" minlength="8" required></label>
<label class="field">Permissão<select id="uPapel"><option value="editor">Editor: marca posições, pauta e destaques</option><option value="admin">Administrador: também gerencia a equipe</option></select></label>
<p class="erro" id="uErro" hidden></p>
<div><button class="btn pri" type="submit">Adicionar à equipe</button></div></form>
<p class="sub" style="margin-top:14px">Depois, envie à pessoa o endereço do site, o usuário e a senha inicial. Ela entra em “Entrar para editar”.</p></section>
<section class="pnl flush c2"><div class="pnl-h"><h2>Pessoas com acesso</h2></div><div id="tU"><div class="empty">Carregando…</div></div></section></div>`;
  const desenhar = async () => {
    let lista = []; try { lista = await POS.listarUsuarios(); } catch (e) { document.getElementById('tU').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    tabela(document.getElementById('tU'), { linhas: [{ login: 'admin', nome: 'Administrador (senha no Netlify)', papel: 'admin', ativo: true, fixo: true }, ...lista], vazio: 'Ninguém adicionado ainda.', colunas: [
      { t: 'Nome', v: u => u.nome, h: u => `<b>${esc(u.nome)}</b><div class="quem">${esc(u.login)}</div>` },
      { t: 'Permissão', h: u => `<span class="chip ${u.papel === 'admin' ? 'am' : 'n'}">${u.papel === 'admin' ? 'Administrador' : 'Editor'}</span>` },
      { t: 'Situação', h: u => (u.ativo ? '<span class="chip g">Ativo</span>' : '<span class="chip rd">Bloqueado</span>') },
      { t: 'Desde', h: u => (u.criadoEm ? `${dataBR(u.criadoEm)}<div class="quem">por ${esc(u.criadoPor || '')}</div>` : '–') },
      { t: 'Ações', h: u => u.fixo ? '' : `<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn peq" data-acao="senha" data-l="${esc(u.login)}">Nova senha</button><button class="btn peq" data-acao="${u.ativo ? 'bloquear' : 'ativar'}" data-l="${esc(u.login)}">${u.ativo ? 'Bloquear' : 'Reativar'}</button><button class="btn peq" data-acao="remover" data-l="${esc(u.login)}">Remover</button></div>` }] });
    document.querySelectorAll('#tU [data-acao]').forEach(b => b.onclick = async () => {
      const u = lista.find(x => x.login === b.dataset.l), ac = b.dataset.acao;
      try {
        if (ac === 'senha') { const nova = prompt(`Nova senha para ${u.nome} (mínimo 8 caracteres):`); if (!nova) return; await POS.salvarUsuario({ login: u.login, nome: u.nome, papel: u.papel, senha: nova }); alert('Senha alterada. Envie a nova senha para a pessoa.'); }
        if (ac === 'bloquear' || ac === 'ativar') await POS.salvarUsuario({ login: u.login, nome: u.nome, papel: u.papel, ativo: ac === 'ativar' });
        if (ac === 'remover') { if (!confirm(`Remover ${u.nome} da equipe?`)) return; await POS.salvarUsuario({ login: u.login, remover: true }); }
        desenhar();
      } catch (e) { alert(e.message); }
    });
  };
  document.getElementById('fUser').onsubmit = async e => {
    e.preventDefault(); const err = document.getElementById('uErro'); err.hidden = true;
    try { await POS.salvarUsuario({ nome: document.getElementById('uNome').value.trim(), login: document.getElementById('uLogin').value.trim(), senha: document.getElementById('uSenha').value, papel: document.getElementById('uPapel').value }); e.target.reset(); desenhar(); }
    catch (er) { err.textContent = er.message; err.hidden = false; }
  };
  desenhar();
}

// ---------- METODOLOGIA ----------
function vMetodologia() {
  const m = D.meta, sen = D.casa === 'senado';
  const fonteFPA = sen
    ? (m.fpa ? `Senadores da FPA: ${m.fpa.membros}, conforme ${esc(m.fpa.fonte)}.` : 'A lista de senadores da FPA ainda não foi cadastrada em config/fpa-senadores.json.')
    : (m.fpa ? `Membros da FPA: frente “${esc(m.fpa.titulo)}” (id ${m.fpa.id}, legislatura ${m.fpa.legislatura}), ${m.fpa.membros} deputados.` : 'A frente não foi encontrada na API nesta atualização.');
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">Como os números são calculados · ${D.T.nome}</div><h1>Metodologia</h1></div></div>
<section class="card prose">
<h2>Fontes</h2>
<p>${sen ? 'API de Dados Abertos do Senado Federal (legis.senado.leg.br/dadosabertos): votações nominais por ano, orientações de liderança por dia de sessão, senadores em exercício e composição das comissões.' : 'Arquivos anuais de votações, votos, orientações e proposições e a API de Dados Abertos da Câmara dos Deputados (dadosabertos.camara.leg.br).'}
Dados gerados em ${new Date(m.geradoEm).toLocaleString('pt-BR')}, cobrindo ${m.anos[0]} a ${m.anos.at(-1)}. ${fonteFPA}</p>
<h2>Votações do agro</h2>
<p>Uma votação nominal entra no índice quando ${sen ? 'a ementa ou a descrição contém termos do setor, ou quando a mesma proposição foi classificada como do agro na Câmara' : 'a proposição tem tema da Câmara ligado à agricultura, pecuária, questão fundiária ou meio ambiente, ou quando a ementa ou a descrição contém termos do setor'}. Cada votação é classificada nos temas da taxonomia da FPA e no tipo (mérito, destaque ou procedimento). Procedimentos pesam metade. Votações secretas ficam de fora.</p>
<h2>Posição da FPA</h2>
<p>Ordem de prioridade: (1) posição registrada pela equipe nas abas Pauta, Proposições ou na página da votação, ou em <code>config/posicoes-fpa.json</code>; (2) <b>voto do núcleo da FPA</b>: a maioria dos votos de ${(m.nucleo || []).map(x => esc(x.nomes[0] || x.procurado + ' (não encontrado)')).join(', ') || 'lideranças configuradas'}, com pelo menos ${sen ? 1 : 2} deles votando e sem empate; (3) voto da maioria dos membros da frente${sen ? ' no Senado' : ''}, quando pelo menos 60% deles votaram no mesmo sentido${sen ? '; (3) no Senado, a posição da FPA na Câmara para a mesma proposição, em votações de mérito' : ''}. Sem nenhuma delas, a votação fica como “dividida” ou “sem dados” e não entra nos índices.</p>
<h2>Índices</h2>
<ul>
<li><b>Alinhamento ao agro:</b> votos iguais à posição da FPA ÷ votos Sim, Não e obstrução nas votações com posição definida (obstrução conta como Não).</li>
<li><b>Governismo geral:</b> votos iguais à orientação do Governo ÷ todas as votações nominais em que o Governo orientou Sim ou Não. Na prática, são votações de plenário, onde a orientação é registrada.</li>
<li><b>Governismo no agro:</b> o mesmo cálculo, só nas votações do agro.</li>
<li><b>Fidelidade:</b> votos iguais à orientação do partido do parlamentar na data da votação (geral e no agro). Quando a orientação é dada por um bloco, usa-se o bloco que contém o partido.</li>
<li><b>Presença:</b> votações do agro em que votou ÷ votações do agro entre o primeiro e o último voto registrado.</li>
<li><b>Coesão:</b> índice de Rice por partido, |Sim − Não| ÷ (Sim + Não), em média.</li>
<li><b>Voto negociável:</b> votou com a FPA em pelo menos metade das três ou mais votações em que o próprio partido orientou contra.</li></ul>
<h2>Classificação por tema</h2>
<p>Todas as votações nominais (não só as do agro) são classificadas automaticamente em ${(D.meta.categorias || []).length} temas. ${D.casa === 'senado' ? 'No Senado, o classificador lê a ementa e a descrição da votação' : 'Na Câmara, usa os temas oficiais que a própria Câmara atribui a cada proposição e, na falta deles, palavras-chave da ementa'}. As regras ficam em <code>config/config.json</code> (bloco <code>categorias</code>).</p>
<h2>Fidelidade às orientações</h2>
<p>Para cada ${D.T.singMin}, o sistema mede a porcentagem de votos iguais à orientação de cada liderança: Governo, Oposição, Maioria, Minoria, o próprio partido e a FPA, no geral e em cada tema. Só contam votações em que a liderança orientou Sim ou Não.</p>
<h2>Modelo de previsão</h2>
<p>Uma regressão logística estima a chance de cada ${D.T.singMin} votar Sim a partir das orientações de Governo, Oposição, Maioria, Minoria, partido e FPA. Os pesos são aprendidos em três níveis: primeiro para a Casa inteira, depois para cada partido e por fim para cada ${D.T.singMin}, sempre puxados para o nível de cima quando há poucos votos (quem tem pouco histórico se comporta como o partido). Um ajuste por tema captura quem vota mais Sim ou mais Não em certos temas do que as orientações indicam. Quando a orientação de um partido não é informada, ela é estimada por outro modelo, que aprende como cada partido costuma orientar diante das lideranças. A presença vem da assiduidade.
${D.meta.modelo?.qualidade ? `Teste retroativo: treinado até ${dataBR(D.meta.modelo.qualidade.corte)} e testado em ${fmt(D.meta.modelo.qualidade.votacoesTeste)} votações posteriores (${fmt(D.meta.modelo.qualidade.votosTeste)} votos), acertou ${D.meta.modelo.qualidade.acerto}% dos votos; seguir só a orientação do partido acertou ${D.meta.modelo.qualidade.acertoSegueOPartido ?? '–'}%. Erro médio do placar: ${String(D.meta.modelo.qualidade.erroMedioPlacar).replace('.', ',')} votos.` : ''}
Quóruns: maioria absoluta de ${D.T.absoluta} e três quintos de ${D.T.pec}. Quando a posição da FPA é inferida pelos votos dos membros, ela carrega um pouco do próprio voto que se quer prever; registrar a posição oficial elimina esse efeito.</p>
<h2>Limitações</h2>
<ul><li>Votações simbólicas não têm voto individual e ficam fora dos índices.</li>
<li>${sen ? 'A nuvem de palavras usa os resumos e a indexação dos pronunciamentos publicados pelo Senado.' : 'A nuvem de palavras usa discursos de plenário; notas taquigráficas de comissões entram numa próxima etapa.'}</li></ul>
</section>
<section class="card prose"><h2>Índice de autoridade</h2>
<p>Nota de 0 a 100 que estima o poder de um ${D.T.singMin} de fazer propostas avançarem e de reunir votos. Cada métrica é comparada com a dos colegas da mesma Casa (percentil), e as quatro dimensões são somadas com os pesos de <code>config/config.json</code> (hoje: avanço ${Math.round(100 * (D.meta.autoridade?.pesos?.avanco ?? .3))}%, força de voto ${Math.round(100 * (D.meta.autoridade?.pesos?.votos ?? .3))}%, cargos ${Math.round(100 * (D.meta.autoridade?.pesos?.cargos ?? .25))}%, experiência ${Math.round(100 * (D.meta.autoridade?.pesos?.experiencia ?? .15))}%). Quando uma métrica não existe para alguém, a nota usa as demais.</p>
<ul style="padding-left:18px;font-size:14px">
<li><b>Avanço de propostas:</b> PL, PLP, PEC e PDL apresentados como autor principal desde ${D.meta.autoridade?.anoInicial || 2019} e relatorias. Aprovada é a matéria transformada em norma, enviada à sanção, promulgada ou remetida à outra Casa. Parada é a que segue em tramitação sem andamento há mais de ${D.meta.autoridade?.diasParada || 180} dias. ${D.casa === 'camara' ? 'Na Câmara, a relatoria considerada é a do relator mais recente de cada matéria.' : 'No Senado, as relatorias vêm do serviço de relatorias dos dados abertos.'}</li>
<li><b>Força de voto e alcance:</b> votos na última eleição (número absoluto e percentual dos válidos na UF, dos arquivos públicos do TSE), seguidores informados pela equipe, percentual de votos no lado vencedor e número de colegas que votam igual em 90% ou mais das votações em comum.</li>
<li><b>Cargos e liderança:</b> pontos por cargo. Presidência da Casa vale 100; liderança de Governo, Oposição, Maioria ou Minoria vale 60; outros cargos da Mesa valem 55; liderança de partido ou bloco vale 45; presidência de comissão vale 40; presidência de frente parlamentar vale 30; vice-presidência vale de 12 a 18. Cargos anteriores contam pela metade. O total é limitado a 100.</li>
<li><b>Experiência:</b> anos desde a primeira legislatura (16 anos ou mais valem 100), com 25% de peso para a presença nas votações.</li></ul>
<p class="sub">Limitações: votos do TSE só cobrem quem disputou a eleição de 2022 (senadores eleitos em 2018 e suplentes podem ficar sem o dado, e a equipe pode informar); seguidores dependem de registro manual.</p>
</section>`;
}

// ---------- roteador ----------
const VIEWS = { proposicao: vProposicao, equipe: vEquipe, indicacao: vIndicacao, proposicoes: vProposicoes, pauta: vPauta, orientacoes: vOrientacoes, '': vPainel, votacoes: vVotacoes, votacao: vVotacao, partidos: vPartidos, deputados: vDeputados, deputado: vDeputado, comissoes: vComissoes, previsao: vPrevisao, metodologia: vMetodologia };

function render() {
  const { nome, arg } = rota();
  const base = nome.split('?')[0], a = arg.split('?')[0];
  const sec = { votacao: 'votacoes', deputado: 'deputados', proposicao: 'proposicoes' }[base] ?? base;
  document.querySelectorAll('#navLinks a').forEach(x => x.classList.toggle('on', x.dataset.route === sec));
  try { (VIEWS[base] || vPainel)(a); }
  catch (e) { console.error(e); $view.innerHTML = `<div class="card empty">Erro ao montar a tela: ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}

let casa = (() => { try { return localStorage.getItem('radar-casa') || 'camara'; } catch { return 'camara'; } })();

function aplicarCasa() {
  document.querySelectorAll('[data-casa]').forEach(b => { const on = b.dataset.casa === D.casa; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const lk = document.querySelector('#navLinks a[data-route="deputados"]'); if (lk) lk.textContent = D.T.plural;
  document.getElementById('banner').innerHTML = D.meta.amostra ? '<div class="banner"><b>Dados de exemplo.</b> Nomes, partidos e votos desta versão são fictícios, gerados para teste. No Netlify, o build baixa os dados reais.</div>' : '';
  document.getElementById('navFoot').textContent = `${D.T.nome}, dados abertos. Atualizado em ${new Date(D.meta.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`;
  document.title = `Radar FPA · ${D.T.curto}`;
  document.body.dataset.casa = D.casa;
  document.querySelector('meta[name=theme-color]').content = D.casa === 'senado' ? '#0F2E57' : '#0F3B2E';
  atualizarLogin();
}
function atualizarLogin() {
  const b = document.getElementById('btnLogin');
  b.textContent = POS.logado() ? `${POS.nomeUsuario() || 'Equipe'} · sair` : 'Entrar para editar';
  b.classList.toggle('logado', POS.logado());
  let eq = document.querySelector('#navLinks a[data-route="equipe"]');
  if (POS.ehAdmin() && !eq) { eq = document.createElement('a'); eq.href = '#/equipe'; eq.dataset.route = 'equipe'; eq.textContent = 'Equipe'; document.getElementById('navLinks').appendChild(eq); }
  if (!POS.ehAdmin() && eq) eq.remove();
}
function abrirLogin() {
  const dlg = document.getElementById('dlgLogin'); document.getElementById('lgErro').hidden = true;
  document.getElementById('lgNome').value = POS.loginUsuario(); dlg.showModal();
}

async function carregarCasa(c) {
  const novo = await loadAll(c);
  novo.pos = await POS.carregar(c);
  return novo;
}
async function trocarCasa(nova) {
  if (nova === D?.casa) return;
  try {
    D = await carregarCasa(nova); casa = nova; try { localStorage.setItem('radar-casa', nova); } catch {}
    aplicarCasa();
    const base = rota().nome.split('?')[0];
    if (base === 'votacao' || base === 'deputado') location.hash = base === 'votacao' ? '#/votacoes' : '#/deputados';
    else if (base === 'pauta') location.hash = '#/pauta'; else render();
  } catch (e) { alert(`Os dados do ${nova === 'senado' ? 'Senado' : 'Câmara'} não estão disponíveis nesta atualização.`); }
}

// dica flutuante para gráficos (data-tip)
function ligarDicas() {
  const tip = document.getElementById('tip');
  const mostrar = (el, x, y) => { tip.textContent = el.dataset.tip; tip.hidden = false; const w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.min(innerWidth - w - 8, x + 14) + 'px'; tip.style.top = Math.max(8, y - h - 12) + 'px'; };
  document.addEventListener('mousemove', e => { const el = e.target.closest?.('[data-tip]'); if (el) mostrar(el, e.clientX, e.clientY); else tip.hidden = true; });
  document.addEventListener('focusin', e => { const el = e.target.closest?.('[data-tip]'); if (el) { const r = el.getBoundingClientRect(); mostrar(el, r.left, r.top); } });
  document.addEventListener('focusout', () => { tip.hidden = true; });
}

async function iniciar() {
  ligarDicas();
  document.querySelectorAll('[data-casa]').forEach(b => b.onclick = () => trocarCasa(b.dataset.casa));
  document.getElementById('btnLogin').onclick = () => { if (POS.logado()) { POS.sair(); atualizarLogin(); render(); } else abrirLogin(); };
  document.getElementById('fLogin').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'ok') return;
    e.preventDefault();
    const err = document.getElementById('lgErro');
    const r = await POS.entrar(document.getElementById('lgNome').value.trim(), document.getElementById('lgSenha').value);
    if (!r.ok) { err.textContent = r.erro; err.hidden = false; return; }
    document.getElementById('lgSenha').value = ''; document.getElementById('dlgLogin').close(); atualizarLogin(); render();
  });
  try { D = await carregarCasa(casa); }
  catch (e) {
    try { D = await carregarCasa('camara'); casa = 'camara'; }
    catch (e2) { $view.innerHTML = `<div class="card empty">Não foi possível carregar os dados (${esc(e2.message)}). Rode <code>npm run build</code> para gerar a pasta public/data.</div>`; return; }
  }
  aplicarCasa();
  window.addEventListener('hashchange', render);
  render();
}
iniciar();
