// API de posições da FPA (Netlify Functions + Netlify Blobs).
// GET  /api/posicoes?casa=camara            -> todas as posições, pautas manuais e proposições acompanhadas
// POST /api/posicoes  (cabeçalho x-senha)    -> grava uma alteração
// A senha é a variável de ambiente ADMIN_SENHA, configurada no painel do Netlify.
import { getStore } from '@netlify/blobs';

const vazio = () => ({ props: {}, votacoes: {}, destaques: {}, sessoes: {}, acompanhadas: {}, posts: {}, redes: {}, historico: [] });
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const POS = new Set(['favoravel', 'contraria', 'indiferente', 'S', 'N', null]);
const limpa = (s, n = 500) => (s == null ? null : String(s).slice(0, n));

function senhaOk(req) {
  const esperada = process.env.ADMIN_SENHA || '';
  const dada = req.headers.get('x-senha') || '';
  if (!esperada || dada.length !== esperada.length) return false;
  let d = 0; for (let i = 0; i < dada.length; i++) d |= dada.charCodeAt(i) ^ esperada.charCodeAt(i);
  return d === 0;
}

export default async (req) => {
  const url = new URL(req.url);
  const casa = (url.searchParams.get('casa') || 'camara') === 'senado' ? 'senado' : 'camara';
  const store = getStore({ name: 'radar-fpa', consistency: 'strong' });

  if (req.method === 'GET') {
    if (url.searchParams.get('verificar') === '1') return json({ ok: senhaOk(req), configurada: !!process.env.ADMIN_SENHA });
    return json((await store.get(casa, { type: 'json' })) || vazio());
  }
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405);
  if (!process.env.ADMIN_SENHA) return json({ erro: 'Defina a variável ADMIN_SENHA no Netlify para liberar a edição.' }, 503);
  if (!senhaOk(req)) return json({ erro: 'Senha incorreta.' }, 401);

  let b; try { b = await req.json(); } catch { return json({ erro: 'Corpo inválido' }, 400); }
  const c = b.casa === 'senado' ? 'senado' : 'camara';
  if (b.acao === 'recalcular') {
    if (!process.env.BUILD_HOOK_URL) return json({ erro: 'Defina BUILD_HOOK_URL no Netlify para recalcular pelo site.' }, 503);
    await fetch(process.env.BUILD_HOOK_URL, { method: 'POST', body: '{}' });
    return json({ ok: true });
  }
  const dados = (await store.get(c, { type: 'json' })) || vazio();
  for (const k of Object.keys(vazio())) dados[k] ||= vazio()[k];
  const chave = limpa(b.chave, 120), autor = limpa(b.autor, 80) || 'equipe', em = new Date().toISOString();
  if (!chave) return json({ erro: 'Chave ausente' }, 400);

  switch (b.tipo) {
    case 'prop': // posição sobre a proposição inteira
      if (!POS.has(b.pos)) return json({ erro: 'Posição inválida' }, 400);
      if (b.pos === null) delete dados.props[chave];
      else dados.props[chave] = { pos: b.pos, nota: limpa(b.nota), autor, em, rotulo: limpa(b.rotulo, 60), ementa: limpa(b.ementa, 600) };
      break;
    case 'votacao': // posição numa votação específica (Sim/Não/indiferente)
      if (!POS.has(b.pos)) return json({ erro: 'Posição inválida' }, 400);
      if (b.pos === null) delete dados.votacoes[chave]; else dados.votacoes[chave] = { pos: b.pos, nota: limpa(b.nota), autor, em };
      break;
    case 'destaque': { // destaques de uma proposição em pauta
      const lista = dados.destaques[chave] ||= [];
      if (b.remover != null) dados.destaques[chave] = lista.filter(d => d.id !== b.remover);
      else {
        if (!POS.has(b.pos)) return json({ erro: 'Posição inválida' }, 400);
        const id = limpa(b.id, 40) || Math.random().toString(36).slice(2, 10);
        const item = { id, texto: limpa(b.texto, 400), bancada: limpa(b.bancada, 80), pos: b.pos, nota: limpa(b.nota), autor, em };
        const i = lista.findIndex(d => d.id === id); if (i >= 0) lista[i] = item; else lista.push(item);
      }
      break;
    }
    case 'sessao': // sessão cadastrada à mão: { data, titulo, itens: [{chave, rotulo, ementa}] }
      if (b.remover) delete dados.sessoes[chave];
      else dados.sessoes[chave] = { data: limpa(b.data, 20), titulo: limpa(b.titulo, 120), itens: (b.itens || []).slice(0, 80).map(x => ({ chave: limpa(x.chave, 60), rotulo: limpa(x.rotulo, 60), ementa: limpa(x.ementa, 600) })), autor, em };
      break;
    case 'acompanhar': // proposição adicionada manualmente à lista
      if (b.remover) delete dados.acompanhadas[chave];
      else dados.acompanhadas[chave] = { rotulo: limpa(b.rotulo, 60), ementa: limpa(b.ementa, 600), autor, em };
      break;
    case 'post': { // publicação de rede social registrada para um parlamentar
      const lista = dados.posts[chave] ||= [];
      if (b.remover != null) dados.posts[chave] = lista.filter(x => x.id !== b.remover);
      else for (const x of (b.itens || []).slice(0, 200)) lista.unshift({ id: Math.random().toString(36).slice(2, 10), texto: limpa(x.texto, 3000), link: limpa(x.link, 400), data: limpa(x.data, 20), rede: limpa(x.rede, 20) || 'instagram', autor, em });
      dados.posts[chave] = dados.posts[chave].slice(0, 1000);
      break;
    }
    case 'rede': // corrige ou adiciona o perfil de rede social
      dados.redes[chave] = { ...(dados.redes[chave] || {}), [limpa(b.rede, 20)]: limpa(b.url, 300) };
      break;
    default: return json({ erro: 'Tipo inválido' }, 400);
  }
  dados.historico = [{ tipo: b.tipo, chave, pos: b.pos ?? null, autor, em }, ...(dados.historico || [])].slice(0, 300);
  await store.setJSON(c, dados);
  return json({ ok: true, dados });
};

export const config = { path: '/api/posicoes' };
