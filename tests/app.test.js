// Pruebas de la app completa en un navegador real, con los servicios simulados (tests/simulador.cjs).
// npm install && npx playwright install chromium && npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const T = require('./simulador.cjs');
let srv, nav;
before(async () => { srv = await T.servidor(); nav = await T.chromium.launch(); });
after(async () => { await nav.close(); srv.cerrar(); });

const prueba = (nombre, op, fn) => test(nombre, async () => {
  const x = await T.abrir(nav, srv.url, { estado: T.estadoBase(), ...op });
  try { await fn(x); assert.deepEqual(x.errores, [], 'errores de JavaScript'); } finally { await x.c.close(); }
});
const ir = (p, v) => p.evaluate(h => { location.hash = h; }, v);
const listo = p => p.waitForFunction(() => document.querySelectorAll('#h-pending .ev').length > 0);
const datos = p => p.evaluate(() => JSON.parse(localStorage.getItem('whatsnxt.v1')));
const cache = p => p.evaluate(() => { dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem('whatsnxt.cache') || 'null'); });
const texto = (p, s) => p.locator(s).innerText();
const refrescar = async p => { await ir(p, 'ajustes'); await p.click('#refresh'); await p.waitForFunction(() => !document.querySelector('#refresh').disabled); };

test('la versión coincide en index.html, sw.js y las novedades, y existen los archivos que guarda sw.js', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8'), sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  assert.equal(sw.match(/whatsnxt-([\d.]+)/)[1], T.version);
  assert.equal(html.match(/const CHANGES=\[\s*\{v:'([^']+)'/)[1], T.version);
  const shell = new Function(sw.match(/const SHELL = [\s\S]*?\];/)[0] + 'return SHELL')();
  for (const f of shell) assert.ok(fs.existsSync(path.join(__dirname, '..', f.split('?')[0])), f);
});

for (const anime of [false, true]) prueba(`todas las pantallas se abren sin errores ni movimiento lateral (${anime ? 'anime' : 'normal'})`, { estado: T.estadoBase({ anime }) }, async ({ p }) => {
  await listo(p);
  for (const v of ['inicio', 'calendario', 'catalogo', 'top', 'ajustes', 'buscar']) {
    await ir(p, v); await p.waitForTimeout(400);
    assert.ok(await p.locator('#v-' + v).isVisible(), v);
    assert.equal(await p.evaluate(() => { const m = document.querySelector('#main'); m.scrollLeft = 50; return m.scrollLeft; }), 0, v);
  }
});

prueba('actualizar desde la 1.70 conserva todo lo del usuario y saca la caché aparte', { estado: T.estadoBase({ rate: { 'tmdb:tv:1': { all: 5, t: 1 } }, cache: { 'big6:n:2024': { t: 1, v: { m: [], s: [] } } } }) }, async ({ p }) => {
  await listo(p); const d = await datos(p), c = await cache(p);
  assert.equal(d.follows.length, 6); assert.equal(d.seen['tmdb:tv:1']['1-2'], 1); assert.equal(d.rate['tmdb:tv:1'].all, 5); assert.equal(d.key, 'clave-de-prueba');
  assert.equal(d.cache, undefined); assert.ok(c['big6:n:2024']); assert.ok(c['tmdb:tv:1'].v);
});

prueba('si lo guardado está dañado, se aparta una copia y la app arranca', { estado: '{"follows":[{"src":"tm' }, async ({ p }) => {
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => localStorage.getItem('whatsnxt.v1.dañado')), '{"follows":[{"src":"tm');
});

prueba('sin conexión se ve lo último guardado, y actualizar no lo borra', {}, async ({ p, red }) => {
  await listo(p); await cache(p); red.caida = true;
  await refrescar(p); await ir(p, 'inicio');
  assert.ok(await p.locator('#h-pending .ev').count() > 0);
  assert.match(await texto(p, '#stale'), /Sin conexión.*lo último guardado \(hoy/s);
  await p.reload(); await listo(p);
  assert.equal(await p.locator('#v-inicio .err').count(), 0);
  await p.locator('#h-pending [data-open]').first().click(); await p.waitForSelector('#epbox');
  await p.click('[data-season="2"]'); await p.waitForSelector('#panel .ep');
  red.caida = false; await p.keyboard.press('Escape'); await refrescar(p); await ir(p, 'inicio'); await p.waitForTimeout(200);
  assert.ok(await p.locator('#stale').isHidden());
});

prueba('al abrir se ve lo guardado al momento, aunque la red vaya lenta', {}, async ({ p, red }) => {
  await listo(p); await p.evaluate(() => { for (const k of ['whatsnxt.cache']) { dispatchEvent(new Event('pagehide')); const c = JSON.parse(localStorage[k]); for (const x in c) if (c[x].t) c[x].t = 1; window.__c = JSON.stringify(c); } addEventListener('pagehide', () => localStorage.setItem('whatsnxt.cache', window.__c)); });
  red.lento = () => 5000; await p.reload(); await p.waitForSelector('#h-pending .ev', { timeout: 2500 });
});

prueba('las listas de años cerrados no se borran nunca (caché, actualizar, país)', { estado: T.estadoBase({ cache: { 'big6:n:2020': { t: 1, v: { m: [], s: [], sello: 1 } }, 'aw1:oscar:90': { t: 1, closed: 1, v: {} } } }) }, async ({ p }) => {
  await listo(p); await refrescar(p); await p.selectOption('#region', 'MX'); await p.click('#clear');
  const c = await cache(p); assert.equal(c['big6:n:2020'].v.sello, 1); assert.ok(c['aw1:oscar:90']);
});

prueba('si TVmaze falla no se inventa un cambio de fecha y se conserva la hora', {}, async ({ p, red }) => {
  await listo(p); const e0 = (await cache(p))['tmdb:tv:1'].v.events.find(e => e.s === 2 && e.e === 6); assert.ok(e0.time);
  red.mazeKo = true; await p.evaluate(() => { for (const k in localStorage) if (k === 'whatsnxt.cache') { const c = JSON.parse(localStorage[k]); for (const x in c) if (x.startsWith('mt:')) delete c[x]; else if (c[x].t) c[x].t = 1; window.__c = JSON.stringify(c); } });
  await p.evaluate(() => { addEventListener('pagehide', () => localStorage.setItem('whatsnxt.cache', window.__c)); }); await p.reload(); await listo(p); await p.waitForTimeout(9000);
  const e1 = (await cache(p))['tmdb:tv:1'].v.events.find(e => e.s === 2 && e.e === 6);
  assert.equal(e1.date, e0.date); assert.equal(e1.time, e0.time); assert.deepEqual((await datos(p)).dchg || [], []);
});

prueba('cambiar de país recarga el catálogo y no avisa de cambios de plataforma falsos', {}, async ({ p }) => {
  await listo(p); await ir(p, 'catalogo'); await p.waitForSelector('#catalog .card:not(.skc)');
  await ir(p, 'ajustes'); await p.selectOption('#region', 'MX'); await ir(p, 'catalogo');
  await p.waitForSelector('#catalog .card:not(.skc)'); assert.match(await texto(p, '#catinfo'), /México/);
  await ir(p, 'inicio'); await listo(p); assert.deepEqual((await datos(p)).pchg || [], []); assert.deepEqual((await datos(p)).dchg || [], []);
});

prueba('pasar rápido de Series a Películas no mezcla resultados', { red: { lento: u => u.pathname.includes('/discover/tv') ? 700 : 20 } }, async ({ p }) => {
  await ir(p, 'catalogo'); await p.waitForSelector('#t-movie'); await p.waitForTimeout(200); await p.click('#t-movie'); await p.waitForTimeout(1500);
  const k = await p.locator('#catalog .card').evaluateAll(L => L.map(x => x.dataset.open));
  assert.ok(k.length > 0 && k.length <= 20 && k.every(x => x && x.includes(':movie:')), k.length + ': ' + k.join());
});

prueba('la copia de seguridad va completa, sin claves, y se restaura en un móvil nuevo', { estado: T.estadoBase({ mdbkey: 'secreta', rate: { 'tmdb:tv:1': { all: 4, t: 5 } }, top: { t: 5, L: { tv: [T.seguir('tv', 1)] } } }) }, async ({ p }) => {
  await ir(p, 'ajustes'); await p.click('#bcopy'); const t = await p.inputValue('#backup');
  assert.ok(!t.includes('clave-de-prueba') && !t.includes('secreta'));
  const n = await T.abrir(nav, srv.url, { hash: '#ajustes' });
  await n.p.fill('#backup', t); await n.p.click('#bload'); const d = await datos(n.p); await n.c.close();
  assert.equal(d.follows.length, 6); assert.equal(d.follows[5].ani, true); assert.equal(d.rate['tmdb:tv:1'].all, 4); assert.equal(d.top.L.tv.length, 1); assert.deepEqual(d.myprovs, ['8', '119']);
});

prueba('se admiten las copias antiguas y se descarta lo que no es válido', { hash: '#ajustes' }, async ({ p }) => {
  await p.fill('#backup', JSON.stringify({ follows: [{ src: 'tmdb', type: 'tv', id: 55, name: 'X' }, { src: 'mal', type: 'tv', id: 1 }, null], seen: { 'tmdb:tv:55': { '1-1': 1 } } })); await p.click('#bload');
  const d = await datos(p); assert.equal(d.follows.length, 7); assert.equal(d.seen['tmdb:tv:55']['1-1'], 1);
  await p.fill('#backup', 'hola'); await p.click('#bload'); assert.match(await texto(p, '#toast'), /no es una copia válida/);
});

prueba('si TMDB pide calma (429) se reintenta sin mostrar error', { red: { tmdbKo: 3 } }, async ({ p }) => {
  await listo(p); assert.equal(await p.locator('#v-inicio .err').count(), 0);
});

prueba('con teclado: Intro abre la ficha, Escape la cierra y el foco vuelve', {}, async ({ p }) => {
  await listo(p); const f = p.locator('#h-pending [data-open]').first(); await f.focus(); const k = await f.getAttribute('data-open');
  await p.keyboard.press('Enter'); await p.waitForSelector('#epbox'); assert.ok(await p.evaluate(() => document.querySelector('#main').inert));
  assert.ok((await p.getAttribute('#panel', 'aria-label')).length > 0);
  await p.keyboard.press('Escape'); await p.waitForSelector('#sheet', { state: 'hidden' }); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.open), k); assert.ok(!await p.evaluate(() => document.querySelector('#main').inert));
});

prueba('al cerrar una ficha abierta desde un día del calendario se vuelve a ese día', { hash: '#calendario' }, async ({ p }) => {
  await p.waitForSelector('#grid .e'); await p.locator('#grid .e').first().click(); await p.waitForSelector('#panel .dl'); const t = await texto(p, '#panel h2');
  assert.ok(await p.locator('#panel .tm').first().evaluate(e => e.getBoundingClientRect().height < 50), 'la hora cabe en una línea');
  await p.locator('#panel .dl [data-open]').first().click(); await p.waitForSelector('#epbox,#panel .ph-top'); await p.waitForTimeout(700);
  await p.keyboard.press('Escape'); await p.waitForSelector('#panel .dl'); assert.equal(await texto(p, '#panel h2'), t);
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForSelector('#sheet', { state: 'hidden' });
});

prueba('ruleta: al cerrar la ficha se vuelve al resultado', {}, async ({ p }) => {
  await listo(p); await p.click('[data-rnd]'); await p.click('[data-rpick=tv]'); await p.waitForSelector('#ropen:not([disabled])', { timeout: 15000 });
  const t = await texto(p, '#rres h3'); await p.click('#ropen'); await p.waitForSelector('#epbox'); await p.waitForTimeout(700);
  await p.keyboard.press('Escape'); await p.waitForSelector('#rres h3'); assert.equal(await texto(p, '#rres h3'), t); assert.ok(await p.isEnabled('#ragain'));
});

// Lo que se ve en la cuenta atrás: cuántos colores distintos hay pintados y si el lienzo está a la vista y cubre la tarjeta
const cine = p => p.evaluate(() => { const v = document.querySelector('#rcine'), k = document.querySelector('#rcard').getBoundingClientRect(), r = v.getBoundingClientRect(), d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data, s = new Set();
  for (let i = 0; i < d.length; i += 404) s.add(d[i] + ',' + d[i + 1]); return { colores: s.size, visible: getComputedStyle(v).visibility === 'visible' && getComputedStyle(v).opacity === '1', cubre: r.width > 250 && r.width >= k.width - 4 && r.height >= k.height - 4 }; });
const salio = p => p.waitForSelector('#ropen:not([disabled])', { timeout: 15000 });
const ruleta = async p => { await listo(p); await p.click('[data-rnd]'); await p.click('[data-rpick=tv]'); await p.waitForSelector('#rcard.rolling'); };

for (const anime of [false, true]) prueba(`ruleta: la cuenta atrás se ve en todas las tiradas (${anime ? 'anime' : 'normal'})`, { estado: T.estadoBase({ anime }) }, async ({ p }) => {
  await ruleta(p);
  for (let i = 0; i < 3; i++) {
    if (i) await p.click('#ragain');
    for (const ms of [500, 1200, 1100]) { await p.waitForTimeout(ms); const x = await cine(p); assert.ok(x.visible && x.cubre && x.colores > 5, `tirada ${i + 1}: ${JSON.stringify(x)}`); }
    await salio(p); assert.match(await p.locator('#rpost').evaluate(e => e.style.backgroundImage), /url/); await p.waitForTimeout(400);
    assert.equal(await p.locator('#rcine').evaluate(e => getComputedStyle(e).visibility), 'hidden');
  }
});

prueba('ruleta: cerrarla a mitad y abrirla enseguida empieza un sorteo nuevo', {}, async ({ p }) => {
  await ruleta(p); await p.waitForTimeout(800); await p.keyboard.press('Escape'); await p.waitForSelector('#sheet', { state: 'hidden' });
  await p.click('[data-rnd]'); await p.click('[data-rpick=movie]'); await p.waitForTimeout(700); assert.ok((await cine(p)).visible); await salio(p);
});

prueba('ruleta: si el navegador deja de pintar, el resultado sale igual', {}, async ({ p }) => {
  await listo(p); await p.click('[data-rnd]'); await p.waitForTimeout(500); await p.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await p.click('[data-rpick=tv]'); await salio(p); assert.equal(await p.locator('#rcard.rolling').count(), 0);
});

prueba('ruleta: sin conexión lo dice y se puede volver a tirar', {}, async ({ p, red }) => {
  await listo(p); red.caida = true; await p.click('[data-rnd]'); await p.click('[data-rpick=tv]'); await p.waitForSelector('#rres .err', { timeout: 25000 });
  assert.equal(await p.locator('#rcard.rolling').count(), 0); red.caida = false; await p.click('#ragain'); await salio(p);
});

prueba('ruleta: con «reducir movimiento» no hay cuenta atrás', { reducedMotion: 'reduce' }, async ({ p }) => {
  await listo(p); await p.click('[data-rnd]'); await p.click('[data-rpick=tv]'); await p.waitForTimeout(100); assert.equal(await p.locator('#rcard.rolling').count(), 0); await salio(p);
});

prueba('concordancia: el anime «entero», y en emisión si hay próximo capítulo', { estado: T.estadoBase({ anime: true }) }, async ({ p }) => {
  await listo(p); await p.locator('#h-pending [data-open]').first().click(); await p.waitForSelector('[data-wholeseen]');
  assert.match(await texto(p, '[data-wholeseen]'), /el anime entero como visto/); assert.match(await texto(p, '#panel .ph-top'), /En emisión/);
});

prueba('calendario exportado: horas, identificador estable y líneas cortas', { hash: '#calendario' }, async ({ p }) => {
  await p.waitForSelector('#upcoming .grp'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#ics')]);
  const t = fs.readFileSync(await d.path(), 'utf8'); assert.match(t, /DTSTART:\d{8}T\d{6}Z/); assert.match(t, /UID:tmdb-tv-1-2-\d+@whatsnxt/);
  assert.ok(t.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
});

/* dos capítulos el mismo día (caso «Harry Potter»): el 1 no puede faltar ni salir detrás del 2 */
const DOBLE = {
  'TMDB no tiene fecha para el 1': [{ air_date: null }, {}, '', ''],
  'TMDB los da desordenados': [{}, {}, '', '', true],
  'solo se sabe la hora del 2': [{}, {}, '', '21:00'],
};
for (const [caso, [e1, e2, h1, h2, reves]] of Object.entries(DOBLE)) prueba('dos capítulos el mismo día: ' + caso, { hash: '#calendario', estado: T.estadoBase({ follows: [T.seguir('tv', 1)] }), red: {
  tmdb: r => { const eps = [{ episode_number: 1, name: '', air_date: T.dia(2), ...e1 }, { episode_number: 2, name: '', air_date: T.dia(2), ...e2 }, { episode_number: 3, name: '', air_date: T.dia(11) }]; return r === '/tv/1/season/2' && { episodes: reves ? eps.reverse() : eps }; },
  maze: r => /episodes/.test(r) && [[1, h1, 2], [2, h2, 2], [3, '', 11]].map(([number, airtime, d]) => ({ season: 2, number, airdate: T.dia(d), airtime, airstamp: airtime ? new Date(T.dia(d) + 'T' + airtime + ':00').toISOString() : T.dia(d) + 'T12:00:00+00:00' })) } }, async ({ p }) => {
  await p.waitForSelector('#upcoming .grp');
  const filas = await p.locator('#upcoming .er').allTextContents(); assert.equal(filas.length, 3); filas.forEach((x, i) => assert.ok(x.includes('T2 · E' + (i + 1)), x));
  assert.ok(!filas.join().includes('13:00') && !filas.join().includes('14:00'), 'sin horas inventadas');
  await ir(p, 'inicio'); await p.waitForSelector('#h-hero .hero'); assert.match(await texto(p, '#h-hero .hero .sub'), /T2 · E1/);
  await p.locator('#h-hero .hero').first().click(); await p.waitForSelector('#epbox'); assert.match(await texto(p, '#panel'), /T2 · E1 el/);
  await p.click('[data-season="2"]'); await p.waitForSelector('#panel .ep'); const c = await p.locator('#panel .ep').allTextContents(); assert.equal(c.length, 3); assert.ok(!/sin fecha/i.test(c[0]), c[0]);
});

/* el capítulo 1 mal cargado en TMDB (caso «Harry Potter»), con y sin ayuda de TVmaze */
const UNO = { 'sin fecha': { air_date: null }, 'ausente': null, 'con una fecha anterior al estreno': { air_date: T.dia(-20) } };
for (const [caso, e1] of Object.entries(UNO)) for (const hay of [true, false]) prueba(`el capítulo 1 sale aunque en TMDB esté ${caso} (${hay ? 'con' : 'sin'} TVmaze)`, { hash: '#calendario', estado: T.estadoBase({ follows: [T.seguir('tv', 1)] }), red: {
  tmdb: r => r === '/tv/1/season/2' && { air_date: T.dia(2), episodes: [...(e1 ? [{ episode_number: 1, name: '', air_date: T.dia(2), ...e1 }] : []), ...[2, 9].map((d, i) => ({ episode_number: i + 2, name: '', air_date: T.dia(d) }))] },
  /* TheTVDB no coincide: hay que encontrarla por IMDb */
  maze: r => hay && /episodes/.test(r) && [2, 2, 9].map((d, i) => ({ season: 2, number: i + 1, airdate: T.dia(d), airtime: '', airstamp: T.dia(d) + 'T12:00:00+00:00' })),
  maze404: q => !hay || q.includes('thetvdb') } }, async ({ p }) => {
  await p.waitForSelector('#upcoming .grp');
  const filas = await p.locator('#upcoming .er').allTextContents(); assert.equal(filas.length, 3); filas.forEach((x, i) => assert.ok(x.includes('T2 · E' + (i + 1)), x));
  const dia2 = p.locator(`#grid [data-day="${T.dia(2)}"] .e`); if (await dia2.count()) assert.deepEqual((await dia2.allTextContents()).map(x => x.trim().split(' ').pop()), ['2x01', '2x02']);
  await ir(p, 'inicio'); await p.waitForSelector('#h-hero .hero'); assert.match(await texto(p, '#h-hero .hero .sub'), /T2 · E1/);
  await p.locator('#h-hero .hero').first().click(); await p.waitForSelector('#epbox'); await p.click('[data-season="2"]'); await p.waitForSelector('#panel .ep');
  const c = await p.locator('#panel .ep').allTextContents(); assert.equal(c.length, 3); assert.ok(!/sin fecha/i.test(c[0]) && c[0].includes('Se emite'), c[0]);
  assert.deepEqual((await datos(p)).dchg || [], []);
});

/* horas de estreno. Serie de una temporada con las fechas, la cadena y las horas de TVmaze que se pidan */
const serie = (fechas, { cadena = 'HBO', horas, nombre = 'Harry Potter' } = {}) => ({
  tmdb: r => r === '/tv/500' ? { id: 500, name: nombre, original_name: nombre, first_air_date: fechas[0], status: 'Returning Series', poster_path: '/a.jpg', backdrop_path: '/b.jpg', genres: [{ id: 18 }], origin_country: ['US'], networks: [{ name: cadena }], seasons: [{ season_number: 1, episode_count: fechas.length, air_date: fechas[0] }], last_episode_to_air: { season_number: 1, episode_number: 1 }, next_episode_to_air: { season_number: 1, episode_number: 2 }, external_ids: { imdb_id: 'tt5' }, keywords: { results: [] }, 'watch/providers': { results: {} } }
    : r === '/tv/500/season/1' && { air_date: fechas[0], episodes: fechas.map((air_date, i) => ({ episode_number: i + 1, name: '', air_date })) },
  maze: r => /episodes/.test(r) && fechas.map((airdate, i) => ({ season: 1, number: i + 1, airdate, airtime: horas ? '21:00' : '', airstamp: horas ? horas[i] : airdate + 'T12:00:00+00:00' })) });
const unaSerie = (nombre, year) => T.estadoBase({ seen: {}, follows: [{ ...T.seguir('tv', 500), name: nombre, year }] });
const HP = ['2026-12-25', '2026-12-25', '2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31', '2027-02-07'];

prueba('«Harry Potter»: hora confirmada, y no está disponible hasta que llega', { reloj: '2026-12-25T07:30:00Z', estado: unaSerie('Harry Potter', '2026'), red: serie(HP) }, async ({ p, c }) => {
  await p.waitForSelector('#h-hero .hero'); assert.match(await texto(p, '#h-hero .sub'), /T1 · E1 · hoy · 09:00/);
  assert.equal(await p.locator('#h-pending .ev').count(), 0); assert.ok(!/disponible/i.test(await texto(p, '#v-inicio')));
  assert.match(await texto(p, '#h-rest .ev'), /Próximo: hoy, 09:00 \(T1\s·\sE1\)/); assert.equal(await p.locator('.askc').count(), 0);
  const f = await p.locator('#upcoming .er').allTextContents(); assert.equal(f.length, 8); assert.match(f[1], /Hoy.*09:00.*E2/); assert.match(f[2], /4 ene.*02:00.*E3/);
  await p.locator('#h-hero .hero').click(); await p.waitForSelector('#panel .ep'); const e = await p.locator('#panel .ep').allTextContents();
  assert.match(e[0], /Sale hoy a las 09:00/); assert.match(e[2], /lunes, 4.*2027 a las 02:00/); assert.equal(await p.locator('#panel .ep .chk').count(), 0);
  assert.match(await texto(p, '#panel'), /hoy a las 09:00 \(hora de España, confirmada por HBO Max\)/);
  /* llegan las 9:00 con la ficha abierta */
  await c.clock.setFixedTime(new Date('2026-12-25T08:00:30Z')); await p.waitForFunction(() => document.querySelectorAll('#panel .ep .chk').length === 2, null, { timeout: 20000 });
  assert.match(await p.locator('#panel .ep').first().innerText(), /Salió hoy a las 09:00/); await p.keyboard.press('Escape');
  await p.waitForSelector('#h-pending .ev'); assert.match(await texto(p, '#h-pending .ev'), /2 sin ver · Siguiente: T1\s·\sE1/); assert.match(await texto(p, '#h-hero .sub'), /E3 · lun, 4 ene · 02:00/);
  assert.deepEqual((await datos(p)).dchg || [], []);
});

prueba('sin hora conocida no se inventa: ni «disponible» ni cuenta atrás a medianoche', { estado: unaSerie('Otra', '2026'), red: serie([T.dia(0), T.dia(7)], { nombre: 'Otra' }) }, async ({ p }) => {
  await p.waitForSelector('#h-hero .hero'); assert.match(await texto(p, '#h-hero'), /hoy · hora por confirmar/i); assert.ok(!/disponible/i.test(await texto(p, '#v-inicio')));
  assert.equal(await p.locator('#h-pending .ev').count(), 0);
  await p.locator('#h-hero .hero').first().click(); await p.waitForSelector('#panel .ep'); assert.match(await p.locator('#panel .ep').first().innerText(), /Sale hoy, hora por confirmar/);
  /* si ya la ha visto, puede marcarla */
  await p.locator('#panel .ep .chk').click(); await p.waitForSelector('#panel .ep.seen'); assert.match(await texto(p, '#epbox'), /1 de 1 capítulos/);
});

prueba('Netflix: hora habitual marcada con ≈, también con el cambio de hora de EE. UU.', { reloj: '2027-03-10T12:00:00Z', estado: unaSerie('Otra', '2027'), red: serie(['2027-03-12', '2027-03-19'], { cadena: 'Netflix', nombre: 'Otra' }), hash: '#calendario' }, async ({ p }) => {
  await p.waitForSelector('#upcoming .er', { state: 'attached' }); const f = await p.locator('#upcoming .er').allTextContents(); assert.match(f[0], /12 mar.*≈ 09:00/); assert.match(f[1], /19 mar.*≈ 08:00/);
});

prueba('la hora de TVmaze manda sobre la habitual y puede cambiar el día', { reloj: '2027-03-10T12:00:00Z', estado: unaSerie('Otra', '2027'), red: serie(['2027-03-12', '2027-03-19'], { cadena: 'Netflix', nombre: 'Otra', horas: ['2027-03-13T02:00:00Z', '2027-03-20T01:00:00Z'] }), hash: '#calendario' }, async ({ p }) => {
  await p.waitForSelector('#upcoming .er', { state: 'attached' }); const f = await p.locator('#upcoming .er').allTextContents(); assert.match(f[0], /13 mar.*03:00/); assert.ok(!f.join().includes('≈'));
});

prueba('ficha: el capítulo 1 de una temporada sin estrenar se ve entero', { hash: '#calendario', estado: unaSerie('Otra', '2026'), red: serie([T.dia(3), T.dia(3), T.dia(10)], { nombre: 'Otra' }) }, async ({ p }) => {
  await p.locator('#upcoming .grp').first().click(); await p.waitForTimeout(500); await p.locator('#upcoming [data-openf]').first().click(); await p.waitForSelector('#panel .ep'); await p.waitForTimeout(900);
  const h = await p.locator('#panel .ep').evaluateAll(L => L.map(x => x.getBoundingClientRect().height)); assert.equal(h.length, 3); assert.ok(h[0] >= h[1] - 1, h.join());
});

prueba('ficha: el botón «Marcar temporada como vista» no sale cortado', {}, async ({ p }) => {
  await listo(p); await p.locator('#h-pending [data-open*=":tv:"]').first().click(); await p.waitForSelector('[data-sall]'); await p.waitForTimeout(900);
  assert.ok(await p.locator('[data-sall]').evaluate(b => b.closest('.row').getBoundingClientRect().height >= b.getBoundingClientRect().height));
});

prueba('cerrar la ficha, o abrir otra, mientras cargan los capítulos no da error ni los mezcla', { red: { lento: u => /\/season\/1$/.test(u.pathname) ? 900 : 0 } }, async ({ p }) => {
  await listo(p); const F = p.locator('#h-pending [data-open*=":tv:"]');
  await F.first().click(); await p.waitForSelector('[data-season="1"]'); await p.click('[data-season="1"]'); await p.waitForTimeout(100);
  await p.keyboard.press('Escape'); await p.waitForSelector('#sheet', { state: 'hidden' });
  await F.nth(1).click(); await p.waitForSelector('#epbox'); const t = await texto(p, '#panel h2'); await p.waitForTimeout(2500);
  assert.equal(await texto(p, '#panel h2'), t); assert.ok(await p.locator('#panel .ep').count() > 0);
  /* y cerrada del todo, sin abrir otra: el resultado llega con la hoja ya cerrada */
  await p.keyboard.press('Escape'); await p.waitForSelector('#sheet', { state: 'hidden' });
  await F.nth(2).click(); await p.waitForSelector('[data-season="1"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(1800);
});

/* Inicio: solo lo que sigues (pedido del usuario, 2026-12-25) */
prueba('Inicio: cada título que sigues sale una sola vez, y nada más', {}, async ({ p }) => {
  await listo(p); const k = await p.locator('#h-pending .ev, #h-rest .ev').evaluateAll(L => L.map(x => x.dataset.open));
  assert.deepEqual([...k].sort(), ['tmdb:movie:4', 'tmdb:movie:7', 'tmdb:tv:1', 'tmdb:tv:2', 'tmdb:tv:3']);
  assert.equal(await p.locator('#v-inicio [data-wrap], #v-inicio [data-aw], #v-inicio [data-start], #v-inicio #mytop').count(), 0);
  await p.evaluate(() => { location.hash = '#siguiendo'; }); await p.waitForFunction(() => location.hash === '#inicio'); assert.ok(await p.locator('#v-inicio').isVisible());
  await p.click('#tabs a[href="#top"]'); await p.waitForSelector('#mytop [data-tt=tv]', { state: 'visible' });
});

for (const [fecha, visible, cifras] of [['2026-12-25T10:00:00Z', true, '26'], ['2027-01-15T10:00:00Z', true, '26'], ['2027-02-02T10:00:00Z', false]]) for (const anime of [false, true]) for (const width of [320, 360, 393]) prueba(`logotipo del resumen: ${fecha.slice(0, 10)}, ${width} px${anime ? ', anime' : ''}`, { reloj: fecha, viewport: { width, height: 740 }, estado: T.estadoBase({ anime }) }, async ({ p }) => {
  await listo(p); const b = p.locator('#tb-wrap'); assert.equal(await b.isVisible(), visible);
  /* se mide con las letras de la app ya cargadas, no con las de reserva */
  await p.evaluate(async () => { await document.fonts.ready; }); await p.waitForFunction(() => document.fonts.check((document.documentElement.classList.contains('ani') ? '400 20px "Dela Gothic One"' : '900 20px "Big Shoulders Display"')));
  const c = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return { logo: r('header h1 a').right, anime: r('#tb-anime').left, fin: r('header .tools').right, w: innerWidth, lineas: r('header h1 a').height / parseFloat(getComputedStyle(document.querySelector('header h1')).fontSize), dedo: r('#tb-ajustes').width }; });
  assert.ok(c.logo <= c.anime && c.fin <= c.w && c.lineas < 1.6 && c.dedo >= 38, JSON.stringify(c));
  if (visible) { assert.equal((await b.innerText()).trim(), cifras); await b.click(); await p.waitForSelector('#wrap:not([hidden])'); }
});

const conVistos = seen => ({ ...unaSerie('Otra', '2026'), seen: { 'tmdb:tv:500': seen } });
prueba('«¿Has visto…?»: solo cuando llega la hora, uno a uno, y marca el capítulo', { reloj: '2026-12-25T07:30:00Z', estado: unaSerie('Harry Potter', '2026'), red: serie(HP) }, async ({ p, c }) => {
  await p.waitForSelector('#h-rest .ev'); assert.equal(await p.locator('.askc').count(), 0);
  await c.clock.setFixedTime(new Date('2026-12-25T08:00:30Z')); await p.waitForSelector('.askc', { timeout: 20000 });
  assert.match(await texto(p, '.askc'), /¿Has visto el capítulo 1 de «Harry Potter»\?[^]*Temporada 1 · ha salido hoy a las 09:00/);
  await p.click('[data-askyes]'); await p.waitForFunction(() => /capítulo 2/.test(document.querySelector('.askc')?.innerText)); assert.equal((await datos(p)).seen['tmdb:tv:500']['1-1'], 1);
  await p.click('[data-askno]'); assert.equal(await p.locator('.askc').count(), 0); assert.match(await texto(p, '#h-pending .ev'), /1 sin ver · Siguiente: T1\s·\sE2/);
  await p.reload(); await p.waitForSelector('#h-pending .ev'); assert.equal(await p.locator('.askc').count(), 0);
  await c.clock.setFixedTime(new Date('2027-01-04T10:00:00Z')); await p.reload(); await p.waitForSelector('.askc'); assert.match(await texto(p, '.askc'), /capítulo 3/);
});

prueba('«¿Has visto…?»: con capítulos anteriores sin marcar, ofrece marcarlos', { estado: conVistos({ '1-1': 1 }), red: serie([T.dia(-14), T.dia(-7), T.dia(0), T.dia(7)], { nombre: 'Otra' }) }, async ({ p }) => {
  await p.waitForSelector('.askc'); assert.match(await texto(p, '.askc'), /capítulo 3[^]*sale hoy, hora por confirmar/); await p.click('[data-askyes]');
  await p.waitForSelector('#conf:not([hidden])'); await p.locator('#conf button', { hasText: 'Sí, marcar todo' }).click();
  await p.waitForFunction(() => !document.querySelector('#h-pending .ev') && !document.querySelector('.askc')); assert.deepEqual(Object.keys((await datos(p)).seen['tmdb:tv:500']).sort(), ['1-1', '1-2', '1-3']);
  await p.click('#rtno'); await p.click('#tact'); await p.waitForSelector('.askc'); assert.deepEqual(Object.keys((await datos(p)).seen['tmdb:tv:500']), ['1-1']);
});

prueba('«¿Has visto…?»: no pregunta por una serie que aún no has empezado', { estado: conVistos({}), red: serie([T.dia(-7), T.dia(0)], { nombre: 'Otra' }) }, async ({ p }) => {
  await p.waitForSelector('#h-pending .ev'); assert.equal(await p.locator('.askc').count(), 0);
});

test('service worker: la app abre sin conexión, con sus letras', async () => {
  const c = await nav.newContext(), p = await c.newPage(); await p.goto(srv.url);
  await p.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }); await p.reload(); await p.waitForTimeout(300);
  await c.setOffline(true); await p.reload(); await p.evaluate(() => document.fonts.ready);
  assert.equal(await texto(p, '#v-inicio h2').then(t => t.length > 0), true);
  assert.ok(await p.evaluate(() => document.fonts.check('900 20px "Big Shoulders Display"') && [...document.fonts].some(f => f.family.includes('Figtree') && f.status === 'loaded')));
  await c.close();
});
