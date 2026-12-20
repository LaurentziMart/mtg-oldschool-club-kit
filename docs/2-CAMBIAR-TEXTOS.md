# 2. Cambiar textos, imágenes y colores

Regla general: **lo que cambia a menudo (entradas, eventos, galerías) se hace desde el panel** `/admin/`, sin tocar código. Lo de esta página es lo fijo de la web. Después de cualquier cambio en ficheros, publicad con `npm run deploy` (ver [5-MANTENIMIENTO.md](5-MANTENIMIENTO.md)).

> Con un asistente de IA basta con decir qué texto queréis cambiar y por cuál: esta tabla le dice dónde está.

## El nombre de la asociación

No lo cambiéis a mano: editad `personalizar.json` y ejecutad `npm run personalizar`. Cambia el nombre, la dirección de la web y el email de contacto en todos los ficheros a la vez.

## Mapa: qué texto está en qué fichero

### Web pública (portada)

| Qué | Fichero | Cómo |
| --- | --- | --- |
| Textos de la portada (presentación, «sobre nosotros», galería, eventos de muestra, contacto, menú) | `public/assets/js/site-data.js` | Cada idioma es un bloque: `es`, `en`, `eu`, `ca`. Cambiad el texto **en los cuatro**. Si solo queréis un idioma, ver más abajo |
| Email de contacto y redes sociales | `public/assets/js/site-data.js`, al principio: `contactEmail` y `socialLinks` | Cambiad las direcciones de Discord, Instagram, etc. Para quitar una red, borrad su línea en `socialLinks` |
| Imágenes de la galería de portada | `site-data.js` → `galleryMedia` | Ruta de la imagen dentro de `public/` |
| Título de la pestaña y vista previa al compartir en redes | `public/index.html`, líneas `<title>` y `<meta …>` del principio | |
| Título de las páginas de blog/evento/galería al compartirlas | `functions/_middleware.js` | Lo actualiza `npm run personalizar` |

**Quitar idiomas:** en `site-data.js`, borrad la línea del idioma en `ORACULO_LANGUAGES` (arriba del todo). El bloque de textos puede quedarse.

### Imágenes y colores

| Qué | Dónde |
| --- | --- |
| Logo (también icono de la pestaña) | `public/assets/img/logo.jpg`. Sustituid el fichero por otro con el mismo nombre, cuadrado |
| Fondos y texturas | `public/assets/img/` (`hero-*`, `bg-*`, `texture-*`) |
| Icono de la app del jugador en el móvil | `public/evento-assets/icono-180.png`, `icono-192.png`, `icono-512.png` (cuadrados, de esos tamaños) |
| Colores de la web | `public/assets/css/styles.css`, al principio (`--gold`, `--wine`, `--parchment`…). Cambiar un color ahí lo cambia en toda la web |
| Tipos de letra | Web: `public/assets/css/styles.css` (`font-family`). Página del jugador: `public/evento-assets/fuentes/` y el `@font-face` de `public/evento/index.html` |

### Página del jugador y mesa de control

| Qué | Fichero |
| --- | --- |
| Textos de la página del jugador (en castellano) | `public/evento/index.html` |
| Sus traducciones al inglés, danés y alemán | `public/evento-assets/idioma.js` (diccionario «texto en castellano → [inglés, danés, alemán]»). Si cambiáis un texto en castellano, cambiad también su entrada aquí o saldrá sin traducir |
| Contador de vidas: vidas iniciales, colores, fondos y sonidos | `public/evento-assets/contador.js` (`VIDAS`, `FONDOS`, `SONIDOS`) |
| Imágenes de la moneda y de los fondos del contador | `public/evento-assets/contador/` (`moneda-cara.webp`, `moneda-cruz.webp`, `fondos/*.webp`). Sonidos propios: ver su `LEEME.txt` |
| Nombre de la app del jugador en el móvil | `public/evento/manifest.webmanifest` |
| Listado público de jugadores | `public/evento/lista/index.html` |
| Mesa de control (solo la ve la organización) | `public/admin/evento/index.html` y los `.js` de esa carpeta |
| Panel de la web | `public/admin/index.html` |

### Mensajes automáticos

| Qué | Fichero |
| --- | --- |
| Mensajes de WhatsApp (emparejamientos, resultados, clasificación, avisos de tiempo) | `functions/_lib/evento/outbox.js` |
| Notificaciones en el móvil (en es/en/da) | `functions/_lib/evento/notificaciones.js` |
| Cada cuánto avisa del tiempo de ronda | `functions/_lib/evento/avisos-tiempo.js` (`AVISOS_POR_DEFECTO`) |

### Quiz y retratos (temática Magic: The Gathering)

El quiz y los retratos están hechos para Magic Old School (las cartas del videojuego *Shandalar*). Si vuestra asociación juega a Magic, sirven tal cual. Si no, simplemente no uséis el quiz: el resto de la plataforma de torneos no depende de él.

| Qué | Fichero |
| --- | --- |
| Preguntas (se generan solas a partir de las cartas) | `functions/_lib/quiz/enigmas.js` |
| Personajes que tocan según los aciertos (6 niveles) | `functions/_lib/quiz/personajes.js` (`PERSONAJES_POR_NIVEL`). Para retirar una carta de eventos ya creados, añadidla a `PERSONAJES_RETIRADOS` |
| Frases de la crónica final | `functions/_lib/quiz/cronica.js` |
| Descripción que se manda a la IA para cada retrato | `functions/_lib/retratos/prompts.js` |
| Lista de cartas | `functions/_lib/quiz/cartas.js` (generado; no se edita a mano) |

## Comprobar antes de publicar

```bash
npm test
```

Deben pasar todas las pruebas. Si alguna falla después de cambiar un texto, casi siempre es porque una prueba comprueba ese texto concreto (por ejemplo, que una notificación exista en los tres idiomas): el mensaje de la prueba dice cuál.

Para verlo en el navegador antes de publicar: «Probar en vuestro ordenador» en [1-INSTALAR.md](1-INSTALAR.md).
