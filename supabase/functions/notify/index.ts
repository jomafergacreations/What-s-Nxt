// Función «notify» de Supabase: cada hora mira lo que sigue cada usuario con avisos activados y manda Web Push
// cuando sale un capítulo nuevo, se estrena una película, se renueva una serie o algo cambia de plataforma en España.
// Secretos del proyecto (nunca en el código): TMDB_KEY, VAPID_PRIVATE, CRON_SECRET. Supabase añade SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.
// Se despliega con verificación JWT desactivada (la llama el cron con la cabecera x-cron-secret).
import webpush from 'npm:web-push@3.6.7';

const VAPID_PUBLIC = 'BB9PWWhm4mqbaekJ-p1oXuGZdU6r6tRnFLbmVzGZjqEur6MatqUdwka6J1V400A7uHmTab6yAdeU4MtnJpwSnYc';
const SB = Deno.env.get('SUPABASE_URL')!, SR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const TZ = 'Europe/Madrid';

const db = (path: string, init: RequestInit = {}) => fetch(SB + '/rest/v1/' + path, {
  ...init, headers: { apikey: SR, Authorization: 'Bearer ' + SR, 'content-type': 'application/json', ...(init.headers || {}) },
});
const madridDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const madridHour = (d = new Date()) => +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(d);
const addDays = (s: string, n: number) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function tmdb(path: string, extra: Record<string, string> = {}) {
  const key = Deno.env.get('TMDB_KEY') || '';
  const u = new URL('https://api.themoviedb.org/3' + path);
  u.searchParams.set('language', 'es-ES');
  for (const [a, b] of Object.entries(extra)) u.searchParams.set(a, b);
  const h: Record<string, string> = { accept: 'application/json' };
  if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key; else u.searchParams.set('api_key', key);
  const r = await fetch(u, { headers: h });
  if (!r.ok) throw new Error('TMDB ' + r.status);
  return r.json();
}
async function tvmaze(path: string) {
  const r = await fetch('https://api.tvmaze.com' + path);
  if (!r.ok) throw new Error('TVmaze ' + r.status);
  return r.json();
}

// Plataformas de suscripción en España (TMDB/JustWatch), con nombres unificados como en la app
const PN: Record<string, string> = { 'Disney Plus': 'Disney+', 'Amazon Prime Video': 'Prime Video', 'Apple TV Plus': 'Apple TV+', 'Paramount Plus': 'Paramount+' };
function provBase(n: string) {
  n = n.trim().replace(/\s+(standard|basic|básico|premium)?\s*with ads$/i, '').replace(/\s+(amazon|apple tv|roku premium|prime video)\s+channels?$/i, '').replace(/\s+(standard|basic|premium)$/i, '').trim();
  if (/^movistar\s*(plus|\+)/i.test(n)) n = 'Movistar Plus+'; if (/^(hbo\s*)?max$/i.test(n)) n = 'HBO Max'; if (/^skyshowtime/i.test(n)) n = 'SkyShowtime';
  return PN[n] || n;
}
async function provs(type: string, id: number | string) {
  const d = await tmdb(`/${type}/${id}/watch/providers`), r = d.results?.ES;
  if (!r) return [] as string[];
  return [...new Set([...(r.flatrate || []), ...(r.free || []), ...(r.ads || [])].map((p: { provider_name: string }) => provBase(p.provider_name)))].sort();
}

type F = { src: string; type: string; id: number | string; name: string };
type Note = { k: string; title: string; body: string; key: string };

// Qué hay de nuevo para un título: capítulo emitido hoy/ayer, película estrenada hoy, nueva temporada anunciada.
async function check(f: F, today: string, hour: number): Promise<{ notes: Note[]; ns?: number; pv?: string[]; dg?: string; dgp?: string }> {
  const k = `${f.src}:${f.type}:${f.id}`, notes: Note[] = [];
  const recent = (d?: string) => !!d && (d === today || d === addDays(today, -1));
  if (f.type === 'movie' && f.src === 'tmdb') {
    const d = await tmdb('/movie/' + f.id, { append_to_response: 'release_dates' });
    const rel: string = d.release_date || '';
    // llegada a plataformas en España (tipo 4); la nota a veces dice cuál
    const es = (d.release_dates?.results || []).find((x: { iso_3166_1: string }) => x.iso_3166_1 === 'ES')?.release_dates || [];
    const dg = es.filter((x: { type: number }) => x.type === 4).sort((a: { release_date: string }, b: { release_date: string }) => a.release_date.localeCompare(b.release_date))[0];
    const note = (dg?.note || '').trim(), dgp = /netflix|prime|amazon|disney|max|hbo|movistar|apple|filmin|skyshowtime|atres|rakuten|paramount|mubi|flixol|crunchyroll|rtve|3cat|pluto/i.test(note) ? provBase(note) : '';
    if (rel === today && hour >= 9) notes.push({ k, key: 'mv:' + k, title: `Ya se ha estrenado «${f.name}»`, body: 'Hoy es su estreno.' });
    return { notes, pv: await provs('movie', f.id).catch(() => undefined), dg: dg ? dg.release_date.slice(0, 10) : '', dgp };
  }
  if (f.src === 'tvmaze') {
    const s = await tvmaze(`/shows/${f.id}?embed[]=previousepisode&embed[]=seasons`);
    const ep = s._embedded?.previousepisode;
    if (ep && ep.airstamp && new Date(ep.airstamp) <= new Date() && Date.now() - new Date(ep.airstamp).getTime() < 36 * 3600e3)
      notes.push({ k, key: `ep:${k}:${ep.season}-${ep.number}`, title: `Nuevo capítulo de «${f.name}»`, body: `T${ep.season} · E${ep.number}${ep.name ? ' · ' + ep.name : ''} ya está disponible.` });
    const ns = Math.max(0, ...((s._embedded?.seasons || []) as { number: number }[]).map((x) => x.number));
    return { notes, ns };
  }
  // serie de TMDB (fecha sin hora: se avisa a partir de las 9 de la mañana)
  const d = await tmdb('/tv/' + f.id);
  const ep = d.last_episode_to_air;
  if (ep && recent(ep.air_date) && (ep.air_date !== today || hour >= 9))
    notes.push({ k, key: `ep:${k}:${ep.season_number}-${ep.episode_number}`, title: `Nuevo capítulo de «${f.name}»`, body: `T${ep.season_number} · E${ep.episode_number}${ep.name ? ' · ' + ep.name : ''} ya está disponible.` });
  return { notes, ns: d.number_of_seasons || 0, pv: await provs('tv', f.id).catch(() => undefined) };
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return new Response('No autorizado', { status: 401 });
  webpush.setVapidDetails('mailto:avisos@whatsnxt.invalid', VAPID_PUBLIC, Deno.env.get('VAPID_PRIVATE')!);
  const today = madridDate(), hour = madridHour();

  const subs: { endpoint: string; user_id: string; sub: webpush.PushSubscription; prefs: Record<string, number> }[] = await (await db('push_subs?select=*')).json();
  const users = [...new Set(subs.map((s) => s.user_id))];
  let sent = 0;
  const cache = new Map<string, { notes: Note[]; ns?: number }>(); // un título seguido por varias personas se consulta una vez

  for (const uid of users) {
    const row = (await (await db(`user_data?select=data&user_id=eq.${uid}`)).json())[0];
    const follows: F[] = (row?.data?.follows || []).slice(0, 300);
    const state = new Map<string, string>(((await (await db(`push_state?select=k,v&user_id=eq.${uid}`)).json()) as { k: string; v: string }[]).map((x) => [x.k, x.v]));
    const mine = subs.filter((s) => s.user_id === uid), out: Note[] = [], upd: { user_id: string; k: string; v: string }[] = [];
    for (const f of follows) {
      const k = `${f.src}:${f.type}:${f.id}`;
      let r = cache.get(k);
      if (!r) { try { r = await check(f, today, hour); } catch { continue; } cache.set(k, r); }
      for (const n of r.notes) if (!state.has(n.key)) { out.push(n); upd.push({ user_id: uid, k: n.key, v: '1' }); }
      if (r.ns != null) {
        const was = state.get('ns:' + k);
        if (was != null && r.ns > +was) out.push({ k, key: 'rn:' + k + ':' + r.ns, title: `«${f.name}» renovada`, body: `Habrá temporada ${r.ns}.` });
        if (was == null || r.ns > +was) upd.push({ user_id: uid, k: 'ns:' + k, v: String(r.ns) });
      }
      if (r.dg !== undefined) {
        const was = state.get('dg:' + k);
        if (was != null && r.dg && r.dg !== was && r.dg >= today && !(r.pv || []).length) {
          const fd = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(r.dg + 'T12:00:00Z'));
          out.push({ k, key: 'pv:dg:' + k + ':' + r.dg, title: `«${f.name}» llegará ${r.dgp ? 'a ' + r.dgp : 'a plataformas'} el ${fd}`, body: r.dgp ? `Fecha anunciada para España.` : 'Fecha anunciada para España (plataforma o alquiler).' });
        }
        if (was !== r.dg) upd.push({ user_id: uid, k: 'dg:' + k, v: r.dg });
      }
      if (r.pv) {
        const was = state.get('pv:' + k), now = r.pv.join(', ');
        if (was != null && was !== now) {
          const old = was ? was.split(', ') : [], gone = old.filter((p) => !r!.pv!.includes(p)), added = r.pv.filter((p) => !old.includes(p));
          const cine = f.type === 'movie' && !old.length && added.length > 0; // película de cines que llega a plataforma
          const body = cine ? `Después de los cines, ya se puede ver en ${added.join(', ')}` : gone.length && added.length ? `Cambia de ${gone.join(', ')} a ${added.join(', ')}` : gone.length ? `Sale de ${gone.join(', ')}` + (r.pv.length ? ` (sigue en ${now})` : '') : `Ya está en ${added.join(', ')}`;
          out.push({ k, key: 'pv:' + k + ':' + now, title: `«${f.name}» ${cine ? 'ya se puede ver en ' + added.join(', ') : gone.length && !added.length ? 'sale de ' + gone.join(', ') : added.length && !gone.length ? 'llega a ' + added.join(', ') : 'cambia de plataforma'}`, body });
        }
        if (was !== now) upd.push({ user_id: uid, k: 'pv:' + k, v: now });
      }
    }
    if (upd.length) await db('push_state?on_conflict=user_id,k', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(upd) });
    for (const s of mine) {
      const P = s.prefs || {};
      const list = out.filter((n) => (n.key.startsWith('ep:') ? P.ep : n.key.startsWith('mv:') ? P.mv : n.key.startsWith('pv:') ? P.pv : P.rn) !== 0);
      const msgs = list.length > 4 ? [{ title: `${list.length} novedades de lo que sigues`, body: list.map((n) => n.title.replace(/^.*«(.*)».*$/, '$1')).slice(0, 6).join(', '), k: '' }] : list;
      for (const m of msgs) {
        try { await webpush.sendNotification(s.sub, JSON.stringify({ title: m.title, body: m.body, k: m.k, tag: m.k || m.title })); sent++; }
        catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await db('push_subs?endpoint=eq.' + encodeURIComponent(s.endpoint), { method: 'DELETE' }); }
      }
    }
  }
  return new Response(JSON.stringify({ users: users.length, sent }), { headers: { 'content-type': 'application/json' } });
});
