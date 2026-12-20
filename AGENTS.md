# Instrucciones para el asistente de IA

Este repositorio es la web de una asociación de juego: web pública, panel de administración y plataforma de torneos, sobre **Cloudflare Pages + Functions + D1**. Quien te habla probablemente **no es programador**: explica en castellano llano lo que vas a hacer y lo que has hecho, sin jerga.

## Lo primero: tu memoria

**Lee `.agente/MEMORIA.md` antes de nada.** Es el índice de lo aprendido en
este proyecto: decisiones con su porqué, fallos que ya se pagaron una vez y
cosas que no se pueden cambiar. Son una línea cada uno; abre solo los que
necesites para lo que te han pedido.

Esa memoria es tuya y la mantienes tú. Escribe un recuerdo cuando:

- descubras **por qué** algo está hecho de una manera que no era la obvia;
- algo **falle de verdad** y averigües la causa (lo que ahorra es que nadie
  vuelva a perder esas horas);
- la persona te cuente algo **propio de su asociación** que no está en el
  código (cuántas rondas juegan, quién tiene el portátil del generador);
- dejes algo **a medias o prometido**.

No escribas lo que ya se puede leer en el código o en el historial de git, y
**jamás un secreto**: la carpeta se sube a git. El formato y las reglas están
en `.agente/LEEME.md`. Después de añadir o cambiar un recuerdo, pasa
`npm run memoria -- --indice` para que el índice cuadre (si no, `npm test` falla).

## Antes de nada

- Lee `README.md` y la guía de `docs/` que corresponda a la tarea:
  - instalar y publicar → `docs/1-INSTALAR.md`;
  - textos → `docs/2-CAMBIAR-TEXTOS.md`, que tiene el mapa de qué texto está en qué fichero;
  - uso de los paneles → `docs/3-USAR-LOS-PANELES.md`;
  - retratos con IA → `docs/4-IA-RETRATOS.md`;
  - publicar, copias de seguridad, problemas → `docs/5-MANTENIMIENTO.md`;
  - colores, imágenes y tipografía → `docs/6-DISENO.md`;
  - dominio propio y correo → `docs/7-DOMINIO.md`.
- La referencia técnica de la plataforma de torneos está en `docs/EVENTO_SHANDALAR.md`.
- Si la persona acaba de clonar el repositorio y nada funciona, lo primero es
  `npm run bootstrap`: crea el `.env`, genera las claves aleatorias y le dice
  qué dos cosas tiene que escribir ella. **No le pidas tú las contraseñas por
  el chat**: que las escriba en el `.env`, que no se sube a git.

## Tareas habituales

| Te piden | Haz |
| --- | --- |
| Cambiar el nombre de la asociación, la dirección o el email | Edita `personalizar.json` y ejecuta `npm run personalizar`. **No** busques y reemplaces el nombre a mano |
| Cambiar un texto de la portada | `public/assets/js/site-data.js`, en **los cuatro idiomas** (es, en, eu, ca). Si no te dan la traducción, tradúcela tú y dilo |
| Cambiar un texto de la página del jugador | `public/evento/index.html` (castellano) **y** su entrada en `public/evento-assets/idioma.js`: **tres** traducciones, `[inglés, danés, alemán]` |
| Publicar | `npm test` y, si pasa, `npm run deploy`. Luego `git add -A` y `git commit` con un mensaje en castellano que diga qué cambió |
| Copia de seguridad | `npm run copia` |
| Arrancar el proyecto por primera vez | `npm run bootstrap`. Si para pidiendo datos, dile exactamente qué línea del `.env` rellenar |
| Recordar algo para la próxima vez | Crea un recuerdo: `npm run memoria -- --nuevo nombre-corto`, rellénalo y `npm run memoria -- --indice` |
| Algo que se hace desde el panel (entradas, eventos, galerías, jugadores, torneos) | No toques código: explica cómo hacerlo en `/admin/` o `/admin/evento/` |

## Reglas

1. **Secretos**: nunca escribas contraseñas, claves ni códigos en ficheros que se suben a git, ni los muestres en el chat. Van con `npx wrangler pages secret put …`, que los pide por teclado: deja que los escriba la persona. Los ficheros locales con secretos (`.env`, `.dev.vars`, `agente-retratos/config.local.json`, `extension-whatsapp/config.local.json`) ya están en `.gitignore`; no lo cambies. Para subirlos a Cloudflare de una vez: `npm run bootstrap -- --secretos`, que los pasa por la entrada estándar y no los deja en el historial de la terminal.
2. **Datos de producción**: antes de cualquier comando con `--remote` que modifique la base de datos, haz `npm run copia` y pide confirmación. Nunca borres tablas ni datos de producción. Consultar (`SELECT`) sí se puede.
3. **Migraciones**: solo aditivas (`CREATE TABLE/INDEX IF NOT EXISTS`) en `migrations/NNN_*.sql`, y añadidas a los scripts `evt:db:*` de `package.json`. Nunca `DROP`, `ALTER … DROP`, ni renombrar.
4. **No cambies nunca** el secreto `EVENTO_PIN_PEPPER` ni las claves VAPID de una instalación en uso.
5. **Límites de Cloudflare** (lee `docs/LIMITES-Y-RENDIMIENTO.md`): no añadas peticiones al sondeo del móvil (`/api/evento/mi-estado` lo trae todo); si creas una carpeta en `functions/`, añádela a `public/_routes.json`; la clasificación y el historial se leen con `clasificacionCacheada` y `guardadoUnosSegundos`, y todo lo que cambia resultados, rondas o jugadores llama a `olvidarClasificacion`. Antes de cambiar algo que se consulta a menudo, mide con `npm run evt:medir`.
6. **Imágenes**: nada copiado de juegos, cartas o webs ajenas. La moneda y los fondos del contador están pintados con el modelo de los retratos (FLUX.2 en ComfyUI) a partir de descripciones propias; para cambiarlos, genera otros igual y guárdalos con el mismo formato (WebP) en `public/evento-assets/contador/`.
7. **Pruebas**: `npm test` debe pasar antes de publicar. Si una prueba falla por un texto que te pidieron cambiar, actualiza la prueba y explica por qué.
8. **Estilo del código**: JavaScript sin frameworks ni paso de compilación, módulos ES, comentarios en castellano sin tildes, como el código que ya hay. No añadas dependencias sin necesidad.
9. **Pregunta** antes de publicar (`npm run deploy`) si la persona no lo ha pedido, y antes de borrar cualquier cosa.

## Comandos

```bash
npm install            # dependencias (una vez)
npm run dev            # web local en http://127.0.0.1:8788 (necesita .dev.vars y db:local + evt:db:local)
npm test               # pruebas unitarias
npm run deploy         # publicar en producción
npm run deploy:pruebas # publicar en https://pruebas.<proyecto>.pages.dev (misma base de datos)
npm run copia          # copia de seguridad de la base de datos de producción
npm run personalizar   # aplicar personalizar.json a todo el código
npm run vapid:subir    # claves de notificaciones (solo en la instalación)
```

## Mapa rápido del código

- `public/`: lo que ve el navegador. Sin compilación: lo que hay en la carpeta es lo que se publica.
- `functions/api/…`: una ruta de la API por fichero (`functions/api/evento/mi-estado.js` → `/api/evento/mi-estado`).
- `functions/_lib/`: lógica compartida. `torneo/` es el motor puro (emparejamientos suizos, clasificación, cuadro final), probado en `tests/torneo/`.
- `functions/_lib/auth.js`: sesión del panel (usuario `ADMIN_USER`, contraseña `ADMIN_PASSWORD`).
- Los jugadores entran con un enlace personal `/evento/#t=<token>`; la base de datos solo guarda el hash del token.
- `schema.sql`: tablas de la web (posts, events, galleries, photos, signups, media). `migrations/`: tablas de los torneos (prefijo `evt_`).
