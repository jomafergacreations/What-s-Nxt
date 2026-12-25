# What's Nxt

App móvil (PWA) para seguir series y películas: catálogo por plataforma de streaming, buscador y calendario con las fechas de los próximos capítulos y estrenos.

## Qué hace

- **Calendario**: próximos capítulos de lo que sigues, agrupados por día, con vista mensual. Marca los estrenos de temporada y avisa de las series renovadas sin fecha. Exporta a tu calendario (.ics).
- **Catálogo por plataforma**: Netflix, Prime Video, Disney+, Apple TV+, HBO Max, Crunchyroll, Movistar Plus+, SkyShowtime, Filmin… con todo lo que ofrece cada una en tu país (España por defecto).
- **Buscador** (lupa arriba) de series y películas, con botón «Seguir».
- Las fechas del calendario son las del **estreno original** (p. ej. en la cadena estadounidense), no las de la plataforma en España.
- **Inicio**: solo lo que sigues, en una única lista: primero lo pendiente de ver (con un toque para marcar el siguiente capítulo) y después lo demás, con plataforma, próximo estreno y progreso.
- **¿Has visto…?**: el día que sale un capítulo de una serie que estás viendo, Inicio lo pregunta y lo marca.
- **Mi top**: tu top 10 de películas y series y «Te puede gustar».
- **Ficha de cada título**: dónde y cuándo (estreno original en su cadena y plataforma en España), temporadas y botón **Visto** en cada capítulo.
- Cada serie tiene su propio color en el calendario.
- Aviso **«Hay una versión nueva»** con botón Actualizar, sin cerrar la app.
- Funciona sin conexión (la app; los datos nuevos necesitan internet).

## Datos

- [TMDB](https://www.themoviedb.org/) (con tu clave): catálogo por plataforma y país, películas, fechas de temporadas. Disponibilidad por plataforma proporcionada por JustWatch a través de TMDB.
- [TVmaze](https://www.tvmaze.com/api) (sin clave): búsqueda y calendario de series cuando no hay clave de TMDB.

La clave de TMDB **no está en el código**: se pega en la pestaña *Ajustes* y se guarda solo en el navegador del móvil.

> This product uses the TMDB API but is not endorsed or certified by TMDB.

## Publicar en GitHub Pages

1. *Settings → Pages → Build and deployment*: Source **Deploy from a branch**, rama **main**, carpeta **/ (root)**.
2. La app queda en `https://jomafergacreations.github.io/What-s-Nxt/`.

## Instalar en el móvil

- **iPhone (Safari)**: abre la URL → botón Compartir → *Añadir a pantalla de inicio*.
- **Android (Chrome)**: abre la URL → menú ⋮ → *Instalar app*.

Después, abre la app, ve a *Ajustes* y pega tu clave de TMDB.

## Estructura

- `index.html`: toda la app (HTML, CSS y JS sin dependencias).
- `manifest.webmanifest`, `icons/`: instalación como app.
- `sw.js`: service worker para abrirla sin conexión.
- `fonts/`: tipografías servidas por la propia app (licencia OFL).
- `tests/`: pruebas en un navegador real con TMDB y TVmaze simulados. No forman parte de la app.

## Probar

```
npm install
npx playwright install chromium
npm test
```

GitHub las ejecuta en cada cambio. En cada versión hay que subir a la vez `VERSION` y `CHANGES` (`index.html`) y `CACHE` (`sw.js`): una prueba lo comprueba.

## Dónde se guardan los datos en el móvil

- `whatsnxt.v1`: lo del usuario (lista, vistos, notas, top, ajustes). No renombrar ni borrar nunca.
- `whatsnxt.cache`: datos descargados. Se puede perder sin consecuencias, salvo las listas de años cerrados.
