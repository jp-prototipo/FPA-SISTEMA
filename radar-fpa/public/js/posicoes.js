// Posições da FPA gravadas pela equipe (API /api/posicoes no Netlify).
// Fora do Netlify (teste local), grava no próprio navegador para demonstração.
const VAZIO = () => ({ props: {}, votacoes: {}, destaques: {}, sessoes: {}, acompanhadas: {}, posts: {}, redes: {}, metricas: {}, historico: [] });
const cache = {};
let modoLocal = false;
const sess = { get nome() { return localStorage.getItem('radar-nome') || ''; }, get login() { return localStorage.getItem('radar-login') || ''; }, get papel() { return localStorage.getItem('radar-papel') || ''; }, get senha() { return sessionStorage.getItem('radar-senha') || ''; } };
const cab = () => ({ 'x-usuario': sess.login, 'x-senha': sess.senha });

export const logado = () => !!sess.senha;
export const ehLocal = () => modoLocal;

export async function carregar(casa, forcar = false) {
  if (cache[casa] && !forcar) return cache[casa];
  try {
    const r = await fetch(`/api/posicoes?casa=${casa}`, { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw new Error(r.status);
    cache[casa] = { ...VAZIO(), ...(await r.json()) };
  } catch {
    modoLocal = true;
    try { cache[casa] = { ...VAZIO(), ...JSON.parse(localStorage.getItem('radar-pos-' + casa) || '{}') }; } catch { cache[casa] = VAZIO(); }
  }
  return cache[casa];
}

export async function entrar(login, senha) {
  login = String(login || '').trim().toLowerCase();
  if (modoLocal) { localStorage.setItem('radar-login', login); localStorage.setItem('radar-nome', login === 'admin' ? 'Administrador' : login); localStorage.setItem('radar-papel', login === 'admin' ? 'admin' : 'editor'); sessionStorage.setItem('radar-senha', 'local'); return { ok: true }; }
  const r = await fetch('/api/posicoes?verificar=1', { headers: { 'x-usuario': login, 'x-senha': senha } });
  const j = await r.json().catch(() => ({}));
  if (!j.configurada) return { ok: false, erro: 'A edição ainda não foi liberada: falta a variável ADMIN_SENHA no Netlify.' };
  if (!j.ok) return { ok: false, erro: 'Usuário ou senha incorretos.' };
  localStorage.setItem('radar-login', j.usuario.login); localStorage.setItem('radar-nome', j.usuario.nome); localStorage.setItem('radar-papel', j.usuario.papel);
  sessionStorage.setItem('radar-senha', senha);
  return { ok: true };
}
export function sair() { sessionStorage.removeItem('radar-senha'); }
export const nomeUsuario = () => sess.nome;
export const loginUsuario = () => sess.login;
export const ehAdmin = () => logado() && sess.papel === 'admin';

// equipe (somente administradores)
export async function listarUsuarios() {
  if (modoLocal) { try { return JSON.parse(localStorage.getItem('radar-usuarios') || '[]'); } catch { return []; } }
  const r = await fetch('/api/posicoes?usuarios=1', { headers: cab() }); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`); return j;
}
export async function salvarUsuario(u) {
  if (modoLocal) { const l = await listarUsuarios(); const i = l.findIndex(x => x.login === u.login); if (u.remover) l.splice(i, 1); else if (i >= 0) l[i] = { ...l[i], ...u, senha: undefined }; else l.push({ ...u, senha: undefined, ativo: true, criadoEm: new Date().toISOString(), criadoPor: sess.nome }); localStorage.setItem('radar-usuarios', JSON.stringify(l)); return; }
  const r = await fetch('/api/posicoes', { method: 'POST', headers: { 'content-type': 'application/json', ...cab() }, body: JSON.stringify({ acao: 'usuario', ...u }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
}
export async function trocarSenha(nova) {
  if (modoLocal) return;
  const r = await fetch('/api/posicoes', { method: 'POST', headers: { 'content-type': 'application/json', ...cab() }, body: JSON.stringify({ acao: 'trocarSenha', nova }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`); sessionStorage.setItem('radar-senha', nova);
}

// grava uma alteração; aplica localmente na hora (otimista) e devolve os dados atualizados
export async function salvar(casa, corpo) {
  const payload = { ...corpo, casa, autor: sess.nome || 'equipe' };
  if (modoLocal) {
    const d = cache[casa] || VAZIO(); aplicar(d, payload);
    localStorage.setItem('radar-pos-' + casa, JSON.stringify(d)); return d;
  }
  const r = await fetch('/api/posicoes', { method: 'POST', headers: { 'content-type': 'application/json', ...cab() }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401) sair(); throw new Error(j.erro || `Erro ${r.status}`); }
  if (j.dados) cache[casa] = { ...VAZIO(), ...j.dados };
  return cache[casa];
}

function aplicar(d, b) {
  const em = new Date().toISOString(), autor = b.autor;
  if (b.tipo === 'prop') { if (b.pos === null) delete d.props[b.chave]; else d.props[b.chave] = { pos: b.pos, nota: b.nota || null, autor, em, rotulo: b.rotulo, ementa: b.ementa }; }
  if (b.tipo === 'votacao') { if (b.pos === null) delete d.votacoes[b.chave]; else d.votacoes[b.chave] = { pos: b.pos, nota: b.nota || null, autor, em }; }
  if (b.tipo === 'destaque') {
    const l = d.destaques[b.chave] ||= [];
    if (b.remover != null) d.destaques[b.chave] = l.filter(x => x.id !== b.remover);
    else { const id = b.id || Math.random().toString(36).slice(2, 10); const it = { id, texto: b.texto, bancada: b.bancada, pos: b.pos, nota: b.nota || null, autor, em }; const i = l.findIndex(x => x.id === id); if (i >= 0) l[i] = it; else l.push(it); }
  }
  if (b.tipo === 'sessao') { if (b.remover) delete d.sessoes[b.chave]; else d.sessoes[b.chave] = { data: b.data, titulo: b.titulo, itens: b.itens || [], autor, em }; }
  if (b.tipo === 'acompanhar') { if (b.remover) delete d.acompanhadas[b.chave]; else { const a = d.acompanhadas[b.chave] || {}; d.acompanhadas[b.chave] = { rotulo: b.rotulo || a.rotulo || b.chave, ementa: b.ementa || a.ementa || '', interesse: b.interesse ?? a.interesse ?? '', prioridade: b.prioridade ?? a.prioridade ?? '', nota: b.nota ?? a.nota ?? '', autor, em }; } }
  if (b.tipo === 'post') { d.posts ||= {}; const l = d.posts[b.chave] ||= []; if (b.remover != null) d.posts[b.chave] = l.filter(x => x.id !== b.remover); else for (const x of b.itens || []) l.unshift({ id: Math.random().toString(36).slice(2, 10), ...x, rede: x.rede || 'instagram', autor, em }); }
  if (b.tipo === 'metrica') { d.metricas ||= {}; const o = { ...(d.metricas[b.chave] || {}) }; if (b.seguidores) o.seguidores = Object.fromEntries(Object.entries(b.seguidores).map(([k, v]) => [k, Math.round(Number(v) || 0)]).filter(([, v]) => v > 0)); if (b.votos !== undefined) { const v = Math.round(Number(b.votos) || 0); if (v > 0) o.votos = v; else delete o.votos; } if (Array.isArray(b.cargos)) o.cargos = b.cargos.filter(c => c.tipo); o.autor = autor; o.em = em; d.metricas[b.chave] = o; }
  if (b.tipo === 'rede') { d.redes ||= {}; d.redes[b.chave] = { ...(d.redes[b.chave] || {}), [b.rede]: b.url }; }
  d.historico = [{ tipo: b.tipo, chave: b.chave, pos: b.pos ?? null, autor, em }, ...(d.historico || [])].slice(0, 300);
}

export const POS_TXT = { favoravel: 'Favorável', contraria: 'Contrária', indiferente: 'Indiferente', S: 'Sim', N: 'Não' };
export const POS_CLS = { favoravel: 'fav', contraria: 'con', indiferente: 'ind', S: 'fav', N: 'con' };

// leitura de projeto por IA (função /api/ia no Netlify)
export async function lerComIA(corpo) {
  if (modoLocal) throw new Error('A leitura por IA só funciona no site publicado no Netlify.');
  if (!sess.senha) throw new Error('Entre com seu usuário para usar a leitura por IA.');
  const r = await fetch('/api/ia', { method: 'POST', headers: { 'content-type': 'application/json', ...cab() }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
  return j;
}
