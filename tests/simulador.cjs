// Simulador de TMDB, TVmaze, MDBList, AniList, JustWatch y Wikipedia para probar la app sin red ni claves.
// Las fechas se calculan respecto a hoy, así las pruebas valen cualquier día.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const RAIZ = path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.css': 'text/css' };

const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const dia = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ymd(d); };

function servidor() {
  return new Promise(ok => {
    const s = http.createServer((q, r) => {
      const u = new URL(q.url, 'http://x'), f = path.join(RAIZ, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
      if (!f.startsWith(RAIZ) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' });
      r.end(fs.readFileSync(f));
    }).listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/`, cerrar: () => s.close() }));
  });
}

const NOMBRES = ['La casa del faro', 'Los últimos trenes', 'Marea negra', 'El archivo secreto de los hermanos Valdeolmillos', 'Norte', 'Ciudad de cristal', 'Tres veranos', 'La forense', 'Invierno rojo', 'Órbita', 'El pacto', 'Hijas de la niebla'];
const nombre = id => NOMBRES[id % NOMBRES.length] + (id >= NOMBRES.length ? ' ' + id : '');
const anime = id => id >= 9000;
const cartel = id => `/p${id}.jpg`;
/* serie: T1 de hace un año (10 cap.) y T2 semanal alrededor de hoy (8 cap., 4 ya emitidos) */
const capT = (id, t) => Array.from({ length: t === 1 ? 10 : 8 }, (_, i) => ({ episode_number: i + 1, name: `Capítulo ${i + 1}`, air_date: t === 1 ? dia(-400 + i * 7) : dia(-24 + i * 7 + (id % 3)) }));
const filaTv = id => ({ media_type: 'tv', id, name: nombre(id), original_name: nombre(id), first_air_date: dia(-400), poster_path: cartel(id), backdrop_path: cartel(id), genre_ids: anime(id) ? [16] : [18, 80], original_language: anime(id) ? 'ja' : 'es', origin_country: [anime(id) ? 'JP' : 'ES'], popularity: 100 - (id % 50), vote_average: 7.4, vote_count: 900 });
const filaPeli = id => ({ media_type: 'movie', id, title: nombre(id), original_title: nombre(id), release_date: dia(id % 2 ? -60 : 12), poster_path: cartel(id), backdrop_path: cartel(id), genre_ids: anime(id) ? [16] : [28], original_language: anime(id) ? 'ja' : 'en', origin_country: [anime(id) ? 'JP' : 'US'], popularity: 100 - (id % 50), vote_average: 7.1, vote_count: 4000 });
const PROV = [['Netflix', 8], ['Amazon Prime Video', 119], ['Disney Plus', 337], ['HBO Max', 1899], ['Filmin', 63], ['Crunchyroll', 283]];
const provs = id => ({ results: { ES: { flatrate: [{ provider_name: PROV[id % 4][0], provider_id: PROV[id % 4][1], logo_path: '/l.png' }] }, MX: { flatrate: [{ provider_name: 'Vix', provider_id: 457 }] } } });

function tmdb(p, q) {
  let m;
  if (p === '/configuration') return {};
  if (p.startsWith('/watch/providers')) return { results: PROV.map(([provider_name, provider_id], i) => ({ provider_name, provider_id, logo_path: '/l.png', display_priorities: { ES: i, MX: i } })) };
  if (p.startsWith('/genre/')) return { genres: [{ id: 18, name: 'Drama' }, { id: 80, name: 'Crimen' }, { id: 35, name: 'Comedia' }, { id: 28, name: 'Acción' }] };
  if ((m = p.match(/^\/discover\/(tv|movie)$/))) {
    const pg = +(q.get('page') || 1), base = (q.get('with_origin_country') === 'JP' || q.get('with_original_language') === 'ja' ? 9000 : 100) + (pg - 1) * 20;
    return { page: pg, total_pages: 5, total_results: 100, results: Array.from({ length: 20 }, (_, i) => (m[1] === 'tv' ? filaTv : filaPeli)(base + i)) };
  }
  if (p === '/search/multi') return { results: [filaTv(1), filaPeli(3), filaTv(5), { media_type: 'person', id: 70, name: 'Elena Marín', gender: 1, known_for_department: 'Acting', popularity: 20, known_for: [filaTv(1)] }] };
  if (p.startsWith('/search/keyword')) return { results: [{ id: 5, name: q.get('query') }] };
  if (p.startsWith('/search/')) return { results: [p.endsWith('movie') ? filaPeli(9001) : filaTv(9002)] };
  if ((m = p.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) return { episodes: capT(+m[1], +m[2]) };
  if ((m = p.match(/^\/tv\/(\d+)$/))) {
    const id = +m[1], t2 = capT(id, 2), hoy = dia(0), ult = [...t2].reverse().find(e => e.air_date <= hoy), sig = t2.find(e => e.air_date > hoy);
    return { ...filaTv(id), status: 'Returning Series', overview: 'Una investigadora vuelve a su pueblo para cerrar un caso que nadie quiere recordar. '.repeat(4), networks: [{ name: 'La 1' }], genres: (anime(id) ? [16] : [18, 80]).map(i => ({ id: i })), number_of_seasons: 2, number_of_episodes: 18, episode_run_time: [50],
      seasons: [{ season_number: 1, episode_count: 10, air_date: dia(-400), poster_path: cartel(id) }, { season_number: 2, episode_count: 8, air_date: t2[0].air_date, poster_path: cartel(id) }],
      last_episode_to_air: { season_number: 2, episode_number: ult.episode_number }, next_episode_to_air: sig && { season_number: 2, episode_number: sig.episode_number },
      external_ids: { imdb_id: 'tt' + id, tvdb_id: id }, keywords: { results: [] }, 'watch/providers': provs(id), videos: { results: [{ site: 'YouTube', key: 'abc', type: 'Trailer', name: 'Tráiler oficial', iso_639_1: 'es', official: true }] },
      aggregate_credits: { cast: Array.from({ length: 6 }, (_, i) => ({ id: 70 + i, name: 'Actor ' + i, roles: [{ character: 'Personaje ' + i }], total_episode_count: 18 })) }, recommendations: { results: [filaTv(id + 1), filaTv(id + 2)] }, similar: { results: [] } };
  }
  if (/^\/movie\/\d+\/release_dates$/.test(p)) return { results: Array.from({ length: 9 }, () => ({})) };
  if (/watch\/providers$/.test(p)) return provs(+p.split('/')[2]);
  if ((m = p.match(/^\/movie\/(\d+)$/))) {
    const id = +m[1], f = filaPeli(id), z = f.release_date + 'T00:00:00.000Z';
    return { ...f, status: 'Released', overview: 'Dos hermanos cruzan el país en el último tren de la noche.', runtime: 118, genres: [{ id: anime(id) ? 16 : 28 }], production_countries: [{ iso_3166_1: f.origin_country[0] }], keywords: { keywords: [] }, 'watch/providers': id % 2 ? provs(id) : { results: {} },
      release_dates: { results: [{ iso_3166_1: f.origin_country[0], release_dates: [{ type: 3, release_date: z }] }, { iso_3166_1: 'ES', release_dates: [{ type: 3, release_date: z }] }, { iso_3166_1: 'MX', release_dates: [{ type: 3, release_date: dia(id % 2 ? -50 : 30) + 'T00:00:00.000Z' }] }] }, videos: { results: [] }, credits: { cast: [{ id: 70, name: 'Elena Marín', character: 'Ana' }] }, recommendations: { results: [filaPeli(id + 2)] }, similar: { results: [] } };
  }
  if (p.startsWith('/person/')) return { id: 70, name: 'Elena Marín', gender: 1, known_for_department: 'Acting', birthday: '1980-04-02', place_of_birth: 'Madrid, España', biography: 'Actriz.', combined_credits: { cast: [filaTv(1), filaPeli(3)], crew: [] } };
  return { results: [] };
}
function maze(p) {
  let m;
  if (p.startsWith('/lookup')) return { id: 5000 + +(new URL('http://x' + p).searchParams.get('thetvdb') || 1) };
  if ((m = p.match(/^\/shows\/(\d+)\/episodes/))) return capT(+m[1] - 5000, 2).map(e => ({ season: 2, number: e.episode_number, airdate: e.air_date, airtime: '22:30', airstamp: new Date(e.air_date + 'T22:30:00').toISOString() }));
  if (p.startsWith('/search/shows')) return [{ show: { id: 1, name: 'Norte', premiered: '2020-01-01', genres: ['Drama'], image: null } }];
  return {};
}
const svg = t => `<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="342" height="513" fill="hsl(${[...t].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360} 45% 38%)"/></svg>`;

/* red: {caida:true} = sin conexión; {mazeKo:true} = TVmaze falla; {tmdbKo:n} = las n siguientes de TMDB dan 429; tmdb/maze(ruta) = respuesta a medida; maze404(ruta) = no está; red.n cuenta peticiones; reloj = fecha y hora fijas */
async function abrir(nav, base, { estado, hash = '', red = {}, reloj, ...ctx } = {}) {
  const c = await nav.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, locale: 'es-ES', timezoneId: 'Europe/Madrid', colorScheme: 'dark', serviceWorkers: 'block', ...ctx });
  if (reloj) await c.clock.setFixedTime(new Date(reloj));
  red.n = red.n || {};
  await c.route(u => !u.href.startsWith(base), async r => {
    const u = new URL(r.request().url()), h = u.hostname; red.n[h] = (red.n[h] || 0) + 1;
    if (red.caida) return r.abort('internetdisconnected');
    const j = (v, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(v) });
    if (h === 'api.themoviedb.org') {
      if (red.tmdbKo > 0) { red.tmdbKo--; return j({}, 429); }
      const z = red.tmdb && red.tmdb(u.pathname.slice(2)); if (z) return j(z);
      if (red.lento) await new Promise(ok => setTimeout(ok, red.lento(u) || 0));
      return j(tmdb(u.pathname.slice(2), u.searchParams)).catch(() => {});
    }
    if (h === 'api.tvmaze.com' && red.maze404 && !/episodes/.test(u.pathname) && red.maze404(u.pathname + u.search)) return j({}, 404);
    if (h === 'api.tvmaze.com') return red.mazeKo ? j({}, 429) : j((red.maze && red.maze(u.pathname)) || maze(u.pathname + u.search));
    if (h === 'image.tmdb.org') return r.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: svg(u.pathname) });
    return j({}, 404);
  });
  const errores = [], p = await c.newPage();
  p.on('pageerror', e => errores.push(e.message));
  if (estado) await c.addInitScript(s => { if (!localStorage.getItem('whatsnxt.v1')) localStorage.setItem('whatsnxt.v1', s); sessionStorage.setItem('wn-splash', '1'); }, typeof estado === 'string' ? estado : JSON.stringify(estado));
  await p.goto(base + hash);
  return { p, c, errores, red };
}
const seguir = (type, id) => ({ src: 'tmdb', type, id, name: nombre(id), year: '2025', poster: 'https://image.tmdb.org/t/p/w342' + cartel(id), ani: anime(id), at: 1 });
const version = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8').match(/const VERSION='([^']+)'/)[1];
const estadoBase = (mas = {}) => ({ key: 'clave-de-prueba', region: 'ES', lastVer: version, cache: {}, follows: [seguir('tv', 1), seguir('tv', 2), seguir('tv', 3), seguir('movie', 4), seguir('movie', 7), seguir('tv', 9001)], seen: { 'tmdb:tv:1': { '1-1': 1, '1-2': 1 } }, myprovs: ['8', '119'], shownprovs: ['8', '119', '337'], ...mas });
module.exports = { chromium, servidor, abrir, estadoBase, seguir, dia, version };
