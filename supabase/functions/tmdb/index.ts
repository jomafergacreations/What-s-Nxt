// Función «tmdb» de Supabase: hace de intermediaria con TMDB para que la app no necesite clave.
// La clave de TMDB se guarda como secreto del proyecto (TMDB_KEY), nunca en el código ni en el repositorio.
// Solo responde a usuarios con sesión iniciada (Supabase comprueba el token antes de ejecutar esto).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET') return new Response('Método no permitido', { status: 405, headers: CORS });

  const url = new URL(req.url);
  const path = url.searchParams.get('path') || '';
  // Solo rutas de lectura de TMDB, sin trucos (letras, números, guiones y barras).
  if (!/^\/[a-z0-9_\-\/]+$/i.test(path) || path.includes('..')) {
    return new Response(JSON.stringify({ error: 'Ruta no válida' }), { status: 400, headers: { ...CORS, 'content-type': 'application/json' } });
  }

  const key = Deno.env.get('TMDB_KEY') || '';
  if (!key) {
    return new Response(JSON.stringify({ error: 'Falta el secreto TMDB_KEY en Supabase' }), { status: 500, headers: { ...CORS, 'content-type': 'application/json' } });
  }

  const target = new URL('https://api.themoviedb.org/3' + path);
  for (const [k, v] of url.searchParams) if (k !== 'path' && k !== 'api_key') target.searchParams.set(k, v);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; // token de lectura (v4)
  else target.searchParams.set('api_key', key); // clave clásica (v3)

  const r = await fetch(target, { headers });
  return new Response(await r.text(), {
    status: r.status,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'private, max-age=600' },
  });
});
