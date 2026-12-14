// Leitura de projetos por inteligência artificial (Claude, da Anthropic) para a aba Indicação.
// POST /api/ia  { texto, casa, papel, colegiado, temas, candidatos: [...] }
// Exige login da equipe (cabeçalhos x-usuario e x-senha) e a variável ANTHROPIC_API_KEY no Netlify.
// Opcional: ANTHROPIC_MODEL (padrão claude-sonnet-5-5).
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

export default async (req) => {
  if (req.method !== 'POST') return json({ erro: 'Use POST.' }, 405);
  if (!process.env.ANTHROPIC_API_KEY) return json({ erro: 'A leitura por IA ainda não foi ligada: falta a variável ANTHROPIC_API_KEY no Netlify.' }, 503);
  if (!(await autenticar(req))) return json({ erro: 'Entre com seu usuário para usar a leitura por IA.' }, 401);
  let b; try { b = await req.json(); } catch { return json({ erro: 'Pedido inválido.' }, 400); }
  const texto = String(b.texto || '').slice(0, 12000).trim();
  if (texto.length < 30) return json({ erro: 'Escreva ao menos uma frase sobre o projeto.' }, 400);
  const candidatos = (b.candidatos || []).slice(0, 45);
  const pedido = `Casa: ${b.casa === 'senado' ? 'Senado Federal' : 'Câmara dos Deputados'}
Papel: ${b.papel === 'autor' ? 'autoria do projeto' : 'relatoria'}
Colegiado: ${b.colegiado || 'Plenário'}
Temas identificados automaticamente: ${(b.temas || []).join(', ') || 'nenhum'}

PROJETO:
${texto}

PARLAMENTARES (JSON):
${JSON.stringify(candidatos)}`;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 2500, system: SISTEMA, messages: [{ role: 'user', content: pedido }] })
  }).catch(e => ({ ok: false, status: 0, text: async () => e.message }));
  if (!r.ok) { const t = await r.text(); return json({ erro: `A IA não respondeu (${r.status}). ${t.slice(0, 200)}` }, 502); }
  const j = await r.json();
  const saida = (j.content || []).map(c => c.text || '').join('');
  const ini = saida.indexOf('{'), fim = saida.lastIndexOf('}');
  let dados; try { dados = JSON.parse(saida.slice(ini, fim + 1)); } catch { return json({ erro: 'A IA respondeu fora do formato esperado. Tente de novo.' }, 502); }
  const ids = new Set(candidatos.map(c => c.id));
  dados.indicados = (dados.indicados || []).filter(x => ids.has(x.id)).slice(0, 5);
  dados.evitar = (dados.evitar || []).filter(x => ids.has(x.id)).slice(0, 3);
  return json({ ok: true, ...dados });
};

export const config = { path: '/api/ia' };
