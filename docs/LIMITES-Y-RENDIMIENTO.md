# Límites de Cloudflare y cómo no pasarlos

La web funciona en el **plan gratuito** de Cloudflare. Este documento explica:
- qué límites tiene;
- cuánto gasta un torneo, **medido** con `tests/e2e/medir-consumo.mjs`;
- qué hace el código para quedarse dentro.

Léelo antes de cambiar el sondeo del móvil o del panel, la clasificación, el historial o las rutas de `functions/`.

## Los límites que importan (plan gratuito)

| Recurso | Límite | Qué pasa al pasarlo |
| --- | --- | --- |
| Peticiones a Functions (todo lo de `functions/`) | 100.000 al día | Las peticiones fallan hasta el día siguiente |
| Filas **leídas** de D1 | 5.000.000 al día | Las consultas fallan hasta las 00:00 UTC (la 01:00 en España) |
| Filas escritas en D1 | 100.000 al día | Igual |
| Archivos estáticos (`public/`) | Sin límite y gratis | — |
| Tamaño de la base D1 | 500 MB | No se puede escribir más |

«Filas leídas» cuenta **cada fila que la consulta recorre**, no solo las que devuelve.

Fuentes: [precios de D1](https://developers.cloudflare.com/d1/platform/pricing/) y [aplicación del límite gratuito de D1](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/).

## Lo que gasta cada cosa (medido, 39 jugadores, 6 rondas)

Filas leídas por petición, con la ronda 6 ya jugada:

| Petición | Filas | Cada cuánto |
| --- | --- | --- |
| Estado del jugador (`mi-estado`) con la clasificación guardada | ~38 | 30–60 s por móvil abierto (120 s con el contador abierto) |
| Lo mismo, justo después de un cambio (sin guardar) | ~350 | Una vez por cambio |
| Historial del jugador (sin guardar) | ~590 | Cuando cambia algo; guardado, casi nada |
| Panel del organizador | ~830 | Cada 30 s por dispositivo con el panel abierto y una ronda viva |
| Enviar / confirmar un resultado | ~80 / ~35 | Una vez por mesa |
| Latido de la extensión de WhatsApp | ~34 | Cada 30 s mientras está abierta |
| Latido del generador de retratos | ~30 | Cada 60 s sin trabajo (corre todo el día) |
| Quiz, fotos, mazos | < 15 | Unas pocas por jugador |

Estimación del sábado, con los 39 móviles abiertos todo el día y un panel abierto:
- **~26.000 peticiones** (límite: 100.000);
- **~2 millones de filas leídas** (límite: 5 millones).

Lo que más gasta es el estado del jugador (~0,75 M) y el panel (~0,6 M por dispositivo).

Antes de estas medidas pasaba de 10 millones de filas leídas.

## Las medidas (no las quites sin pensar)

1. **Los estáticos no pasan por Functions** (`public/_routes.json`). Como `functions/_middleware.js` está en la raíz, sin este archivo *todas* las peticiones (cada imagen, JS o fuente) pasaban por Functions y contaban para el límite. Solo pasan:
   - `/`: vistas previas al compartir;
   - `/api/*`, `/media/*` y `/media-db/*`.

   **Si creas una carpeta en `functions/`, añádela aquí** (`tests/evento/limites.test.js` falla si se olvida).
2. **La clasificación y el historial se guardan 15 segundos** (`guardadoUnosSegundos` y `clasificacionCacheada` en `functions/_lib/evento/torneo-db.js`), en la memoria del Worker y en la caché de Cloudflare. Comprobado en diciembre de 2026 que la caché funciona en `*.pages.dev`.
   - **Todo lo que cambia resultados, rondas o jugadores llama a `olvidarClasificacion`**: confirmar, corregir o anular un resultado, publicar o reemparejar una ronda y editar o retirar a un jugador. Así lo guardado nunca se queda atrás.
   - Si añades otra forma de cambiar resultados, rondas o jugadores, **llama tú también a `olvidarClasificacion`**.
3. **Con el contador de vidas abierto, el móvil pregunta cada 2 minutos** y al cerrarlo pregunta al momento (`programar()` en `public/evento/index.html`, eventos `contador:abierto` y `contador:cerrado`). El contador no hace ninguna petición.
4. **El servidor dice cada cuánto preguntar** (`intervaloRecomendado` en `functions/_lib/evento/vista-jugador.js`):
   - 10 s: quien espera que su rival confirme;
   - 30 s: con la ronda en juego y la mesa abierta;
   - 60 s: mesa cerrada o nada en juego.

   Con la pantalla apagada no pregunta.
5. **Panel del organizador**: el resumen se consulta cada 30 s, y las pestañas Retratos, Quiz, WhatsApp, Notificaciones, Mazos y Concurso también cada 30 s, solo mientras están abiertas. **Cerrad el panel en los dispositivos que no lo estén usando.**
6. **Generador de retratos**: sin trabajo pregunta cada 60 s (`ESPERA_SIN_TRABAJO` en `agente-retratos/agente.py`). Ciérralo si no hay evento.
7. **Caché en el móvil** (`public/_headers`):
   - fuentes: 30 días;
   - imágenes del contador y de `assets/img`: 1 día;
   - HTML y JS: se revalidan siempre.

   **Si sustituyes una imagen por otra con el mismo nombre, dale un nombre nuevo.**

## Cómo medir (antes de cambiar algo que se consulte a menudo)

`functions/_lib/medir-d1.js` cuenta lo que lee y escribe cada petición. Solo se activa en local con `EVT_MEDIR_D1=1`, y la respuesta lleva entonces `X-D1-Filas-Leidas`.

```bash
# Base local aparte con todas las tablas (una vez)
for f in schema.sql migrations/0*.sql; do npx wrangler d1 execute oraculo-db --local --persist-to .wrangler/estado-medir --file=$f; done
# Servidor con la medicion activada
npx wrangler pages dev public --port 8797 --persist-to .wrangler/estado-medir --binding EVT_MEDIR_D1=1
# Simulacion de un torneo: 39 jugadores, 6 rondas
npm run evt:medir
```

El gasto real en producción:

```bash
npx wrangler d1 insights oraculo-db --timePeriod 1d --sort-by reads --sort-direction DESC --limit 10
```

En el panel de Cloudflare: **Workers & Pages → el proyecto → Metrics** (peticiones) y **D1 → oraculo-db → Metrics** (filas por día). Mirad las cifras el día después de un evento pequeño, antes de uno grande.

## Si aun así no llega

- Subir `SEGUNDOS_CACHE_TORNEO` (15 s), los intervalos de `intervaloRecomendado` o el del panel.
- Nunca añadir una petición nueva al sondeo del móvil: todo lo que necesita la pantalla del jugador va en `mi-estado`.
- Plan de pago de Workers (5 $/mes): 10 millones de peticiones y 25.000 millones de filas leídas al mes. Lo activa la persona dueña de la cuenta.
