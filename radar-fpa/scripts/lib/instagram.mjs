// Seguidores no Instagram pela API oficial da Meta (Business Discovery).
// Precisa de duas variáveis de ambiente no Netlify: IG_USER_ID (ID da conta profissional do Instagram da FPA)
// e IG_TOKEN (token de acesso de usuário do sistema). Sem elas, a etapa é pulada.
// Guarda um cache em public/data/<prefixo>instagram.json e reaproveita o do site publicado,
// para não consultar de novo perfis lidos há menos de N dias.
import fs from 'node:fs/promises';
import path from 'node:path';

export function usuarioInstagram(url) {
  if (!url) return null;
  const s = String(url).trim();
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i) || s.match(/^@?([A-Za-z0-9._]{2,30})$/);
  const u = m?.[1]?.toLowerCase();
  return u && !['p', 'reel', 'reels', 'stories', 'explore', 'accounts'].includes(u) ? u : null;
}

export async function seguidoresInstagram({ prefixo = '', perfis, OUT, cfg = {}, log: logBase = () => {} }) {
  const avisos = []; const log = (...a) => { avisos.push(a.join(' ')); logBase(...a); };
  const arq = path.join(OUT, `${prefixo}instagram.json`);
  let cache = {};
  try { cache = JSON.parse(await fs.readFile(arq, 'utf8')); } catch {}
  if (!Object.keys(cache).length && process.env.URL) {
    try { const r = await fetch(`${process.env.URL}/data/${prefixo}instagram.json`); if (r.ok) cache = await r.json(); } catch {}
  }
  const id = process.env.IG_USER_ID, token = process.env.IG_TOKEN;
  const versao = cfg.versaoApi || 'v27.0', validade = (cfg.diasValidade ?? 3) * 864e5;
  let lidos = 0, falhas = 0, ultimoErro = '';
  if (id && token) {
    for (const [pid, u] of perfis) {
      const c = cache[pid];
      if (c && c.u === u && Date.now() - Date.parse(c.em) < validade) continue;
      if (lidos + falhas >= 900) break; // limite da Meta: 1.000 consultas por hora
      const url = `https://graph.facebook.com/${versao}/${id}?fields=business_discovery.username(${encodeURIComponent(u)}){followers_count,media_count}&access_token=${encodeURIComponent(token)}`;
      try {
        const r = await fetch(url); const j = await r.json();
        const n = j?.business_discovery?.followers_count;
        if (typeof n === 'number') { cache[pid] = { u, n, posts: j.business_discovery.media_count ?? null, em: new Date().toISOString() }; lidos++; }
        else { falhas++; ultimoErro = j?.error?.message || 'perfil não é conta profissional ou não existe'; cache[pid] = { ...(c?.u === u ? c : {}), u, erro: ultimoErro.slice(0, 160), tentativa: new Date().toISOString() }; if (j?.error?.code === 190 || j?.error?.code === 4) break; }
      } catch (e) { falhas++; ultimoErro = e.message; }
    }
    log(`Instagram: ${lidos} perfis atualizados, ${falhas} sem dado${ultimoErro ? ` (último aviso: ${ultimoErro})` : ''}`);
  } else if (!process.env.APIFY_TOKEN) log('Instagram: nem IG_TOKEN nem APIFY_TOKEN definidos; seguidores só pelo cadastro da equipe');
  if (process.env.APIFY_TOKEN) await viaApify({ cache, perfis, cfg: cfg.apify || {}, log });
  for (const k of Object.keys(cache)) if (k !== '_apify' && !perfis.has(Number(k)) && !perfis.has(k)) delete cache[k];
  await fs.mkdir(OUT, { recursive: true }); await fs.writeFile(arq, JSON.stringify(cache));
  const mapa = new Map(Object.entries(cache).filter(([k, v]) => k !== '_apify' && typeof v.n === 'number').map(([k, v]) => [Number(k), v]));
  // situação da integração, mostrada na aba Equipe
  mapa.status = { em: new Date().toISOString(), apify: !!process.env.APIFY_TOKEN, meta: !!(process.env.IG_USER_ID && process.env.IG_TOKEN), perfis: perfis.size, comDado: mapa.size, pendente: !!cache._apify, avisos: avisos.slice(-6) };
  return mapa;
}

// Apify: robô de perfis do Instagram, pago por perfil lido. Para não estourar o tempo do build,
// a rodada é iniciada e acompanhada por alguns minutos; se não terminar, o resultado entra no build seguinte.
const APIFY = 'https://api.apify.com/v2';
// últimas publicações que o robô de perfis já devolve junto (sem custo extra): legenda, data, curtidas, comentários
function publicacoes(lista) {
  return (lista || []).slice(0, 12).map(p => ({ t: String(p.caption || '').slice(0, 700), d: String(p.timestamp || '').slice(0, 10) || null, l: p.likesCount ?? null, c: p.commentsCount ?? null, v: p.videoViewCount ?? p.videoPlayCount ?? null, u: p.url || (p.shortCode ? `https://www.instagram.com/p/${p.shortCode}/` : null), tipo: p.type || null })).filter(p => p.t || p.u);
}
async function apify(caminho, token, opcoes = {}) {
  const r = await fetch(`${APIFY}${caminho}${caminho.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`, { ...opcoes, headers: { 'content-type': 'application/json', ...(opcoes.headers || {}) } });
  if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r.json();
}
async function viaApify({ cache, perfis, cfg, log }) {
  const token = process.env.APIFY_TOKEN, ator = (cfg.ator || 'apify/instagram-profile-scraper').replace('/', '~');
  const validade = (cfg.diasValidade ?? 7) * 864e5, espera = (cfg.esperaSegundos ?? 240) * 1000, max = cfg.maxPorRodada ?? 700;
  const porUsuario = new Map([...perfis].map(([id, u]) => [u, id]));
  const absorver = itens => { let n = 0; for (const x of itens || []) { const u = String(x.username || x.userName || '').toLowerCase(), id = porUsuario.get(u), seg = x.followersCount ?? x.followers_count;
    if (id != null && typeof seg === 'number') { cache[id] = { u, n: seg, posts: x.postsCount ?? null, recentes: publicacoes(x.latestPosts), em: new Date().toISOString(), fonte: 'apify' }; n++; } } return n; };
  // perfis pedidos que não voltaram (privados, inexistentes): só tenta de novo depois do prazo de validade
  const marcarFaltantes = pedidos => { for (const u of pedidos || []) { const id = porUsuario.get(u); if (id == null) continue; const c = cache[id]; if (c?.u === u && c.fonte === 'apify' && Date.now() - Date.parse(c.em) < 60e3) continue; cache[id] = { ...(c?.u === u ? c : { u }), tentativa: new Date().toISOString() }; } };
  try {
    // 1. resultado de uma rodada iniciada no build anterior
    const pend = cache._apify;
    if (pend?.run) {
      const st = (await apify(`/actor-runs/${pend.run}`, token)).data;
      if (st.status === 'SUCCEEDED') { const n = absorver(await apify(`/datasets/${st.defaultDatasetId}/items?clean=true`, token)); marcarFaltantes(pend.pedidos); log(`Instagram (Apify): ${n} perfis da rodada anterior`); delete cache._apify; }
      else if (['RUNNING', 'READY'].includes(st.status) && Date.now() - Date.parse(pend.em) < 6 * 3600e3) { log('Instagram (Apify): rodada anterior ainda em andamento'); return; }
      else delete cache._apify;
    }
    // 2. perfis sem dado ou desatualizados
    const recente = d => d && Date.now() - Date.parse(d) < validade;
    const faltam = [...perfis].filter(([id, u]) => { const c = cache[id]; if (c?.u === u && (recente(c.tentativa) || (typeof c.n === 'number' && recente(c.em)))) return false; return true; }).map(([, u]) => u).slice(0, max);
    if (!faltam.length) { log('Instagram (Apify): todos os perfis estão em dia'); return; }
    const run = (await apify(`/acts/${ator}/runs`, token, { method: 'POST', body: JSON.stringify({ usernames: faltam, includeAboutSection: false }) })).data;
    log(`Instagram (Apify): rodada iniciada para ${faltam.length} perfis`);
    const fim = Date.now() + espera;
    while (Date.now() < fim) {
      await new Promise(r => setTimeout(r, 15000));
      const st = (await apify(`/actor-runs/${run.id}`, token)).data;
      if (st.status === 'SUCCEEDED') { const n = absorver(await apify(`/datasets/${st.defaultDatasetId}/items?clean=true`, token)); marcarFaltantes(faltam); log(`Instagram (Apify): ${n} de ${faltam.length} perfis lidos`); return; }
      if (!['RUNNING', 'READY'].includes(st.status)) { log('Instagram (Apify): rodada terminou com', st.status); return; }
    }
    cache._apify = { run: run.id, em: new Date().toISOString(), pedidos: faltam };
    log('Instagram (Apify): a rodada continua; os números entram na próxima atualização');
  } catch (e) { log('Instagram (Apify): aviso:', e.message); }
}
