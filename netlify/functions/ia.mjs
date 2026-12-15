// Leitura de projetos por inteligência artificial para a aba Indicação.
// POST /api/ia  { texto, casa, papel, colegiado, temas, candidatos: [...] }
// Exige login da equipe (cabeçalhos x-usuario e x-senha) e uma chave de IA no Netlify:
//  - GROQ_API_KEY (gratuita, console.groq.com; opcional GROQ_MODEL), ou
//  - ANTHROPIC_API_KEY (paga, console.anthropic.com; opcional ANTHROPIC_MODEL).
// Se as duas existirem, usa o Groq.
import { getStore } from '@netlify/blobs';
import { scryptSync, timingSafeEqual } from 'node:crypto';

const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const iguais = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const confere = (senha, guardado) => { const [sal, h] = String(guardado || '').split(':'); return !!sal && iguais(scryptSync(String(senha), sal, 32).toString('hex'), h); };
async function autenticar(req) {
  const login = (req.headers.get('x-usuario') || '').trim().toLowerCase(), senha = req.headers.get('x-senha') || '';
  if (!login || !senha) return null;
  if (login === 'admin') return process.env.ADMIN_SENHA && iguais(senha, process.env.ADMIN_SENHA) ? { login } : null;
  const us = (await getStore({ name: 'radar-fpa', consistency: 'strong' }).get('usuarios', { type: 'json' })) || {};
  const u = us[login];
  return u && u.ativo !== false && confere(senha, u.senha) ? { login } : null;
}

const SISTEMA = `Você é analista legislativo da Frente Parlamentar da Agropecuária (FPA), no Congresso Nacional do Brasil.
Recebe o texto de um projeto (ou ideia de projeto) e uma lista de parlamentares com dados objetivos: alinhamento com a FPA nas votações do agro (0 a 100), alinhamento nos temas do projeto, governismo, índice de autoridade (poder político, 0 a 100), projetos que já apresentou por tema, temas que mais cita em discursos, cargos e comissões.
Tarefa:
1. Ler o projeto e dizer, em poucas linhas, do que se trata, quais setores atinge, os pontos sensíveis para o agro e qual posição a FPA provavelmente deveria adotar.
2. Escolher os 5 parlamentares da lista com melhor perfil para o papel pedido (relatoria ou autoria), pensando em: domínio do assunto (projetos e discursos no tema), alinhamento com a FPA no tema, capacidade de fazer o projeto andar (autoridade, cargos, presença na comissão) e trânsito político (partido, governismo). Explique cada escolha com os dados recebidos.
3. Apontar até 3 nomes da lista que seria melhor evitar para esse papel, com o motivo.
Regras: use apenas os dados fornecidos, não invente números nem cargos; cite os números quando ajudarem; escreva em português do Brasil, frases curtas; use somente ids que estão na lista.
Responda APENAS com um objeto JSON, sem texto antes ou depois, neste formato:
{"leitura":{"resumo":"","setores":[""],"temas":[""],"pontos_sensiveis":[""],"posicao_sugerida":"favoravel|contraria|indiferente|analisar","justificativa_posicao":""},
"indicados":[{"id":0,"motivo":"","pontos_fortes":[""],"ressalvas":[""]}],
"evitar":[{"id":0,"motivo":""}]}`;

// remove espaços, quebras de linha e aspas que às vezes vêm junto ao colar a chave no Netlify
const limpa = v => String(v || '').trim().replace(/^["'\s]+|["'\s]+$/g, '');
// a chave é reconhecida pelo começo (gsk_ = Groq, sk-ant- = Anthropic), seja qual for a variável em que foi colada
const chaves = () => [process.env.GROQ_API_KEY, process.env.ANTHROPIC_API_KEY, process.env.IA_API_KEY].map(limpa).filter(Boolean);
const chaveGroq = () => chaves().find(k => k.startsWith('gsk_')) || '';
const chaveAPI = () => chaves().find(k => k.startsWith('sk-ant-')) || limpa(process.env.ANTHROPIC_API_KEY);
// modelos gratuitos do Groq, em ordem de preferência (o primeiro que existir é usado)
const MODELOS_GROQ = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];
async function viaGroq(sistema, pedido) {
  const modelos = process.env.GROQ_MODEL ? [limpa(process.env.GROQ_MODEL)] : MODELOS_GROQ;
  let ultimo = null;
  for (const model of modelos) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${chaveGroq()}` },
      body: JSON.stringify({ model, temperature: 0.3, max_tokens: 2500, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: sistema }, { role: 'user', content: pedido }] })
    }).catch(e => ({ ok: false, status: 0, text: async () => e.message }));
    if (r.ok) { const j = await r.json(); return { ok: true, texto: j.choices?.[0]?.message?.content || '' }; }
    const t = await r.text(); ultimo = { status: r.status, t };
    if (!(r.status === 404 || /model.*(not found|decommissioned|does not exist)/i.test(t))) break; // só tenta o próximo modelo se este não existir
  }
  return { ok: false, ...ultimo };
}
const MSG_GROQ = {
  401: 'O Groq recusou a chave. Confira no Netlify se a variável GROQ_API_KEY tem a chave completa (começa com gsk_), sem espaços, e faça um novo deploy.',
  413: 'O pedido ficou grande demais para o plano gratuito. Encurte o texto do projeto e tente de novo.',
  429: 'O limite gratuito do Groq foi atingido (por minuto ou por dia). Espere um pouco e tente de novo.'
};
const MSG = {
  401: 'A Anthropic recusou a chave. Confira no Netlify se a variável ANTHROPIC_API_KEY tem a chave completa (começa com sk-ant-), sem espaços, e se ela não foi apagada em console.anthropic.com. Depois faça um novo deploy.',
  403: 'A chave não tem permissão para usar a API. Verifique a chave e o espaço de trabalho em console.anthropic.com.',
  404: 'O modelo configurado não foi encontrado. Remova ou corrija a variável ANTHROPIC_MODEL no Netlify.',
  429: 'Muitas leituras seguidas ou limite da conta atingido. Espere um minuto e tente de novo.',
  529: 'A IA está sobrecarregada agora. Tente de novo em alguns minutos.'
};
export default async (req) => {
  if (req.method !== 'POST') return json({ erro: 'Use POST.' }, 405);
  const usarGroq = !!chaveGroq();
  if (!usarGroq && !chaveAPI()) return json({ erro: 'A leitura por IA ainda não foi ligada: cadastre a variável GROQ_API_KEY (gratuita, em console.groq.com) no Netlify e faça um novo deploy.' }, 503);
  if (!usarGroq && !chaveAPI().startsWith('sk-ant-')) return json({ erro: `A chave cadastrada no Netlify não é reconhecida (começa com "${chaveAPI().slice(0, 4)}…"). A chave gratuita do Groq começa com gsk_ e a da Anthropic com sk-ant-. Crie a chave em console.groq.com → API Keys, cadastre no Netlify como GROQ_API_KEY e faça um novo deploy.` }, 503);
  if (!(await autenticar(req))) return json({ erro: 'Entre com seu usuário para usar a leitura por IA.' }, 401);
  let b; try { b = await req.json(); } catch { return json({ erro: 'Pedido inválido.' }, 400); }
  const texto = String(b.texto || '').slice(0, 12000).trim();
  if (texto.length < 30) return json({ erro: 'Escreva ao menos uma frase sobre o projeto.' }, 400);
  // no plano gratuito o pedido precisa ser menor: menos candidatos e texto mais curto
  const candidatos = (b.candidatos || []).slice(0, usarGroq ? 22 : 45);
  const pedido = `Casa: ${b.casa === 'senado' ? 'Senado Federal' : 'Câmara dos Deputados'}
Papel: ${b.papel === 'autor' ? 'autoria do projeto' : 'relatoria'}
Colegiado: ${b.colegiado || 'Plenário'}
Temas identificados automaticamente: ${(b.temas || []).join(', ') || 'nenhum'}

PROJETO:
${usarGroq ? texto.slice(0, 5000) : texto}

PARLAMENTARES (JSON):
${JSON.stringify(candidatos)}`;
  let saida = '';
  if (usarGroq) {
    const g = await viaGroq(SISTEMA, pedido);
    if (!g.ok) return json({ erro: MSG_GROQ[g.status] || (/rate limit|tokens per/i.test(g.t || '') ? MSG_GROQ[429] : `A IA não respondeu (${g.status}). ${String(g.t || '').slice(0, 200)}`) }, 502);
    saida = g.texto;
  } else {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': chaveAPI(), 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 2500, system: SISTEMA, messages: [{ role: 'user', content: pedido }] })
    }).catch(e => ({ ok: false, status: 0, text: async () => e.message }));
    if (!r.ok) {
      const t = await r.text();
      const credito = /credit balance|billing/i.test(t) ? 'A conta da Anthropic está sem créditos. Adicione créditos em console.anthropic.com → Billing.' : null;
      return json({ erro: credito || MSG[r.status] || `A IA não respondeu (${r.status}). ${t.slice(0, 200)}` }, 502);
    }
    const j = await r.json();
    saida = (j.content || []).map(c => c.text || '').join('');
  }
  const ini = saida.indexOf('{'), fim = saida.lastIndexOf('}');
  let dados; try { dados = JSON.parse(saida.slice(ini, fim + 1)); } catch { return json({ erro: 'A IA respondeu fora do formato esperado. Tente de novo.' }, 502); }
  const ids = new Set(candidatos.map(c => c.id));
  dados.indicados = (dados.indicados || []).filter(x => ids.has(x.id)).slice(0, 5);
  dados.evitar = (dados.evitar || []).filter(x => ids.has(x.id)).slice(0, 3);
  return json({ ok: true, ...dados });
};

export const config = { path: '/api/ia' };
