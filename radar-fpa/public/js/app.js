import { esc, fmt, pctTxt, dataBR, norm, VOTO_TXT, chipAlinh, corProb, loadAll, api, baixarCSV, probabilidades, phi } from './core.js';
import { hemiciclo, dispersao, contarPalavras, nuvem } from './charts.js';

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
    el.innerHTML = `<div class="scroll"><table class="t"><thead><tr>${colunas.map((c, i) => `<th scope="col" class="${c.v ? 'sortable' : ''} ${c.cls || ''}" data-i="${i}" ${c.w ? `style="width:${c.w}"` : ''}>${esc(c.t)}${col === i ? (dsc ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead>
<tbody>${ls.slice(0, limite).map((d, k) => `<tr class="${clique ? 'click' : ''}" data-k="${k}">${colunas.map(c => `<td class="${c.cls || ''}">${c.h(d)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${colunas.length}"><div class="empty">${esc(vazio)}</div></td></tr>`}</tbody></table></div>${mais}`;
    el.querySelectorAll('th.sortable').forEach(th => th.onclick = () => { const i = +th.dataset.i; if (col === i) dsc = !dsc; else { col = i; dsc = true; } desenhar(); });
    if (clique) el.querySelectorAll('tbody tr[data-k]').forEach(tr => tr.onclick = e => { if (e.target.closest('a')) return; clique(ls[+tr.dataset.k]); });
  };
  desenhar();
}

const linkDep = d => `<a href="#/deputado/${d.id}" style="font-weight:600;text-decoration:none">${esc(d.nome)}</a><div class="muted" style="font-size:12px">${esc(d.partido || '–')} · ${esc(d.uf || '–')}${d.fpa ? ' · FPA' : ''}</div>`;
const chipPos = v => v.pos ? `<span class="chip ${v.pos === 'S' ? 'g' : 'rd'}">${v.pos === 'S' ? 'Sim' : 'Não'}</span><div class="muted" style="font-size:11px;margin-top:2px">${esc(v.posFonte)}</div>` : `<span class="chip n">${esc(v.posFonte)}</span>`;
const chipRes = v => v.fpaVenceu == null ? '<span class="chip n">–</span>' : v.fpaVenceu ? '<span class="chip g">Vitória</span>' : '<span class="chip rd">Derrota</span>';
const rotProp = v => v.prop?.rotulo || 'Votação ' + v.id;
const opts = (lista, sel) => lista.map(o => { const [val, txt] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(sel) ? 'selected' : ''}>${esc(txt)}</option>`; }).join('');

// ---------- PAINEL ----------
function vPainel() {
  const V = D.votacoes, com = V.filter(v => v.fpaVenceu != null), vit = com.filter(v => v.fpaVenceu).length;
  const membros = D.emExercicio.filter(d => d.fpa);
  const deNome = membros.filter(d => d.alinh != null && d.n >= 10 && d.alinh < 50).sort((a, b) => a.alinh - b.alinh);
  const aliadosFora = D.emExercicio.filter(d => !d.fpa && d.alinh != null && d.n >= 10 && d.alinh >= 80).sort((a, b) => b.alinh - a.alinh);
  const medFPA = Math.round(membros.filter(d => d.alinh != null).reduce((s, d) => s + d.alinh, 0) / Math.max(1, membros.filter(d => d.alinh != null).length));
  const temas = D.meta.taxonomia.concat('Outros temas do agro').map(t => {
    const vs = V.filter(v => v.temas.includes(t)), c = vs.filter(v => v.fpaVenceu != null);
    return { t, n: vs.length, vit: c.length ? Math.round(100 * c.filter(v => v.fpaVenceu).length / c.length) : null };
  }).filter(x => x.n);
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${D.T.nome} · ${D.meta.anos[0]} a ${D.meta.anos.at(-1)}</div><h1>Painel</h1></div>
<a class="btn" href="#/previsao">Simular uma votação</a></div>
<div class="grid-kpi">
<div class="card kpi"><div class="l">Votações nominais do agro</div><div class="v">${fmt(V.length)}</div><div class="s">${fmt(D.meta.totais.comPosicao)} com posição FPA definida</div></div>
<div class="card kpi"><div class="l">Vitórias da FPA</div><div class="v" style="color:#1E7A46">${com.length ? Math.round(100 * vit / com.length) + '%' : '–'}</div><div class="s">${fmt(vit)} de ${fmt(com.length)} com resultado conhecido</div></div>
<div class="card kpi"><div class="l">Membros da FPA em exercício</div><div class="v">${fmt(membros.length)}</div><div class="s">alinhamento médio ${pctTxt(medFPA)}</div></div>
<div class="card kpi"><div class="l">Aliados fora da FPA</div><div class="v">${fmt(aliadosFora.length)}</div><div class="s">não membros com alinhamento de 80 ou mais</div></div>
</div>
<section class="card flush"><div class="card-h"><div><h2>Últimas votações do agro</h2><div class="sub">Clique para ver o placar, as orientações e quem divergiu</div></div><a class="btn" href="#/votacoes">Ver todas</a></div><div id="tUlt"></div></section>
<div class="cols">
<section class="card c1"><h2>Membros da FPA que mais votam contra</h2><div class="sub">Alinhamento abaixo de 50, com pelo menos 10 votações</div><div style="margin-top:8px">${deNome.slice(0, 8).map(d => `<a class="list-row" href="#/deputado/${d.id}"><div><div style="font-weight:600">${esc(d.nome)}</div><div class="muted" style="font-size:12px">${esc(d.partido)} · ${esc(d.uf)}</div></div>${chipAlinh(d.alinh)}</a>`).join('') || '<div class="empty">Nenhum</div>'}</div>${deNome.length > 8 ? `<a href="#/deputados?f=denome" style="font-size:13px">Ver os ${deNome.length}</a>` : ''}</section>
<section class="card c1"><h2>Aliados fora da FPA</h2><div class="sub">Candidatos naturais a aderir à frente</div><div style="margin-top:8px">${aliadosFora.slice(0, 8).map(d => `<a class="list-row" href="#/deputado/${d.id}"><div><div style="font-weight:600">${esc(d.nome)}</div><div class="muted" style="font-size:12px">${esc(d.partido)} · ${esc(d.uf)}</div></div>${chipAlinh(d.alinh)}</a>`).join('') || '<div class="empty">Nenhum</div>'}</div>${aliadosFora.length > 8 ? `<a href="#/deputados?f=aliados" style="font-size:13px">Ver os ${aliadosFora.length}</a>` : ''}</section>
<section class="card flush c1"><div class="card-h"><h2>Desempenho por tema</h2></div><div id="tTemas"></div></section>
</div>`;
  tabela(document.getElementById('tUlt'), {
    linhas: V.slice(0, 8), clique: v => location.hash = '#/votacao/' + v.id, colunas: [
      { t: 'Data', h: v => dataBR(v.data) }, { t: 'Proposição', h: v => `<div style="font-weight:600">${esc(rotProp(v))}</div><div class="muted" style="font-size:13px">${esc((v.prop?.ementa || v.descricao).slice(0, 110))}</div>` },
      { t: 'Tema', h: v => esc(v.temas[0]) }, { t: 'Placar', h: v => `<span class="num">${v.placar.S} × ${v.placar.N + v.placar.O}</span>` },
      { t: 'Posição FPA', h: chipPos }, { t: 'Resultado', h: chipRes }]
  });
  tabela(document.getElementById('tTemas'), { linhas: temas, ordem: 1, colunas: [{ t: 'Tema', h: x => esc(x.t) }, { t: 'Votações', v: x => x.n, h: x => x.n, cls: 'r' }, { t: 'Vitórias', v: x => x.vit, h: x => pctTxt(x.vit), cls: 'r' }] });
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
<div class="card kpi"><div class="l">Posição FPA</div><div class="v" style="font-size:24px;margin-top:12px">${chipPos(v)}</div><div class="s">${v.fpaSim} membros votaram Sim e ${v.fpaNao} Não</div></div>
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
  document.getElementById('exp').onclick = () => baixarCSV(`votos-${v.id}.csv`, [
    { titulo: D.T.singMin, valor: x => x.d.nome }, { titulo: 'partido', valor: x => x.d.partido }, { titulo: 'uf', valor: x => x.d.uf }, { titulo: 'voto', valor: x => VOTO_TXT[x.c] },
    { titulo: 'membro_fpa', valor: x => (x.d.fpa ? 'sim' : 'não') }, { titulo: 'com_a_fpa', valor: x => (v.pos && lado(x.c) ? (lado(x.c) === v.pos ? 'sim' : 'não') : '') }], votantes);
}

// ---------- PARTIDOS ----------
function vPartidos() {
  const P = D.partidos.filter(p => p.sigla);
  const pts = P.filter(p => p.gov != null && p.alinh != null).map(p => ({ x: p.gov, y: p.alinh, r: 7 + Math.sqrt(p.n) * 2, rotulo: p.sigla, cor: p.alinh >= 65 ? '#1E7A46' : p.alinh <= 35 ? '#B42318' : '#6B7A72', titulo: `${p.sigla}: ${p.n} ${D.T.pluralMin}, alinhamento ${p.alinh}, governismo ${p.gov}%` }));
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${D.T.plural} em exercício, por partido atual · ${D.T.nome}</div><h1>Partidos</h1></div><button class="btn" id="exp">Exportar CSV</button></div>
<div class="cols">
<section class="card c3"><h2>Governismo × alinhamento ao agro</h2><div class="sub">Cada círculo é um partido, do tamanho da bancada. Partidos no alto à direita seguem o governo e ainda assim votam com o agro.</div>
${dispersao(pts, { eixoX: 'Governismo geral (% de votos com a orientação do governo)', eixoY: 'Alinhamento ao agro', quadrantes: [['Oposição pró-agro', 72, 40, 'start'], ['Base governista pró-agro', 608, 40, 'end'], ['Oposição contrária', 72, 320, 'start'], ['Base governista contrária', 608, 320, 'end']] })}</section>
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
    { t: 'Votos negociáveis', v: p => p.negociaveis, h: p => (p.negociaveis ? `<span class="chip g">${p.negociaveis}</span>` : '0'), cls: 'r' },
    { t: 'Membros FPA', v: p => p.fpa, h: p => `${p.fpa} <span class="muted">(${p.n ? Math.round(100 * p.fpa / p.n) : 0}%)</span>`, cls: 'r' }];
  tabela(document.getElementById('tP'), { linhas: P, ordem: 2, colunas: cols });
  document.getElementById('exp').onclick = () => baixarCSV('partidos.csv', [{ titulo: 'partido', valor: 'sigla' }, { titulo: 'bancada', valor: 'n' }, { titulo: 'alinhamento', valor: 'alinh' }, { titulo: 'coesao', valor: 'coesao' }, { titulo: 'governismo_geral', valor: 'gov' }, { titulo: 'governismo_agro', valor: 'govAgro' }, { titulo: 'negociaveis', valor: 'negociaveis' }, { titulo: 'membros_fpa', valor: 'fpa' }], P);
}

// ---------- DEPUTADOS ----------
function vDeputados() {
  const p = params();
  const st = { partido: p.get('partido') || '', uf: '', f: p.get('f') || '', q: '' };
  const partidos = [...new Set(D.emExercicio.map(d => d.partido))].filter(Boolean).sort();
  const ufs = [...new Set(D.emExercicio.map(d => d.uf))].filter(Boolean).sort();
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">${fmt(D.emExercicio.length)} ${D.T.pluralMin} em exercício · ${D.T.nome}</div><h1>${D.T.plural}</h1></div><button class="btn" id="exp">Exportar CSV</button></div>
<div class="filters card">
<label class="field" style="flex:1 1 220px">Buscar<input type="search" id="fQ" placeholder="Nome do ${D.T.singMin}"></label>
<label class="field">Partido<select id="fP"><option value="">Todos</option>${opts(partidos, st.partido)}</select></label>
<label class="field">UF<select id="fU"><option value="">Todas</option>${opts(ufs)}</select></label>
<label class="field">Grupo<select id="fF"><option value="">Todos</option>${opts([['membros', 'Membros da FPA'], ['nao', 'Não membros'], ['denome', 'Membros que votam contra (alinh. < 50)'], ['aliados', 'Aliados fora da FPA (alinh. ≥ 80)'], ['negociaveis', 'Votos negociáveis']], st.f)}</select></label>
</div>
<section class="card flush"><div id="tD"></div></section>`;
  const filtrar = () => D.emExercicio.filter(d => (!st.partido || d.partido === st.partido) && (!st.uf || d.uf === st.uf) && (!st.q || norm(d.nome).includes(norm(st.q)))
    && (!st.f || (st.f === 'membros' ? d.fpa : st.f === 'nao' ? !d.fpa : st.f === 'denome' ? d.fpa && d.alinh != null && d.n >= 10 && d.alinh < 50 : st.f === 'aliados' ? !d.fpa && d.alinh != null && d.n >= 10 && d.alinh >= 80 : d.negociavel)));
  const desenhar = () => tabela(document.getElementById('tD'), {
    linhas: filtrar(), ordem: 2, clique: d => location.hash = '#/deputado/' + d.id, colunas: [
      { t: D.T.sing, v: d => d.nome, h: linkDep, w: '26%' }, { t: 'FPA', v: d => (d.fpa ? 1 : 0), h: d => (d.fpa ? `<span class="chip g">${esc(d.fpa)}</span>` : '<span class="chip n">Não</span>') },
      { t: 'Alinhamento agro', v: d => d.alinh, h: d => chipAlinh(d.alinh) }, { t: 'Governismo geral', v: d => d.gov, h: d => pctTxt(d.gov), cls: 'r' }, { t: 'Governismo no agro', v: d => d.govAgro, h: d => pctTxt(d.govAgro), cls: 'r' },
      { t: 'Fidelidade ao partido', v: d => d.fid, h: d => pctTxt(d.fid), cls: 'r' }, { t: 'Presença', v: d => d.pres, h: d => pctTxt(d.pres), cls: 'r' },
      { t: 'Votações', v: d => d.n, h: d => fmt(d.n), cls: 'r' }]
  });
  const bind = (id, k, ev = 'change') => document.getElementById(id).addEventListener(ev, e => { st[k] = e.target.value; desenhar(); });
  bind('fQ', 'q', 'input'); bind('fP', 'partido'); bind('fU', 'uf'); bind('fF', 'f');
  document.getElementById('exp').onclick = () => baixarCSV(`${D.T.pluralMin}.csv`, [{ titulo: 'id', valor: 'id' }, { titulo: 'nome', valor: 'nome' }, { titulo: 'partido', valor: 'partido' }, { titulo: 'uf', valor: 'uf' }, { titulo: 'fpa', valor: d => d.fpa || '' },
    { titulo: 'alinhamento', valor: 'alinh' }, { titulo: 'governismo_geral', valor: 'gov' }, { titulo: 'governismo_agro', valor: 'govAgro' }, { titulo: 'fidelidade', valor: 'fid' }, { titulo: 'presenca', valor: 'pres' }, { titulo: 'votacoes', valor: 'n' }, { titulo: 'negociavel', valor: d => (d.negociavel ? 'sim' : 'não') }], filtrar());
  desenhar();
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
<div style="position:relative;width:72px;height:72px"><div class="avatar num" style="display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:700;color:#145C34">${esc(iniciais)}</div><img class="avatar" src="${esc(d.foto)}" alt="" style="position:absolute;inset:0" onerror="this.remove()"></div>
<div style="flex:1 1 280px"><h1>${esc(d.nome)}</h1><div class="sub" style="font-size:14px">${esc(d.partido)} · ${esc(d.uf)}${d.exercicio ? '' : ' · fora de exercício'}</div>
<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">${d.fpa ? `<span class="chip g">FPA · ${esc(d.fpa)}</span>` : '<span class="chip n">Não é membro da FPA</span>'}${d.negociavel ? '<span class="chip am">Voto negociável</span>' : ''}${coms.map(c => `<span class="chip n">${esc(c)}</span>`).join('')}</div></div>
<div class="grid-kpi" style="flex:2 1 520px;grid-template-columns:repeat(auto-fit,minmax(110px,1fr))">
<div class="kpi"><div class="l">Alinhamento agro</div><div class="v" style="color:${d.alinh >= 65 ? '#1E7A46' : d.alinh <= 35 && d.alinh != null ? '#B42318' : '#13201A'}">${d.alinh ?? '–'}</div></div>
<div class="kpi"><div class="l">Governismo geral</div><div class="v">${pctTxt(d.gov)}</div><div class="s">no agro: ${pctTxt(d.govAgro)}</div></div>
<div class="kpi"><div class="l">Fidelidade</div><div class="v">${pctTxt(d.fid)}</div><div class="s">no agro: ${pctTxt(d.fidAgro)}</div></div>
<div class="kpi"><div class="l">Presença</div><div class="v">${pctTxt(d.pres)}</div></div>
<div class="kpi"><div class="l">Votações</div><div class="v">${fmt(d.n)}</div></div></div>
</section>
<div class="cols">
<section class="card c3" id="nuvemCard"><div class="card-h"><div><h2>Nuvem de palavras</h2><div class="sub" id="nuvemSub">${D.casa === 'senado' ? 'Pronunciamentos (resumos e indexação)' : 'Discursos em plenário'} desde ${D.meta.anos[0]}, da API de Dados Abertos</div></div><button class="btn" id="btnNuvem">Carregar discursos</button></div>
<div class="cloud" id="nuvem" style="margin-top:12px"><div class="muted">Clique em “Carregar discursos” para montar a nuvem.</div></div><div id="trechos"></div></section>
<section class="card c1"><h2>Alinhamento por tema</h2><div class="sub">Percentual de votos com a FPA em cada tema</div><div style="margin-top:12px;display:flex;flex-direction:column;gap:12px">
${temas.map(x => `<div><div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(x.t)}</span><span class="num">${x.p ?? '–'} <span class="muted">(${x.n})</span></span></div><div class="bar" style="margin-top:4px"><span style="width:${x.p || 0}%;background:${corProb((x.p || 0) / 100) === '#B8C2BC' ? '#8A968F' : corProb((x.p || 0) / 100)}"></span></div></div>`).join('') || '<div class="empty">Sem votações com posição FPA</div>'}</div></section>
</div>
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
    const termos = contarPalavras(textos);
    sub.textContent = `${discursos.length} ${D.casa === 'senado' ? 'pronunciamentos' : 'discursos em plenário'} analisados · clique numa palavra para ver os trechos`;
    let sel = null;
    const desenhar = () => {
      el.innerHTML = nuvem(termos, sel);
      el.querySelectorAll('button[data-termo]').forEach(b => b.onclick = () => { sel = b.dataset.termo; desenhar(); mostrarTrechos(discursos, sel); });
    };
    desenhar();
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
  const st = { tema: '', universo: 'PLEN', quorum: 'simples', aus: 10, ov: {} };
  $view.innerHTML = `
<div class="head"><div><div class="eyebrow">Modelo v0 · média bayesiana do alinhamento por tema, ajustada pelo partido</div><h1>Previsão de placar</h1></div><button class="btn" id="exp">Exportar previsões</button></div>
<div class="filters card">
<label class="field">Tema da votação<select id="pTema"><option value="">Todos os temas do agro</option>${opts(D.meta.taxonomia)}</select></label>
<label class="field">Onde<select id="pU"><option value="PLEN">Plenário</option>${opts(D.comissoes.map(c => [c.sigla, c.sigla]))}</select></label>
<label class="field">Quórum de aprovação<select id="pQ">${opts([['simples', 'Maioria dos presentes'], [String(D.T.absoluta), `Maioria absoluta (${D.T.absoluta})`], [String(D.T.pec), `Três quintos, PEC (${D.T.pec})`]])}</select></label>
<label class="field" style="flex:1 1 220px">Ausências previstas: <span id="pAusV">10%</span><input type="range" id="pAus" min="0" max="40" step="1" value="10"></label>
</div>
<div class="cols">
<section class="card c2"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px">
<div><div class="muted" style="font-size:13px">Votos previstos a favor do agro</div><div class="big" id="rSim">–</div><div class="muted" style="font-size:13px" id="rFaixa"></div></div>
<div style="text-align:right"><div class="muted" style="font-size:13px">Chance de vitória</div><div class="big" id="rChance">–</div><div class="muted" style="font-size:13px" id="rNec"></div></div></div>
<div id="rHemi"></div><div class="legend"><span><i style="background:#1E7A46"></i>Provável a favor (65% ou mais)</span><span><i style="background:#B8C2BC"></i>Indeciso</span><span><i style="background:#B42318"></i>Provável contra (35% ou menos)</span><span><i style="background:#fff;border:1.5px solid #B8C2BC"></i>Ausência provável</span></div></section>
<section class="card c1"><h2>Simulador “e se”</h2><div class="sub">Defina a orientação de cada partido. O efeito sobre cada parlamentar depende da fidelidade dele ao partido.</div>
<div style="margin-top:12px;display:flex;flex-direction:column;gap:8px">${partidos.map(s => `<label style="display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:14px"><span style="font-weight:600">${esc(s)}</span><select data-ov="${esc(s)}" style="min-height:40px"><option value="">Modelo</option><option value="F">Orienta a favor</option><option value="C">Orienta contra</option></select></label>`).join('')}</div></section>
</div>
<section class="card flush"><div class="card-h"><div><h2>Indecisos</h2><div class="sub" id="indSub"></div></div></div><div id="tI"></div></section>`;
  let ultimo = [];
  const calc = () => {
    const prob = probabilidades(D, st.tema);
    const universo = st.universo === 'PLEN' ? D.emExercicio : (D.comissoes.find(c => c.sigla === st.universo)?.membros || []).map(m => D.depById.get(m.id)).filter(d => d && d.exercicio);
    const qs = universo.map(d => (d.pres ?? 90) / 100), mq = qs.reduce((a, b) => a + b, 0) / Math.max(1, qs.length);
    const linhas = universo.map((d, i) => {
      let { p, dados } = prob.get(d.id) || { p: 0.5, dados: 0 };
      const ov = st.ov[d.partido];
      if (ov) { const f = (d.fid ?? 80) / 100; p = f * (ov === 'F' ? 0.95 : 0.05) + (1 - f) * p; }
      const q = Math.min(1, Math.max(0.2, qs[i] * (1 - st.aus / 100) / mq));
      return { d, p, q, dados };
    });
    let mu = 0, va = 0, muN = 0, dM = 0, dV = 0;
    for (const l of linhas) { const a = l.q * l.p; mu += a; va += a * (1 - a); muN += l.q * (1 - l.p); const m = l.q * (2 * l.p - 1); dM += m; dV += l.q - m * m; }
    let chance, nec;
    const N = universo.length;
    if (st.quorum === 'simples' || st.universo !== 'PLEN') { chance = 1 - phi((0 - dM) / Math.sqrt(Math.max(dV, 1e-6))); nec = `maioria dos presentes · previsão de ${Math.round(muN)} contra`; }
    else { const k = Number(st.quorum); chance = 1 - phi((k - 0.5 - mu) / Math.sqrt(Math.max(va, 1e-6))); nec = `precisa de ${k} · faltam ${Math.max(0, k - Math.round(mu))}`; }
    const sd = Math.sqrt(va), pc = Math.round(chance * 100);
    document.getElementById('rSim').textContent = Math.round(mu);
    document.getElementById('rFaixa').textContent = `faixa provável de ${Math.max(0, Math.round(mu - 1.2816 * sd))} a ${Math.min(N, Math.round(mu + 1.2816 * sd))} · ${N} membros`;
    const rc = document.getElementById('rChance'); rc.textContent = pc + '%'; rc.style.color = pc >= 70 ? '#1E7A46' : pc >= 40 ? '#3F4A44' : '#B42318';
    document.getElementById('rNec').textContent = nec;
    const ordemP = new Map(D.partidos.map(p => [p.sigla, p.alinh ?? 50]));
    const seats = [...linhas].sort((a, b) => (ordemP.get(a.d.partido) ?? 50) - (ordemP.get(b.d.partido) ?? 50) || a.p - b.p)
      .map(l => ({ cor: l.q < 0.5 ? '#FFFFFF' : corProb(l.p), borda: l.q < 0.5 ? '#B8C2BC' : corProb(l.p), titulo: `${l.d.nome} (${l.d.partido}-${l.d.uf}): ${Math.round(l.p * 100)}% a favor` }));
    document.getElementById('rHemi').innerHTML = hemiciclo(seats, `Voto previsto por ${D.T.singMin}`);
    const ind = linhas.filter(l => l.p >= 0.35 && l.p <= 0.65).sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5));
    document.getElementById('indSub').textContent = `${ind.length} ${D.T.pluralMin} entre 35% e 65% · os mais próximos de 50% primeiro`;
    tabela(document.getElementById('tI'), { linhas: ind, limite: 80, clique: l => location.hash = '#/deputado/' + l.d.id, colunas: [
      { t: D.T.sing, v: l => l.d.nome, h: l => linkDep(l.d) }, { t: 'Probabilidade a favor', v: l => l.p, h: l => `<span class="chip n">${Math.round(l.p * 100)}%</span>` },
      { t: 'Votos no tema', v: l => l.dados, h: l => (l.dados ? fmt(l.dados) : '<span class="chip am">sem histórico</span>'), cls: 'r' }, { t: 'Alinhamento geral', v: l => l.d.alinh, h: l => chipAlinh(l.d.alinh) },
      { t: 'Fidelidade', v: l => l.d.fid, h: l => pctTxt(l.d.fid), cls: 'r' }, { t: 'Presença', v: l => l.d.pres, h: l => pctTxt(l.d.pres), cls: 'r' }] });
    ultimo = linhas;
  };
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
  on('pTema', 'change', e => { st.tema = e.target.value; calc(); });
  on('pU', 'change', e => { st.universo = e.target.value; calc(); });
  on('pQ', 'change', e => { st.quorum = e.target.value; calc(); });
  on('pAus', 'input', e => { st.aus = +e.target.value; document.getElementById('pAusV').textContent = st.aus + '%'; calc(); });
  document.querySelectorAll('select[data-ov]').forEach(s => s.onchange = () => { st.ov[s.dataset.ov] = s.value; calc(); });
  on('exp', 'click', () => baixarCSV('previsao.csv', [{ titulo: D.T.singMin, valor: l => l.d.nome }, { titulo: 'partido', valor: l => l.d.partido }, { titulo: 'uf', valor: l => l.d.uf },
    { titulo: 'prob_a_favor', valor: l => Math.round(l.p * 100) }, { titulo: 'prob_presenca', valor: l => Math.round(l.q * 100) }, { titulo: 'membro_fpa', valor: l => (l.d.fpa ? 'sim' : 'não') }], ultimo));
  calc();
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
<p>Ordem de prioridade: (1) posição oficial registrada pela equipe em <code>config/posicoes-fpa.json</code>; (2) voto da maioria dos membros da frente${sen ? ' no Senado' : ''}, quando pelo menos 60% deles votaram no mesmo sentido${sen ? '; (3) no Senado, a posição da FPA na Câmara para a mesma proposição, em votações de mérito' : ''}. Sem nenhuma delas, a votação fica como “dividida” ou “sem dados” e não entra nos índices.</p>
<h2>Índices</h2>
<ul>
<li><b>Alinhamento ao agro:</b> votos iguais à posição da FPA ÷ votos Sim, Não e obstrução nas votações com posição definida (obstrução conta como Não).</li>
<li><b>Governismo geral:</b> votos iguais à orientação do Governo ÷ todas as votações nominais em que o Governo orientou Sim ou Não. Na prática, são votações de plenário, onde a orientação é registrada.</li>
<li><b>Governismo no agro:</b> o mesmo cálculo, só nas votações do agro.</li>
<li><b>Fidelidade:</b> votos iguais à orientação do partido do parlamentar na data da votação (geral e no agro). Quando a orientação é dada por um bloco, usa-se o bloco que contém o partido.</li>
<li><b>Presença:</b> votações do agro em que votou ÷ votações do agro entre o primeiro e o último voto registrado.</li>
<li><b>Coesão:</b> índice de Rice por partido, |Sim − Não| ÷ (Sim + Não), em média.</li>
<li><b>Voto negociável:</b> votou com a FPA em pelo menos metade das três ou mais votações em que o próprio partido orientou contra.</li></ul>
<h2>Previsão (modelo v0)</h2>
<p>A probabilidade de voto a favor é a taxa de alinhamento do parlamentar no tema, suavizada pela média do partido (média bayesiana com peso de 4 votações). Quem não tem histórico recebe a média do partido. A presença é estimada pela assiduidade. O placar usa aproximação normal da soma das probabilidades. Quóruns: maioria absoluta de ${D.T.absoluta} e três quintos de ${D.T.pec}. No simulador, a orientação de um partido desloca cada parlamentar na proporção da fidelidade dele.</p>
<h2>Limitações</h2>
<ul><li>Votações simbólicas não têm voto individual e ficam fora dos índices.</li>
<li>${sen ? 'A nuvem de palavras usa os resumos e a indexação dos pronunciamentos publicados pelo Senado.' : 'A nuvem de palavras usa discursos de plenário; notas taquigráficas de comissões entram numa próxima etapa.'}</li></ul>
</section>`;
}

// ---------- roteador ----------
const VIEWS = { '': vPainel, votacoes: vVotacoes, votacao: vVotacao, partidos: vPartidos, deputados: vDeputados, deputado: vDeputado, comissoes: vComissoes, previsao: vPrevisao, metodologia: vMetodologia };

function render() {
  const { nome, arg } = rota();
  const base = nome.split('?')[0], a = arg.split('?')[0];
  const sec = { votacao: 'votacoes', deputado: 'deputados' }[base] ?? base;
  document.querySelectorAll('#navLinks a').forEach(x => x.classList.toggle('on', x.dataset.route === sec));
  document.querySelector('.nav').classList.remove('open');
  try { (VIEWS[base] || vPainel)(a); }
  catch (e) { console.error(e); $view.innerHTML = `<div class="card empty">Erro ao montar a tela: ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}

let casa = (() => { try { return localStorage.getItem('radar-casa') || 'camara'; } catch { return 'camara'; } })();

function aplicarCasa() {
  document.querySelectorAll('[data-casa]').forEach(b => { const on = b.dataset.casa === D.casa; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const lk = document.querySelector('#navLinks a[data-route="deputados"]'); if (lk) lk.textContent = D.T.plural;
  document.getElementById('banner').innerHTML = D.meta.amostra ? '<div class="banner"><b>Dados de exemplo.</b> Nomes, partidos e votos desta versão são fictícios, gerados para teste. No Netlify, o build baixa os dados reais.</div>' : '';
  document.getElementById('navFoot').innerHTML = `${D.T.nome} · dados abertos<br>Atualizado em ${new Date(D.meta.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`;
  document.title = `Radar FPA · ${D.T.curto}`;
}

async function trocarCasa(nova) {
  if (nova === D?.casa) return;
  try {
    const novo = await loadAll(nova);
    D = novo; casa = nova; try { localStorage.setItem('radar-casa', nova); } catch {}
    aplicarCasa();
    const { nome } = rota(); const base = nome.split('?')[0];
    if (base === 'votacao' || base === 'deputado') location.hash = base === 'votacao' ? '#/votacoes' : '#/deputados'; else render();
  } catch (e) {
    alert(`Os dados do ${nova === 'senado' ? 'Senado' : 'Câmara'} não estão disponíveis nesta atualização.`);
  }
}

async function iniciar() {
  document.getElementById('menuBtn').onclick = e => { const n = document.querySelector('.nav'); n.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', n.classList.contains('open')); };
  document.querySelectorAll('[data-casa]').forEach(b => b.onclick = () => trocarCasa(b.dataset.casa));
  try { D = await loadAll(casa); }
  catch (e) {
    try { D = await loadAll('camara'); casa = 'camara'; }
    catch (e2) { $view.innerHTML = `<div class="card empty">Não foi possível carregar os dados (${esc(e2.message)}). Rode <code>npm run build</code> para gerar a pasta public/data.</div>`; return; }
  }
  aplicarCasa();
  window.addEventListener('hashchange', render);
  render();
}
iniciar();
