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
const deps = []; let id = 200000;
for (const [sigla, n, p, gov] of partidos) for (let i = 0; i < n; i++) {
  const al = Math.min(.97, Math.max(.03, p + (rnd() - .5) * .5));
  deps.push({ id: ++id, nome: `${pick(nomes)} ${pick(sobren)}`, siglaPartido: sigla, siglaUf: pick(ufs), al, gov, urlFoto: null, email: null });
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
const ementasOutras = ['Dispõe sobre o ensino médio integral', 'Altera o Código de Trânsito Brasileiro', 'Institui a semana nacional de saúde mental', 'Dispõe sobre segurança cibernética'];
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
    ori.push({ idVotacao: idv, siglaOrgao: 'PLEN', siglaBancada: 'Governo', orientacao: isAgro ? (simEhAgro ? 'Não' : 'Sim') : 'Sim' });
    await put(`${API}/proposicoes/${idProp}/temas`, isAgro ? [{ codTema: 40, tema: pick(temasAgro), relevancia: 0 }] : [{ codTema: 46, tema: 'Educação', relevancia: 0 }]);
  }
  for (const [n, d] of [['votacoes', vot], ['votacoesVotos', votos], ['votacoesOrientacoes', ori], ['votacoesProposicoes', vp]])
    await put(`https://dadosabertos.camara.leg.br/arquivos/${n}/json/${n}-${ano}.json`, d);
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
