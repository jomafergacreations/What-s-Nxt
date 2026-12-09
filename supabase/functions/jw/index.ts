// Función «jw» de Supabase: pide a JustWatch los enlaces exactos de un título en cada plataforma
// (la app no puede pedírselos directamente si JustWatch bloquea las llamadas desde el navegador).
// Solo responde a usuarios con sesión iniciada (Supabase comprueba el token antes de ejecutar esto).
// La consulta está fijada aquí: la app solo manda el texto a buscar, el país y el idioma.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const QUERY = 'query T($f:TitleFilter!,$c:Country!,$l:Language!,$n:Int!,$p:Platform!){popularTitles(country:$c,filter:$f,first:$n){edges{node{id objectType content(country:$c,language:$l){title originalReleaseYear externalIds{imdbId tmdbId}} offers(country:$c,platform:$p){monetizationType standardWebURL package{clearName technicalName}}}}}}';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('Método no permitido', { status: 405, headers: CORS });
  let b: { q?: string; c?: string; l?: string } = {};
  try { b = await req.json(); } catch (_) { /* cuerpo vacío */ }
  const q = String(b.q || '').slice(0, 120), c = /^[A-Z]{2}$/.test(String(b.c)) ? String(b.c) : 'ES', l = /^[a-z]{2}$/.test(String(b.l)) ? String(b.l) : 'es';
  if (!q) return new Response(JSON.stringify({ error: 'Falta el título' }), { status: 400, headers: { ...CORS, 'content-type': 'application/json' } });
  const r = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { f: { searchQuery: q }, c, l, n: 8, p: 'WEB' } }),
  });
  return new Response(await r.text(), {
    status: r.status,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'private, max-age=3600' },
  });
});
