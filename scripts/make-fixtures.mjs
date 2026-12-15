// Gera dados FICTÍCIOS no mesmo formato da API e dos arquivos da Câmara,
// para testar o pipeline e o site sem internet:
//   node scripts/make-fixtures.mjs && FIXTURES=scripts/fixtures node scripts/build-data.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'scripts', 'fixtures');
const API = 'https://dadosabertos.camara.leg.br/api/v2';
const name = url => url.startsWith(API) ? 'api' + url.slice(API.length).replace(/[^a-zA-Z0-9]+/g, '_') + '.json' : 'arq_' + path.basename(url);
await fs.rm(DIR, { recursive: true, force: true });
await fs.mkdir(DIR, { recursive: true });
const put = (url, dados) => fs.writeFile(path.join(DIR, name(url)), JSON.stringify(Array.isArray(dados) ? { dados, links: [] } : dados));

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];

const partidos = [['PF', 40, .12, 1], ['PA', 68, .18, 1], ['PB', 62, .30, 1], ['PE', 46, .52, 1], ['PD', 54, .35, 0], ['PC', 90, .72, 0], ['PH', 58, .80, 0], ['PG', 95, .92, 0]];
const nomes = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gisele', 'Hugo', 'Íris', 'João', 'Karen', 'Luís', 'Marta', 'Nelson', 'Olga', 'Paulo', 'Raquel', 'Sérgio', 'Tânia', 'Ulisses', 'Vera', 'Wagner', 'Yara', 'Zeca'];
const sobren = ['Almeida', 'Barros', 'Campos', 'Duarte', 'Esteves', 'Farias', 'Gouveia', 'Haddad', 'Lacerda', 'Moraes', 'Nogueira', 'Oliveira', 'Pacheco', 'Queiroz', 'Ribeiro', 'Siqueira', 'Teixeira', 'Valente', 'Xavier', 'Zanetti'];
const ufs = ['MT', 'GO', 'MS', 'PR', 'RS', 'SC', 'SP', 'MG', 'BA', 'PA', 'TO', 'MA', 'PE', 'CE', 'RJ', 'AM', 'RO', 'PI', 'ES', 'DF'];
const deps = []; let id = 200000; const NUC = ['Pedro Lupion', 'Arnaldo Jardim', 'Tião Medeiros', 'Zé Vitor', 'Rafael Pezenti', 'Evair Vieira de Melo'];
for (const [sigla, n, p, gov] of partidos) for (let i = 0; i < n; i++) {
  const al = Math.min(.97, Math.max(.03, p + (rnd() - .5) * .5));
  const nuc = sigla === 'PG' && i < NUC.length;
  deps.push({ id: ++id, nome: nuc ? NUC[i] : `${pick(nomes)} ${pick(sobren)}`, siglaPartido: sigla, siglaUf: pick(ufs), al: nuc ? .97 : al, gov, urlFoto: null, email: null });
}
await put(API + '/legislaturas?itens=1&ordem=DESC&ordenarPor=id', [{ id: 57 }]);
await put(API + '/deputados?itens=100&ordem=ASC&ordenarPor=nome', deps.map(({ al, gov, ...d }) => d));
await put(API + '/frentes?idLegislatura=57&itens=100', [{ id: 9001, titulo: 'Frente Parlamentar Mista da Saúde', idLegislatura: 57 }, { id: 9002, titulo: 'Frente Parlamentar da Agropecuária - FPA', idLegislatura: 57 }]);
const fpa = deps.filter(d => rnd() < d.al * .95);
await put(API + '/frentes/9002/membros', fpa.map((d, i) => ({ id: d.id, nome: d.nome, siglaPartido: d.siglaPartido, siglaUf: d.siglaUf, titulo: i === 0 ? 'Presidente' : 'Membro' })));

const ementasAgro = [
  'Dispõe sobre a renegociação de dívidas do crédito rural', 'Institui o seguro rural plurianual', 'Altera o Código Florestal quanto ao Cadastro Ambiental Rural',
  'Dispõe sobre o licenciamento ambiental de pequenas barragens', 'Regulamenta o registro de defensivos agrícolas', 'Institui a política nacional de bioinsumos',
  'Dispõe sobre a regularização fundiária em áreas rurais', 'Estabelece o marco temporal para demarcação de terras indígenas', 'Cria o programa de armazenagem em cooperativas',
  'Altera a tributação de insumos agropecuários', 'Dispõe sobre o autocontrole na inspeção sanitária', 'Institui incentivos ao etanol e ao biodiesel'
];
const ementasOutras = ['Dispõe sobre o ensino médio integral', 'Altera o Código de Trânsito Brasileiro', 'Institui a semana nacional de saúde mental', 'Dispõe sobre segurança cibernética', 'Altera a legislação do imposto de renda', 'Endurece penas para crimes violentos'];
const temasAgro = ['Agricultura, Pecuária, Pesca e Extrativismo'];
const anoAtual = new Date().getFullYear();
let vid = 0, pid = 100000;
for (let ano = 2023; ano <= anoAtual; ano++) {
  const vot = [], votos = [], ori = [], vp = [];
  for (let k = 0; k < 45; k++) {
    const isAgro = rnd() < .65, idProp = ++pid, idv = `${idProp}-${++vid}`;
    const ementa = isAgro ? pick(ementasAgro) : pick(ementasOutras);
    const tipoTxt = pick(['Aprovado o Projeto de Lei.', 'Rejeitado o Requerimento de urgência.', 'Mantido o texto. Destaque rejeitado.', 'Aprovada a Emenda substitutiva.']);
    const data = `${ano}-${String(2 + Math.floor(rnd() * 10)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`;
    const simEhAgro = rnd() < .75;
    let s = 0, n = 0; const porP = {};
    for (const d of deps) {
      if (rnd() < .1) continue;
      const pro = rnd() < (isAgro ? d.al : .5);
      const voto = (pro === simEhAgro) ? 'Sim' : (rnd() < .1 ? 'Obstrução' : 'Não');
      if (voto === 'Sim') s++; else n++;
      (porP[d.siglaPartido] ||= { S: 0, N: 0 })[voto === 'Sim' ? 'S' : 'N']++;
      votos.push({ idVotacao: idv, uriVotacao: '', dataHoraVoto: data + 'T18:00:00', voto, deputado_id: d.id, deputado_nome: d.nome, deputado_siglaPartido: d.siglaPartido, deputado_siglaUf: d.siglaUf, deputado_idLegislatura: 57 });
    }
    vot.push({ id: idv, uri: '', data, dataHoraRegistro: data + 'T18:00:00', siglaOrgao: 'PLEN', idOrgao: 180, aprovacao: s > n ? 1 : 0, votosSim: s, votosNao: n, votosOutros: 0, descricao: tipoTxt });
    vp.push({ idVotacao: idv, proposicao_id: idProp, proposicao_siglaTipo: pick(['PL', 'PL', 'PLP', 'MPV', 'PEC']), proposicao_numero: 100 + Math.floor(rnd() * 4000), proposicao_ano: ano - Math.floor(rnd() * 3), proposicao_ementa: ementa });
    for (const [sig, o] of Object.entries(porP)) ori.push({ idVotacao: idv, siglaOrgao: 'PLEN', siglaBancada: sig, orientacao: o.S >= o.N ? 'Sim' : 'Não' });
    { const gov = isAgro ? (simEhAgro ? 'Não' : 'Sim') : (rnd() < .7 ? 'Sim' : 'Não'), opo = gov === 'Sim' ? 'Não' : 'Sim';
      ori.push({ idVotacao: idv, siglaOrgao: 'PLEN', siglaBancada: 'Governo', orientacao: gov }, { idVotacao: idv, siglaOrgao: 'PLEN', siglaBancada: 'Oposição', orientacao: opo },
        { idVotacao: idv, siglaOrgao: 'PLEN', siglaBancada: 'Maioria', orientacao: rnd() < .8 ? gov : opo }, { idVotacao: idv, siglaOrgao: 'PLEN', siglaBancada: 'Minoria', orientacao: opo }); }
    await put(`${API}/proposicoes/${idProp}/temas`, isAgro ? [{ codTema: 40, tema: pick(temasAgro), relevancia: 0 }] : [{ codTema: 46, tema: /ensino/.test(ementa) ? 'Educação' : /Trânsito/.test(ementa) ? 'Viação, Transporte e Mobilidade' : /saúde/.test(ementa) ? 'Saúde' : /imposto/.test(ementa) ? 'Economia' : /crimes/.test(ementa) ? 'Segurança Pública' : 'Ciência, Tecnologia e Inovação', relevancia: 0 }]);
  }
  for (const [n, d] of [['votacoes', vot], ['votacoesVotos', votos], ['votacoesOrientacoes', ori], ['votacoesProposicoes', vp]])
    await put(`https://dadosabertos.camara.leg.br/arquivos/${n}/json/${n}-${ano}.json`, d);
}
await put(API + '/referencias/proposicoes/codTema', [{ cod: 62, nome: 'Agricultura, Pecuária, Pesca e Extrativismo' }, { cod: 41, nome: 'Educação' }]);
const listaAgro = Array.from({ length: 60 }, (_, i) => ({ id: 300000 + i, siglaTipo: pick(['PL', 'PL', 'PLP', 'PEC']), numero: 1000 + i * 7, ano: 2023 + (i % 4), ementa: pick(ementasAgro) }));
await put(`${API}/proposicoes?codTema=62&dataApresentacaoInicio=2023-01-01&siglaTipo=PL,PLP,PEC,MPV,PDL&itens=100&ordem=DESC&ordenarPor=id`, listaAgro);
const hojeF = new Date(), fimF = new Date(Date.now() + 21 * 864e5);
const dIso = d => d.toISOString().slice(0, 10);
const evs = [0, 1, 2].map(k => ({ id: 77000 + k, dataHoraInicio: dIso(new Date(Date.now() + (k * 2 + 1) * 864e5)) + 'T' + ['14:00', '10:00', '13:55'][k], descricaoTipo: ['Sessão Deliberativa Extraordinária', 'Sessão Deliberativa', 'Sessão Deliberativa'][k], descricao: 'Sessão do Plenário', situacao: 'Convocada' }));
await put(`${API}/eventos?idOrgao=180&dataInicio=${dIso(hojeF)}&dataFim=${dIso(fimF)}&itens=100&ordem=ASC&ordenarPor=dataHoraInicio`, evs);
for (const e of evs) {
  const itens = Array.from({ length: 4 }, (_, i) => { const x = listaAgro[(e.id % 10) * 4 + i]; return { ordem: i + 1, regime: pick(['Urgência (Art. 155, RICD)', 'Prioridade']), topico: 'Matéria sobre a mesa', ...(i === 0 ? { proposicao_: { id: x.id + 500000, siglaTipo: 'PAR', numero: 1, ano: 0, ementa: `Parecer da Comissão (CCJC) ao ${x.siglaTipo} ${x.numero}/${x.ano}` }, proposicaoRelacionada_: x } : { proposicao_: x }), relator: { nome: `${pick(nomes)} ${pick(sobren)}`, siglaPartido: pick(['PG', 'PC', 'PA']), siglaUf: pick(ufs) }, situacaoItem: 'Não apreciado' }; });
  await put(`${API}/eventos/${e.id}/pauta`, itens);
  for (const it of itens) await put(`${API}/proposicoes/${(it.proposicaoRelacionada_ || it.proposicao_).id}/relacionadas`, rnd() < .6 ? [{ id: (it.proposicaoRelacionada_ || it.proposicao_).id + 900000, siglaTipo: 'DTQ', numero: 1, ano: 2026, ementa: 'Destaque de bancada para votação em separado do art. 3º' }] : []);
}

{ // autoria fictícia
  const ano = new Date().getFullYear(), temasF = ['Agricultura, Pecuária, Pesca e Extrativismo', 'Saúde', 'Economia', 'Meio Ambiente e Desenvolvimento Sustentável', 'Educação', 'Segurança Pública'];
  const te = [], au = [];
  for (let i = 0; i < 400; i++) { const id = 500000 + i, tema = rnd() < .45 ? temasF[0] : pick(temasF); te.push({ uriProposicao: `https://dadosabertos.camara.leg.br/api/v2/proposicoes/${id}`, siglaTipo: 'PL', numero: i, ano, codTema: 1, tema }); const autor = tema === temasF[0] ? deps.filter(d => d.al > .6)[Math.floor(rnd() * 150)] : pick(deps); if (autor) au.push({ idProposicao: id, idDeputadoAutor: autor.id, nomeAutor: autor.nome }); }
  for (const x of listaAgro.slice(0, 40)) { te.push({ uriProposicao: `https://dadosabertos.camara.leg.br/api/v2/proposicoes/${x.id}`, siglaTipo: x.siglaTipo, numero: x.numero, ano, codTema: 62, tema: temasF[0] }); const autor = deps.filter(d => d.al > .7)[Math.floor(rnd() * 100)]; if (autor) au.push({ idProposicao: x.id, idDeputadoAutor: autor.id }); }
  await put(`https://dadosabertos.camara.leg.br/arquivos/proposicoesTemas/json/proposicoesTemas-${ano}.json`, te);
  await put(`https://dadosabertos.camara.leg.br/arquivos/proposicoesAutores/json/proposicoesAutores-${ano}.json`, au);
}
{ // detalhe com redes sociais e discursos fictícios
  const desdeF = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const frasesAgro = ['O crédito rural precisa chegar ao pequeno produtor e o Plano Safra deve ser ampliado.', 'Defendemos o seguro rural e a renegociação das dívidas do produtor rural.', 'O licenciamento ambiental não pode travar ferrovias e armazenagem.', 'O marco temporal garante segurança jurídica no campo.'];
  const frasesOutras = ['A saúde pública precisa de mais recursos para os hospitais.', 'A segurança pública exige combate ao crime organizado.', 'A educação básica deve ser prioridade com escolas em tempo integral.'];
  for (const d of deps) {
    const nome = d.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
    await put(`${API}/deputados/${d.id}`, { dados: { id: d.id, redeSocial: rnd() < .8 ? [`https://www.instagram.com/${nome}`, `https://twitter.com/${nome}`] : [] } });
    const n = Math.floor(rnd() * 12);
    await put(`${API}/deputados/${d.id}/discursos?dataInicio=${desdeF}&ordenarPor=dataHoraInicio&ordem=DESC&itens=100&pagina=1`, Array.from({ length: n }, () => ({ transcricao: rnd() < d.al ? pick(frasesAgro) : pick(frasesOutras) })));
  }
}
const coms = [['CAPADR', 'Comissão de Agricultura, Pecuária, Abastecimento e Desenvolvimento Rural', 51], ['CMADS', 'Comissão de Meio Ambiente e Desenvolvimento Sustentável', 27], ['CCJC', 'Comissão de Constituição e Justiça e de Cidadania', 66], ['CFT', 'Comissão de Finanças e Tributação', 41]];
let oid = 5000;
for (const [sigla, nome, n] of coms) {
  const o = ++oid;
  await put(`${API}/orgaos?sigla=${sigla}`, [{ id: o, sigla, nome, apelido: sigla }]);
  const pool = [...deps].sort(() => rnd() - .5).slice(0, n);
  await put(`${API}/orgaos/${o}/membros?itens=100`, pool.map((d, i) => ({ id: d.id, nome: d.nome, siglaPartido: d.siglaPartido, siglaUf: d.siglaUf, titulo: i === 0 ? 'Presidente' : i < 3 ? `${i}º Vice-Presidente` : 'Titular', codTitulo: i, dataInicio: '2025-03-01', dataFim: null })));
}
console.log('fixtures em', DIR);

// ---------- Senado (fictício) ----------
const SEN = 'https://legis.senado.leg.br/dadosabertos';
const putS = (p, d) => fs.writeFile(path.join(DIR, 'senado' + p.replace(/[^a-zA-Z0-9]+/g, '_') + '.json'), JSON.stringify(d));
const sen = []; let sid = 7000;
for (const [sigla, n, p] of [['PF', 7, .15], ['PA', 9, .2], ['PB', 8, .35], ['PE', 9, .55], ['PD', 10, .45], ['PC', 14, .72], ['PH', 10, .8], ['PG', 14, .9]])
  for (let i = 0; i < n; i++) sen.push({ id: ++sid, nome: sigla === 'PG' && i < 2 ? ['Tereza Cristina', 'Jaime Bagattoli'][i] : `${pick(nomes)} ${pick(sobren)}`, partido: sigla, uf: pick(ufs), al: Math.min(.97, Math.max(.03, p + (rnd() - .5) * .45)), gov: ['PF', 'PA', 'PB', 'PE'].includes(sigla) });
await putS('/senador/lista/atual.json', { ListaParlamentarEmExercicio: { Parlamentares: { Parlamentar: sen.map(s => ({ IdentificacaoParlamentar: { CodigoParlamentar: String(s.id), NomeParlamentar: s.nome, SiglaPartidoParlamentar: s.partido, UfParlamentar: s.uf, UrlFotoParlamentar: null } })) } } });
const colegs = [['1307', 'CRA', 'Comissão de Agricultura e Reforma Agrária', 17], ['50', 'CMA', 'Comissão de Meio Ambiente', 17], ['38', 'CAE', 'Comissão de Assuntos Econômicos', 27], ['34', 'CCJ', 'Comissão de Constituição, Justiça e Cidadania', 27], ['9999', 'FPAGRO', 'Frente Parlamentar Mista da Agropecuária', 0]];
await putS('/comissao/lista/colegiados.json', { ListaColegiados: { Colegiados: { Colegiado: colegs.map(([Codigo, Sigla, Nome]) => ({ Codigo, Sigla, Nome })) } } });
for (const [cod, , , n] of colegs) {
  const ms = n ? [...sen].sort(() => rnd() - .5).slice(0, n) : sen.filter(s => rnd() < s.al);
  await putS(`/composicao/comissao/${cod}.json`, { ComposicaoComissao: { Membros: { Membro: ms.map((s, i) => ({ IdentificacaoParlamentar: { CodigoParlamentar: String(s.id), NomeParlamentar: s.nome }, DescricaoParticipacao: 'Titular', DescricaoCargo: i === 0 ? 'Presidente' : undefined })) } } });
}
let seq = 4000;
for (let ano = 2023; ano <= anoAtual; ano++) {
  const lista = [], porData = {};
  for (let k = 0; k < 30; k++) {
    const isAgro = rnd() < .6, simEhAgro = rnd() < .75, s = ++seq;
    const data = `${ano}-${String(2 + Math.floor(rnd() * 10)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`;
    const votos = sen.filter(() => rnd() > .1).map(x => { const pro = rnd() < (isAgro ? x.al : .5); return { codigoParlamentar: x.id, nomeParlamentar: x.nome, siglaPartidoParlamentar: x.partido, siglaUFParlamentar: x.uf, siglaVotoParlamentar: pro === simEhAgro ? 'Sim' : 'Não' }; });
    const sim = votos.filter(v => v.siglaVotoParlamentar === 'Sim').length;
    lista.push({ codigoSessaoVotacao: 90000 + s, sequencialVotacao: s, dataSessao: data, sigla: 'PL', numero: String(100 + k), ano, identificacao: `PL ${100 + k}/${ano}`, ementa: isAgro ? pick(ementasAgro) : pick(ementasOutras), descricaoVotacao: pick(['Votação do Projeto de Lei', 'Requerimento de urgência', 'Emenda de Plenário']), resultadoVotacao: sim > votos.length - sim ? 'A' : 'R', votacaoSecreta: 'N', informeLegislativo: { siglaColegiado: 'PLEN' }, votos });
    const gv = isAgro ? (simEhAgro ? 'NÃO' : 'SIM') : (rnd() < .7 ? 'SIM' : 'NÃO'), op = gv === 'SIM' ? 'NÃO' : 'SIM';
    const ori = [{ partido: 'Governo', voto: gv }, { partido: 'Oposição', voto: op }, { partido: 'Maioria', voto: gv }, { partido: 'Minoria', voto: op }];
    for (const p of ['PA', 'PB', 'PC', 'PD', 'PE', 'PF', 'PG', 'PH']) { const vs = votos.filter(v => v.siglaPartidoParlamentar === p); const ss = vs.filter(v => v.siglaVotoParlamentar === 'Sim').length; ori.push({ partido: p, voto: ss >= vs.length - ss ? 'SIM' : 'NÃO' }); }
    (porData[data] ||= []).push({ sequencialVotacao: s, orientacoesLideranca: ori });
  }
  await putS(`/votacao?ano=${ano}`, lista);
  for (const [d, vs] of Object.entries(porData)) await putS(`/plenario/votacao/orientacaoBancada/${d.replace(/-/g, '')}.json`, { votacoes: vs });
}
{
  const m = `${hojeF.getFullYear()}${String(hojeF.getMonth() + 1).padStart(2, '0')}`;
  const amanha = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  await putS(`/plenario/agenda/mes/${m}.json`, { AgendaPlenario: { Sessoes: { Sessao: [{ CodigoSessao: '551', DataSessao: amanha, HoraInicioSessao: '14:00', DescricaoTipoSessao: 'Sessão Deliberativa Ordinária', Materias: { Materia: [0, 1, 2].map(i => ({ IdentificacaoMateria: { CodigoMateria: String(800 + i), SiglaSubtipoMateria: 'PL', NumeroMateria: String(120 + i), AnoMateria: '2026' }, EmentaMateria: ementasAgro[i] })) } }] } } });
}
for (const x of sen) await putS(`/senador/${x.id}/autorias.json`, { MateriasAutoriaParlamentar: { Parlamentar: { Autorias: { Autoria: Array.from({ length: 2 + Math.floor(rnd() * 6) }, () => ({ Materia: { IdentificacaoMateria: { AnoMateria: '2025' }, EmentaMateria: rnd() < x.al ? pick(ementasAgro) : pick(ementasOutras) } })) } } } });
console.log('fixtures do Senado criadas');
