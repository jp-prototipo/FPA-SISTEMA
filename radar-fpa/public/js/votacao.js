// Simulação de votação por assento e leitura do caminho de tramitação a partir do despacho.
import { norm, phi } from './core.js';

// ---------- regras de aprovação ----------
// Câmara (RICD art. 56 e 183) e Senado (RISF art. 109 e 288): deliberação exige maioria absoluta presente;
// aprova-se por maioria simples dos votos, salvo quórum qualificado (PLP: maioria absoluta; PEC: três quintos).
export function regraDe(rotulo, ondePlenario) {
  if (!ondePlenario) return 'simples';
  if (/^PEC\b/i.test(rotulo || '')) return 'pec';
  if (/^PLP\b/i.test(rotulo || '')) return 'absoluta';
  return 'simples';
}
export const REGRA_TXT = { simples: 'maioria dos votos, com maioria absoluta presente', absoluta: 'maioria absoluta dos membros', pec: 'três quintos dos membros' };

// gerador pseudoaleatório com semente (a mesma simulação dá sempre o mesmo resultado)
function rng(seed = 12345) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// assentos: [{ q, p, qs, ps }] → q/p: chance de o titular estar presente / votar Sim;
// qs/ps: chance de um suplente ocupar a vaga na ausência do titular / de ele votar Sim.
// Ausentes e abstenções contam fora; obstrução é tratada como ausência.
export function simular(assentos, regra, { rodadas = 4000, seed = 7 } = {}) {
  const N = assentos.length, quorum = Math.floor(N / 2) + 1;
  const alvo = regra === 'pec' ? Math.ceil(3 * N / 5) : regra === 'absoluta' ? quorum : null;
  const r = rng(seed); let ok = 0, okQ = 0; const sims = [], naos = [], pres = [];
  for (let k = 0; k < rodadas; k++) {
    let s = 0, n = 0, pr = 0;
    for (const a of assentos) {
      let p = null;
      if (r() < a.q) p = a.p; else if (a.qs && r() < a.qs) p = a.ps;
      if (p == null) continue;
      pr++; if (r() < p) s++; else n++;
    }
    const temQ = pr >= quorum; if (temQ) okQ++;
    if (temQ && (alvo != null ? s >= alvo : s > n)) ok++;
    sims.push(s); naos.push(n); pres.push(pr);
  }
  const q = (arr, f) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(f * a.length))]; };
  const med = arr => arr.reduce((x, y) => x + y, 0) / arr.length;
  return { N, quorum, alvo, chance: ok / rodadas, chanceQuorum: okQ / rodadas, sim: med(sims), nao: med(naos), presentes: med(pres), faixaSim: [q(sims, 0.1), q(sims, 0.9)] };
}

// estimativa rápida (aproximação normal) para comparar muitos cenários; a tela final usa simular()
export function estimar(assentos, regra) {
  const N = assentos.length, quorum = Math.floor(N / 2) + 1;
  const alvo = regra === 'pec' ? Math.ceil(3 * N / 5) : regra === 'absoluta' ? quorum : null;
  let mP = 0, vP = 0, mS = 0, vS = 0, mD = 0, vD = 0;
  for (const a of assentos) {
    const qs = a.qs || 0, qe = a.q + (1 - a.q) * qs; if (!qe) continue;
    const pe = (a.q * a.p + (1 - a.q) * qs * (a.ps ?? 0.5)) / qe;
    mP += qe; vP += qe * (1 - qe);
    const s1 = qe * pe; mS += s1; vS += s1 * (1 - s1);
    const e = qe * (2 * pe - 1); mD += e; vD += qe - e * e;
  }
  const pQ = 1 - phi((quorum - 0.5 - mP) / Math.sqrt(Math.max(vP, 1e-6)));
  const pV = alvo == null ? 1 - phi((0.5 - mD) / Math.sqrt(Math.max(vD, 1e-6))) : 1 - phi((alvo - 0.5 - mS) / Math.sqrt(Math.max(vS, 1e-6)));
  return { N, quorum, alvo, chance: pQ * pV, sim: mS, nao: mP - mS, presentes: mP };
}

// ---------- despacho e caminho ----------
const SEM_COMISSAO = /^comissao (de |da |do |dos |das )?/;
// texto sem acentos, pontuação e palavras curtas ("de", "e", "da"), para comparar nomes de comissão com o despacho
const limpa = t => ' ' + norm(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 || /^\d+$/.test(w)).join(' ') + ' ';
const chaveNome = nome => ' ' + limpa(norm(nome).replace(SEM_COMISSAO, '')).trim().split(' ').slice(0, 3).join(' ') + ' ';

// devolve as etapas previstas no despacho mais recente, com a situação de cada uma
export function caminho({ casa, rotulo, itens = [], situacao = null, comissoes = [] }) {
  const crono = [...itens].sort((a, b) => String(a.data).localeCompare(String(b.data)));
  const ehDespacho = e => { const t = norm(`${e.texto || ''} ${e.detalhe || ''}`); return casa === 'camara'
    ? /(as|a) comiss(ao|oes)|revejo o despacho|despacho|distribui/.test(t) && comissoes.some(c => limpa(t).includes(chaveNome(c.nome)))
    : /(despach|distribu|a cra|a ccj|a cae|a cma|as comissoes|a comissao)/.test(t) && /\bc[a-z]{1,5}\b/.test(t); };
  const desp = [...crono].reverse().find(ehDespacho);
  const texto = desp ? `${desp.detalhe || ''} ${desp.texto || ''}` : '';
  const t = norm(texto), tl = limpa(texto);
  let etapas = [];
  if (desp) {
    if (casa === 'camara') {
      etapas = comissoes.map(c => ({ c, i: tl.indexOf(chaveNome(c.nome)) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i).map(x => {
        const depois = tl.slice(x.i, x.i + 220);
        const papel = /art 54/.test(depois.slice(0, 90)) ? (/merito/.test(depois.slice(0, 90)) ? 'Mérito e Art. 54' : 'Art. 54 (admissibilidade)') : 'Mérito';
        return { sigla: x.c.sigla, nome: x.c.nome, papel };
      });
      if (/comissao especial/.test(t)) etapas.push({ sigla: 'ESPECIAL', nome: 'Comissão Especial', papel: 'Mérito', especial: true });
    } else {
      const siglas = (String(texto).match(/\bC[A-Z]{1,5}\b/g) || []).filter((s, i, a) => a.indexOf(s) === i);
      etapas = siglas.map(sg => ({ sigla: sg, nome: comissoes.find(c => c.sigla === sg)?.nome || sg, papel: 'Mérito' }));
    }
  }
  const conclusiva = casa === 'camara' ? /apreciacao conclusiva|art\.? ?24,? ?ii\b/.test(t) && !/sujeita a apreciacao do plenario/.test(t) : /terminativ/.test(t);
  if (casa === 'senado' && conclusiva && etapas.length) etapas[etapas.length - 1].papel = 'Decisão terminativa';
  if (casa === 'camara' && conclusiva && etapas.length) etapas.filter(e => !/^Art\. 54 \(/.test(e.papel)).forEach(e => { e.papel += ' (conclusiva)'; });
  const plenario = /^(PEC|PLP|MPV|PLV)\b/i.test(rotulo || '') || !conclusiva;
  // situação de cada etapa: concluída (parecer aprovado ou já passou), atual (onde está agora) ou pendente
  const atual = situacao?.orgao ? String(situacao.orgao).toUpperCase() : (crono.at(-1)?.orgao || '').toUpperCase();
  const desde = desp?.data || '';
  const aprovadoEm = sg => crono.some(e => String(e.data) >= desde && String(e.orgao || '').toUpperCase() === sg && /aprovad[oa] o parecer|parecer.{0,40}aprovad|aprovado o relatorio|relatorio.{0,30}aprovad|aprovad[oa] (o projeto|a materia)/.test(norm(`${e.texto} ${e.detalhe}`)));
  const relatorEm = sg => { const e = [...crono].reverse().find(x => String(x.orgao || '').toUpperCase() === sg && /designad[oa] relator|relator[a]?,? dep|relator[a]? designad/.test(norm(`${x.texto} ${x.detalhe}`))); const m = e && String(`${e.detalhe || ''} ${e.texto || ''}`).match(/Relator[a]?,?\s*(?:Dep\.|Sen\.)?\s*([^()\n;]+?\s*\([A-Za-z]+-[A-Z]{2}\))/); return m ? m[1].trim() : null; };
  const iAtual = etapas.findIndex(e => e.sigla === atual);
  etapas.forEach((e, i) => { e.status = aprovadoEm(e.sigla) || (iAtual > i) ? 'concluida' : i === iAtual ? 'atual' : 'pendente'; e.relator = relatorEm(e.sigla); });
  if (plenario) etapas.push({ sigla: 'PLEN', nome: 'Plenário', papel: /^PEC/i.test(rotulo || '') ? 'Dois turnos' : 'Votação final', status: atual === 'PLEN' || /pronta para pauta no plenario|aguardando deliberacao.*plenario/.test(norm(situacao?.texto || '')) ? 'atual' : 'pendente' });
  return { etapas, conclusiva, plenario, despacho: texto.trim(), data: desp?.data || null, encontrado: !!desp };
}
