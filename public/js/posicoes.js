// Posições da FPA gravadas pela equipe (API /api/posicoes no Netlify).
// Fora do Netlify (teste local), grava no próprio navegador para demonstração.
const VAZIO = () => ({ props: {}, votacoes: {}, destaques: {}, sessoes: {}, acompanhadas: {}, posts: {}, redes: {}, historico: [] });
const cache = {};
let modoLocal = false;
const sess = { get nome() { return sessionStorage.getItem('radar-nome') || ''; }, get senha() { return sessionStorage.getItem('radar-senha') || ''; } };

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

export async function entrar(nome, senha) {
  if (modoLocal) { sessionStorage.setItem('radar-nome', nome); sessionStorage.setItem('radar-senha', 'local'); return { ok: true }; }
  const r = await fetch('/api/posicoes?verificar=1', { headers: { 'x-senha': senha } });
  const j = await r.json().catch(() => ({}));
  if (!j.configurada) return { ok: false, erro: 'A senha de edição ainda não foi configurada no Netlify (variável ADMIN_SENHA).' };
  if (!j.ok) return { ok: false, erro: 'Senha incorreta.' };
  sessionStorage.setItem('radar-nome', nome); sessionStorage.setItem('radar-senha', senha);
  return { ok: true };
}
export function sair() { sessionStorage.removeItem('radar-senha'); }
export const nomeUsuario = () => sess.nome;

// grava uma alteração; aplica localmente na hora (otimista) e devolve os dados atualizados
export async function salvar(casa, corpo) {
  const payload = { ...corpo, casa, autor: sess.nome || 'equipe' };
  if (modoLocal) {
    const d = cache[casa] || VAZIO(); aplicar(d, payload);
    localStorage.setItem('radar-pos-' + casa, JSON.stringify(d)); return d;
  }
  const r = await fetch('/api/posicoes', { method: 'POST', headers: { 'content-type': 'application/json', 'x-senha': sess.senha }, body: JSON.stringify(payload) });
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
  if (b.tipo === 'acompanhar') { if (b.remover) delete d.acompanhadas[b.chave]; else d.acompanhadas[b.chave] = { rotulo: b.rotulo, ementa: b.ementa, autor, em }; }
  if (b.tipo === 'post') { d.posts ||= {}; const l = d.posts[b.chave] ||= []; if (b.remover != null) d.posts[b.chave] = l.filter(x => x.id !== b.remover); else for (const x of b.itens || []) l.unshift({ id: Math.random().toString(36).slice(2, 10), ...x, rede: x.rede || 'instagram', autor, em }); }
  if (b.tipo === 'rede') { d.redes ||= {}; d.redes[b.chave] = { ...(d.redes[b.chave] || {}), [b.rede]: b.url }; }
  d.historico = [{ tipo: b.tipo, chave: b.chave, pos: b.pos ?? null, autor, em }, ...(d.historico || [])].slice(0, 300);
}

export const POS_TXT = { favoravel: 'Favorável', contraria: 'Contrária', indiferente: 'Indiferente', S: 'Sim', N: 'Não' };
export const POS_CLS = { favoravel: 'fav', contraria: 'con', indiferente: 'ind', S: 'fav', N: 'con' };
