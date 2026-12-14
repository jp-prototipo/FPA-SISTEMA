// API de posições da FPA (Netlify Functions + Netlify Blobs).
// GET  /api/posicoes?casa=camara            -> todas as posições, pautas manuais e proposições acompanhadas
// POST /api/posicoes  (cabeçalho x-senha)    -> grava uma alteração
// A senha é a variável de ambiente ADMIN_SENHA, configurada no painel do Netlify.
import { getStore } from '@netlify/blobs';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

const vazio = () => ({ props: {}, votacoes: {}, destaques: {}, sessoes: {}, acompanhadas: {}, posts: {}, redes: {}, metricas: {}, historico: [] });
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const POS = new Set(['favoravel', 'contraria', 'indiferente', 'S', 'N', null]);
const limpa = (s, n = 500) => (s == null ? null : String(s).slice(0, n));

// ---------- usuários ----------
// O administrador entra com o usuário "admin" e a senha ADMIN_SENHA. Os demais usuários ficam guardados com senha cifrada (scrypt).
const iguais = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const cifrar = (senha, sal = randomBytes(16).toString('hex')) => `${sal}:${scryptSync(String(senha), sal, 32).toString('hex')}`;
const confere = (senha, guardado) => { const [sal, h] = String(guardado || '').split(':'); return !!sal && iguais(scryptSync(String(senha), sal, 32).toString('hex'), h); };
async function autenticar(req, store) {
  const login = (req.headers.get('x-usuario') || '').trim().toLowerCase(), senha = req.headers.get('x-senha') || '';
  if (!login || !senha) return null;
  if (login === 'admin') return process.env.ADMIN_SENHA && iguais(senha, process.env.ADMIN_SENHA) ? { login: 'admin', nome: 'Administrador', papel: 'admin' } : null;
  const us = (await store.get('usuarios', { type: 'json' })) || {};
  const u = us[login];
  return u && u.ativo !== false && confere(senha, u.senha) ? { login, nome: u.nome, papel: u.papel || 'editor' } : null;
}

export default async (req) => {
  const url = new URL(req.url);
  const casa = (url.searchParams.get('casa') || 'camara') === 'senado' ? 'senado' : 'camara';
  const store = getStore({ name: 'radar-fpa', consistency: 'strong' });

  if (req.method === 'GET') {
    if (url.searchParams.get('verificar') === '1') { const u = await autenticar(req, store); return json({ ok: !!u, usuario: u, configurada: !!process.env.ADMIN_SENHA }); }
    if (url.searchParams.get('usuarios') === '1') {
      const u = await autenticar(req, store); if (u?.papel !== 'admin') return json({ erro: 'Só administradores.' }, 403);
      const us = (await store.get('usuarios', { type: 'json' })) || {};
      return json(Object.entries(us).map(([login, x]) => ({ login, nome: x.nome, papel: x.papel, ativo: x.ativo !== false, criadoEm: x.criadoEm, criadoPor: x.criadoPor })));
    }
    return json((await store.get(casa, { type: 'json' })) || vazio());
  }
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405);
  if (!process.env.ADMIN_SENHA) return json({ erro: 'Defina a variável ADMIN_SENHA no Netlify para liberar a edição.' }, 503);
  const usuario = await autenticar(req, store);
  if (!usuario) return json({ erro: 'Usuário ou senha incorretos.' }, 401);

  let b; try { b = await req.json(); } catch { return json({ erro: 'Corpo inválido' }, 400); }
  if (b.acao === 'usuario') { // gestão da equipe (só administradores)
    if (usuario.papel !== 'admin') return json({ erro: 'Só administradores podem gerenciar a equipe.' }, 403);
    const us = (await store.get('usuarios', { type: 'json' })) || {};
    const login = String(b.login || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!login || login === 'admin') return json({ erro: 'Login inválido. Use letras, números, ponto ou hífen.' }, 400);
    if (b.remover) delete us[login];
    else {
      const atual = us[login] || {};
      if (!atual.senha && !b.senha) return json({ erro: 'Defina uma senha inicial.' }, 400);
      if (b.senha && String(b.senha).length < 8) return json({ erro: 'A senha precisa ter pelo menos 8 caracteres.' }, 400);
      us[login] = { ...atual, nome: limpa(b.nome, 80) || atual.nome || login, papel: b.papel === 'admin' ? 'admin' : 'editor', ativo: b.ativo !== false,
        senha: b.senha ? cifrar(b.senha) : atual.senha, criadoEm: atual.criadoEm || new Date().toISOString(), criadoPor: atual.criadoPor || usuario.nome };
    }
    await store.setJSON('usuarios', us);
    return json({ ok: true });
  }
  if (b.acao === 'trocarSenha') {
    if (usuario.login === 'admin') return json({ erro: 'A senha do administrador é trocada na variável ADMIN_SENHA do Netlify.' }, 400);
    if (!b.nova || String(b.nova).length < 8) return json({ erro: 'A nova senha precisa ter pelo menos 8 caracteres.' }, 400);
    const us = (await store.get('usuarios', { type: 'json' })) || {}; us[usuario.login].senha = cifrar(b.nova); await store.setJSON('usuarios', us);
    return json({ ok: true });
  }
  const c = b.casa === 'senado' ? 'senado' : 'camara';
  if (b.acao === 'recalcular') {
    if (!process.env.BUILD_HOOK_URL) return json({ erro: 'Defina BUILD_HOOK_URL no Netlify para recalcular pelo site.' }, 503);
    await fetch(process.env.BUILD_HOOK_URL, { method: 'POST', body: '{}' });
    return json({ ok: true });
  }
  const dados = (await store.get(c, { type: 'json' })) || vazio();
  for (const k of Object.keys(vazio())) dados[k] ||= vazio()[k];
  const chave = limpa(b.chave, 120), autor = usuario.nome, em = new Date().toISOString();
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
      else { const ant = dados.acompanhadas[chave] || {}; dados.acompanhadas[chave] = { rotulo: limpa(b.rotulo, 60) || ant.rotulo || chave, ementa: limpa(b.ementa, 600) || ant.ementa || '', interesse: b.interesse !== undefined ? limpa(b.interesse, 80) : ant.interesse || '', prioridade: b.prioridade !== undefined ? limpa(b.prioridade, 10) : ant.prioridade || '', nota: b.nota !== undefined ? limpa(b.nota) : ant.nota || '', autor, em }; }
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
    case 'metrica': { // seguidores e votos informados pela equipe para o índice de autoridade
      const m = dados.metricas ||= {}; const o = { ...(m[chave] || {}) };
      if (b.seguidores && typeof b.seguidores === 'object') o.seguidores = Object.fromEntries(Object.entries(b.seguidores).slice(0, 8).map(([k, v]) => [limpa(k, 20), Math.max(0, Math.min(1e10, Math.round(Number(v) || 0)))]).filter(([, v]) => v > 0));
      if (b.votos !== undefined) { const v = Math.round(Number(b.votos) || 0); if (v > 0) o.votos = v; else delete o.votos; }
      if (Array.isArray(b.cargos)) o.cargos = b.cargos.slice(0, 12).map(c => ({ tipo: limpa(c.tipo, 80), orgao: limpa(c.orgao, 100) || '', atual: !!c.atual })).filter(c => c.tipo);
      o.autor = autor; o.em = em; m[chave] = o;
      break;
    }
    default: return json({ erro: 'Tipo inválido' }, 400);
  }
  dados.historico = [{ tipo: b.tipo, chave, pos: b.pos ?? null, autor, em }, ...(dados.historico || [])].slice(0, 300);
  await store.setJSON(c, dados);
  return json({ ok: true, dados });
};

export const config = { path: '/api/posicoes' };
