# Plataforma del evento Shandalar

Plataforma de torneo, quiz y photocall para un evento privado del club,
integrada **dentro** de la web existente del Oraculo del Norte Clandestina.

Fecha objetivo del primer evento: **21 de diciembre de 2026**. El sistema se
disena para reutilizarse en eventos posteriores, no para un solo uso.

---

## 1. Estado real del repositorio (inspeccion inicial)

Lo que habia antes de empezar, comprobado en el codigo, no supuesto:

| Elemento | Realidad |
| --- | --- |
| Frontend | Estatico en `public/`, sin framework. i18n propio con `data-i18n` (ES/EN/EU/CA) |
| Backend | Cloudflare Pages Functions (ESM, `onRequestGet/Post`) |
| Base de datos | Cloudflare **D1** (SQLite), `oraculo-db`, con `posts`, `events`, `galleries`, `photos`, `signups`, `media` |
| Imagenes | En la tabla `media` como BLOB. R2 esta **desactivado** en `wrangler.toml` (requiere tarjeta) |
| Sesion admin | Cookie firmada HMAC-SHA256, `HttpOnly`/`Secure`/`SameSite=Strict`, 12 h (`functions/_lib/auth.js`) |
| Despliegue | `wrangler pages deploy public` sobre `oraculo-del-norte.pages.dev` |
| Control de versiones | **No habia git.** Se inicializo y se commiteo el estado original intacto |

El sitio ya usa la estetica que pide el encargo: obsidiana (`--charcoal #0b0b0c`),
pergamino (`--parchment #e8dcc4`), dorado envejecido (`--gold #d9b66f`), vino y
cuero, con `bg-shandalar.jpg` de fondo. **Se reutiliza ese sistema de diseno**;
no se introduce una paleta nueva.

---

## 2. Reglas de no-rotura

Son obligatorias y no admiten excepcion.

1. **Todo es aditivo.** Ficheros nuevos, tablas nuevas, rutas nuevas. No se
   modifica ninguna Function existente ni ninguna tabla existente.
2. **Las tablas nuevas llevan prefijo `evt_`.** Colision imposible con las
   actuales o con futuras del sitio.
3. **La migracion no contiene `DROP`, `ALTER`, `DELETE` ni `UPDATE`.** Solo
   `CREATE ... IF NOT EXISTS`, por lo que se puede ejecutar varias veces.
   Verificado: tras aplicarla dos veces, `posts`, `events`, `galleries`,
   `photos`, `signups` y `media` conservan exactamente las mismas filas.
4. **`schema.sql` no se toca.** La migracion vive aparte, en
   `migrations/001_evento_shandalar.sql`.
5. **Nunca se despliega desde un portatil sin el `public/` completo.**
   `pages_build_output_dir = "public"`: desplegar sin esa carpeta publicaria un
   sitio vacio. Antes de cualquier `npm run deploy`, comprobar que
   `public/index.html` y `public/admin/index.html` existen.
6. **Nunca se ejecuta SQL destructivo contra `--remote`.** La base de produccion
   tiene contenido real del club.
7. El unico fichero existente modificado hasta ahora es `package.json`: se
   anadio `"type": "module"` (necesario para ejecutar las pruebas con el runner
   de Node) y scripts nuevos. Comprobado que el backend sigue compilando con
   `wrangler pages functions build`.

---

## 3. Arquitectura

Dos entornos, como pide el encargo, pero sobre el stack que el club ya tiene.

### 3.1 Servidor publico: Cloudflare Pages + D1

El encargo propone FastAPI + PostgreSQL + Redis + Celery + MinIO + Nginx sobre
un VPS Debian, **pero tambien ordena conservar el stack existente si ya hay una
aplicacion funcional**. La hay. Se conserva Cloudflare.

Equivalencias y por que son suficientes para 30 jugadores:

| El encargo pide | Aqui se usa | Motivo |
| --- | --- | --- |
| FastAPI | Pages Functions (ESM) | Es el backend que ya existe y funciona |
| PostgreSQL | D1 (SQLite) | Transaccional y de sobra para 30 jugadores |
| Redis | Nada | D1 es la fuente de verdad; el encargo ya prohibe que Redis lo sea |
| Celery | Tabla `evt_trabajos` + agente que reclama por HTTPS | El agente hace long polling hacia fuera, sin abrir puertos |
| MinIO / S3 | `evt_medios` (BLOB) hoy, R2 cuando se active | R2 exige tarjeta; el diseno ya contempla `clave_r2` |
| Nginx + HTTPS | Cloudflare | HTTPS obligatorio ya resuelto, imprescindible para la camara |

**Desviaciones conscientes, no omisiones:**

- **Hash del PIN.** El encargo pide Argon2id. El runtime de Workers no lo
  ofrece y una implementacion en JS puro no cabe en el limite de CPU. Se usa
  **PBKDF2-SHA256 via WebCrypto**, que si es nativo, con sal por participante,
  junto a limitacion de intentos y retardo incremental. Queda documentado como
  desviacion.
- **Tiempo real.** En vez de WebSocket (requiere Durable Objects), se usa
  sondeo corto con numero de version. El encargo exige poder recuperarse leyendo
  el estado completo sin depender de recibir todos los eventos intermedios, y
  eso se cumple igual.

### 3.2 Agente local (MSI con RTX 5090)

Reclama trabajos contra la API por HTTPS. No requiere abrir puertos entrantes.

Inventario real de la maquina, comprobado:

| Componente | Estado |
| --- | --- |
| GPU | RTX 5090 Laptop, 24 GB VRAM, driver 581.83 |
| ComfyUI | `C:\ai\ComfyUI`, torch 2.14 nightly cu130, CUDA disponible |
| Modelos presentes | Solo video: WAN 2.2 T2V, LTX, t5xxl, umt5, wan VAE |
| Modelos ausentes | Checkpoint de imagen (SDXL/FLUX), ControlNet, PuLID/InstantID, InsightFace |
| Nodos | KJNodes, ComfyUI-Manager |
| Disco | 92 GB libres de 953 |

El photocall requiere descargas que todavia no estan. La lista exacta se
elaborara consultando `/object_info` de ComfyUI, sin inventar nombres de
modelos ni rutas.

---

## 4. Motor de torneo (terminado y probado)

`functions/_lib/torneo/` es un modulo **puro**: no conoce D1, ni HTTP, ni
Cloudflare. Se puede probar aislado y reutilizar en otro evento.

- `clasificacion.js` — puntos, GWP, OMWP, OGWP. El minimo de 0.33 se aplica
  al porcentaje **del oponente**, nunca al propio. Los byes no aparecen como
  oponente de nadie.
- `blossom.js` — emparejamiento de peso maximo en grafos generales
  (Edmonds/Galil, O(n^3)).
- `emparejamiento-optimo.js` — coste minimo por conversion a peso maximo.
- `emparejamiento.js` — costes del torneo y avisos previos a publicar.
- `cuadro.js` — Top 8 con 1-8, 4-5, 2-7, 3-6; prohibe el empate.

### Por que blossom y no backtracking

La primera version usaba busqueda con backtracking y poda. Medida con 30
jugadores e historial de 4 rondas, **agotaba el presupuesto de 400 000 nodos en
cada ronda sin demostrar el optimo**, consumiendo 35 ms. Se sustituyo por
blossom, que si demuestra el optimo:

| | Backtracking | Blossom |
| --- | --- | --- |
| Ronda 5, 30 jugadores (mediana) | 35,5 ms | **0,83 ms** |
| Peor caso medido | 44,4 ms | 2,77 ms |
| Demuestra el optimo | No | Si |

Importa porque **Cloudflare limita a 10 ms de CPU por peticion en el plan
gratuito**. Con blossom la generacion de ronda cabe holgadamente en el servidor
y no hace falta moverla al navegador.

La implementacion de blossom se valido **contra fuerza bruta** en 160 grafos
aleatorios, incluidos casos con la escala de pesos real del torneo
(penalizaciones de 1e9 junto a ruido de 1e3). Ese contraste descubrio dos
fallos reales durante el desarrollo: un extremo de arista equivocado en
`augmentMatching` y una inicializacion incorrecta de las variables duales.

### Jerarquia de costes

| Coste | Criterio |
| --- | --- |
| 1e9 | Repetir emparejamiento |
| 1e9 | Segundo bye para la misma persona |
| 5e6 por punto | Empuja el bye hacia la cola de la clasificacion |
| 1e6 x diferencia^2 | Minimiza saltos de grupo de puntos |
| 1e5 | Float repetido en la misma direccion |
| < 1e3 | Ruido determinista para desempatar costes identicos |

Cada nivel domina por completo al siguiente, y el ruido nunca puede alterar el
orden de los criterios reales.

---

## 5. Plan por fases

Cada fase deja el repositorio ejecutable.

| # | Fase | Estado |
| --- | --- | --- |
| 1 | Inspeccion, git, documentacion del estado real | **Hecha** |
| 2 | Motor de torneo puro + pruebas | **Hecha** (26 pruebas) |
| 3 | Esquema D1 aditivo | **Hecha** (30 tablas, verificado no destructivo) |
| 4 | API: evento, participantes, PIN, sesiones | **Hecha** |
| 5 | API: rondas, emparejamientos, resultados con confirmacion | **Hecha** (simulacion 47/47) |
| 6 | Pantalla del jugador en el movil e inscripcion con QR | **Hecha** (verificada en navegador) |
| 7 | Panel del organizador | **Hecha** (rondas, resultados, re-emparejamiento) |
| 8 | Quiz y asignacion de personajes | **Hecha** (enigmas de Shandalar, quiz 40/40; ver seccion 13) |
| 9 | Outbox + publicacion en WhatsApp (extension de Chrome) y avisos de tiempo | **Hecha** (probada en un grupo real) |
| 10 | Agente local y contrato de trabajos | **Hecha** para los retratos (`agente-retratos/`, retratos 85/85; ver seccion 14) |
| 11 | Reconocimiento facial y ComfyUI con inventario real | En curso: ComfyUI 0.24 con FLUX.2 [klein] 4B instalado y probado (11 s por retrato); falta el reconocimiento facial |
| 12 | Photocall, galeria y recursos de Scryfall | Pendiente |
| 13 | E2E, simulacion integra de 30 jugadores, seguridad y copias | Pendiente |

---

## 6. Simulacion integra

`tests/e2e/simulacion.mjs` recorre el camino completo contra un servidor real,
con 30 participantes sinteticos (nunca datos de personas reales):

1. El organizador entra y crea el evento con su torneo y niveles.
2. Registra 30 personas y recibe cada PIN una sola vez.
3. Abre el acceso y las 30 entran con su PIN; un PIN incorrecto se rechaza.
4. Cinco rondas: generar, publicar, iniciar reloj, jugar y cerrar.
5. En la ronda 2 un jugador RECHAZA el resultado y la mesa queda en disputa.
6. El organizador la resuelve; sin motivo se rechaza la correccion.
7. Antes de la ronda 3 alguien se retira, quedan 29 y aparece el bye.
8. Se comprueban las invariantes: nadie repite rival, nadie recibe dos byes,
   todos los activos tienen mesa y el orden respeta puntos, OMWP y GWP.
9. Se verifica que la web del club sigue respondiendo.

Comprobaciones de autorizacion incluidas: un jugador no puede confirmar una
mesa ajena, quien comunica un resultado no puede confirmarselo a si mismo, sin
token CSRF no se confirma nada, y reenviar con la misma clave de idempotencia
no duplica el resultado.

Resultado de la ultima ejecucion: **47 de 47 comprobaciones correctas**.

```bash
npm run dev                                   # en una terminal
npm run evt:simular http://127.0.0.1:8788 30  # en otra
```

## 7. Panel del organizador

En `/admin/evento/`. Usa la misma sesion de admin que el panel de la web y no
modifica ninguno de sus ficheros.

Empieza en la **lista de eventos**: «Nuevo evento» lo crea y «Gestionar» abre
uno; el boton «Eventos» de arriba vuelve a la lista. Dentro, «Iniciar evento»
lo abre (solo puede haber uno abierto a la vez) y las pestanas Inscripcion,
Torneo y WhatsApp trabajan sobre ese evento.

### Corte final (Top 8, Top 4 o Top 2) y cierre del torneo

El boton principal de la pestana Torneo dice lo que toca (lo calcula el
servidor en `siguientePaso`, `_lib/evento/cuadro-db.js`):

1. Durante el suizo, «Generar siguiente ronda».
2. Cerrada la ultima ronda del suizo, «Generar semifinales (Top 4)» (o
   cuartos en un Top 8, o directamente la final en un Top 2). Cruces fijos
   por puesto del suizo: 1-8, 4-5, 2-7, 3-6 / 1-4, 2-3 / 1-2. Si por
   retiradas no llegan jugadores, el corte se reduce (Top 8 con 5 activos se
   juega como Top 4) y la propuesta lo avisa.
3. Cada fase se revisa, se publica y se inicia como una ronda normal. Al
   publicar la primera, el evento pasa a «Top». En el corte **no hay empates**
   (ni el jugador ni el organizador pueden apuntarlos).
4. Cerrada una fase, «Generar la final» con los ganadores, respetando las
   llaves (el ganador de la mesa 1 contra el de la mesa 2).
5. **Al confirmarse la final, el torneo termina solo**: evento finalizado,
   rondas cerradas y clasificacion final (campeon, finalista, semifinalistas
   y cuartofinalistas por su puesto del suizo, y despues el resto por el
   suizo). Sale en el grupo y en el movil de cada jugador. Sin corte, lo
   mismo al confirmarse la ultima mesa del suizo.

Las rondas del corte son rondas normales con `fase` cuartos, semifinales o
final, y cada cruce es la mesa con el numero de su llave; el ganador sale del
resultado vigente, asi que una correccion se refleja sola. Si se corrige una
semifinal con la final ya publicada, «Volver a emparejar» en la final rehace
el cruce desde el cuadro.

«Finalizar evento» (pestana Inscripcion) cierra a mano lo que haya y publica
igualmente la clasificacion. «Publicar en el grupo», en la tarjeta de la
clasificacion final, la reenvia (por ejemplo, tras corregir la final). La
opcion de ocultar la clasificacion solo afecta a la provisional: la final la
ven todos.

Verificado en `tests/e2e/top-y-final.mjs`: 59 de 59.

### Corregir un resultado cuando las rondas siguientes ya estan emparejadas

Es el caso que mas duele en un torneo real. La regla implementada:

1. Corregir un resultado **nunca borra el anterior**: crea una version nueva
   (con motivo opcional), y la clasificacion se recalcula sola.
2. Si existen rondas posteriores, la respuesta **avisa de cuales quedaron
   emparejadas con los datos antiguos**. No se re-empareja de forma automatica:
   en un torneo real lo habitual es mantener los emparejamientos publicados.
3. Si el organizador decide rehacerlos, "Volver a emparejar":
   - admite un motivo opcional;
   - avisa de cuantos resultados confirmados dejaran de contar;
   - conserva los emparejamientos anteriores marcados como anulados;
   - reinicia el reloj, que hay que volver a iniciar a mano;
   - usa una semilla derivada del estado en base de datos, de modo que los
     cruces cambian de verdad sin dejar de ser reproducibles para auditarlos;
   - se niega si ya existe una ronda posterior, indicando cual.

Verificado en `tests/e2e/correccion-y-reemparejamiento.mjs`: 24 de 24.

## 8. Inscripcion y acceso del jugador por QR personal

Cambio de diseno pedido por el organizador sobre el encargo original (QR
comun + nombre + PIN): cada jugador recibe su propio QR en la inscripcion.

1. En `/admin/evento/`, pestana **Inscripcion**: nombre, alias y telefono
   opcionales y, si la persona lo consiente, foto para el photocall.
2. Al inscribir aparece su QR en grande. Lo escanea con la camara del movil.
   Con telefono, «Abrir WhatsApp con su enlace» abre el chat (wa.me) con el
   mensaje escrito y el organizador lo envia.
3. El QR abre `/evento/#t=<token>`. La pagina guarda el token en
   localStorage y lo quita de la barra de direcciones.
4. Desde ahi ve su mesa, rival, reloj, puntos, comunica resultados y puede
   subir su foto para el photocall.

### Apuntados en la web

Si la gente ya se apunto en la web del club (tabla `signups`: nombre, email y
estado; el telefono, obligatorio en el formulario, va en `signups_telefono`), el evento del torneo se enlaza con ese evento de la web (al crearlo
o desde la pestana Inscripcion) y aparece la lista, sin las solicitudes
rechazadas. «Añadir» o «Añadir a todos los confirmados» los pasa a Inscritos
**sin acceso todavia**; su ficha guarda el email y el telefono de la
solicitud, asi que «QR y enlace» ya sale con su numero para WhatsApp. Despues, en
cada ficha: «Editar» (nombre, alias y telefono), «Foto» y «QR y enlace» para
mandarle su acceso. Quien no venga el dia del evento se retira antes de
generar la ronda 1. La tabla `signups` solo se lee.

El telefono se guarda normalizado para wa.me (`34600112233`) en
`evt_participantes_contacto`, solo visible para la mesa de control. El enlace
con la solicitud de la web vive en `evt_participantes_web` (migracion 003); el
telefono de la solicitud, en `signups_telefono` (migracion 005).

### Seguridad del token

- Va en el **fragmento** (`#t=`), que el navegador nunca envia al servidor.
- 256 bits aleatorios; la base de datos solo guarda su SHA-256.
- Viaja en la cabecera `Authorization`: sin cookie, no hay CSRF posible.
- **QR nuevo** en la lista de inscritos revoca el anterior al instante.
- El PIN sigue existiendo como respaldo, sin mostrarse en la inscripcion.

### Avisos por sondeo no agresivo

Una sola peticion (`/api/evento/mi-estado`) cada 30 s en ronda, 10 s solo
para quien espera la confirmacion de su rival, y ninguna con la pestana
oculta. Al volver a la pantalla o recuperar la red, refresca al momento.

Limite honesto: con el movil bloqueado la pagina no puede vibrar. El aviso
aparece en cuanto el jugador vuelve a mirar la pantalla. Un aviso con el
movil bloqueado requeriria notificaciones push, que son otra funcionalidad.

Cupo: el plan gratuito de Cloudflare da 100.000 peticiones al dia a las
Functions. Con 30 jugadores durante 6 horas salen unas 24.000.

### Fotos

Se puede hacer con la camara o elegir de la galeria o un archivo (el campo
ya no fuerza la camara). La hace el organizador (al inscribir o con «Foto» en la ficha) o la sube el
propio jugador desde su pantalla, marcando antes el consentimiento; el
jugador tambien puede borrarla, lo que elimina la imagen y retira el
consentimiento. En los dos casos se reescala y se reexporta por canvas en el
movil, lo que elimina el EXIF (ubicacion, modelo) antes de subirla. El
servidor verifica bytes magicos, dimensiones leyendo la cabecera JPEG y
ausencia de EXIF, la guarda privada y la deja pendiente de validacion facial.

D1 devuelve las columnas BLOB como array de numeros: hay que convertirlas a
`Uint8Array` antes de responder (`comoBytes` en `_lib/evento/fotos.js`); si
no, se envia el texto "255,216,..." y la imagen sale rota.

## 9. WhatsApp

Los mensajes salen del **WhatsApp Web del organizador** con la extension de
`extension-whatsapp/` (ver su LEEME). El servidor solo encola en `evt_outbox`;
la extension reclama, escribe en el grupo configurado, comprueba que el
mensaje aparece y lo confirma. Ante cualquier duda no envia, y un envio
incierto nunca se repite solo.

Que se publica: emparejamientos al publicar ronda, inicio de ronda, cada
resultado confirmado y los **avisos de tiempo**: cada 10 minutos, minuto a
minuto en los 5 ultimos y al acabarse el tiempo (configurable en la pestana
WhatsApp). Los avisos de tiempo se programan con el latido de la extension
(cada 30 s, sin cron), salen antes que el resto de la cola y se descartan si
se quedan viejos. Solo se avisa mientras quede alguna mesa jugando.

En el corte los textos nombran la fase («Semifinales del Top 4», «Comienza la
final», «Ana pasa a la final», «¡Carla gana el torneo!») y al terminar sale la
**clasificacion final** (clave `final-ranking:<evento>`, una sola vez). En el
grupo van los 10 primeros y una nota: un mensaje largo aparece en WhatsApp Web
recortado con «Leer mas», la extension no lo reconoceria y lo daria por
incierto. La completa esta en la pagina de cada jugador.

La extension se vincula **por evento**: al crear uno nuevo hay que generar su
codigo en la pestana WhatsApp, pegarlo en la extension y marcar «Publicar en
el grupo».

**Otro portatil:** pestana WhatsApp → «Instalar la extension en otro
portatil» descarga un ZIP con la carpeta `oraculo-whatsapp` y los pasos para
cargarla en Chrome. Lo sirve `/api/evento/admin/extension` solo con sesion de
organizador; no se publica en la web del club. El ZIP va dentro del bundle de
Functions (`functions/_lib/evento/extension-paquete.js`), generado con
`npm.cmd run ext:empaquetar` a partir de una lista cerrada de ficheros: nunca
lleva `config.local.json` (el codigo de vinculacion de este portatil). Tras
cambiar la extension hay que volver a empaquetar; `tests/extension/paquete.test.js`
falla si el paquete se queda atrasado. Si la extension conectada es mas
antigua que la del paquete, la pestana WhatsApp lo avisa.

## 10. Pruebas con moviles en local

```bash
npm run dev:lan
```

Escucha en la red local y hace que los QR y enlaces apunten al portatil
(variable `EVT_URL_PUBLICA`). Usa un nombre como `192-168-0-119.nip.io` en vez
de la IP, porque WhatsApp no convierte en enlace pulsable una direccion con IP;
si la red no resuelve nip.io, vuelve a la IP (el QR funciona igual). Los
moviles deben estar en la misma Wi-Fi; si Windows pregunta por el firewall,
hay que permitir redes privadas.
El organizador sigue entrando por `http://127.0.0.1:8788/admin/evento/`: la
cookie de sesion es Secure y el navegador no la admite en `http://` con IP.

## 11. Comandos

```bash
npm test                 # pruebas unitarias (motor, PIN, sesiones, cola, avisos, extension)
npm run evt:db:local     # aplica la migracion del evento en la BD local
npm run dev              # levanta web + functions + D1 local
npm run dev:lan          # igual, pero accesible desde los moviles de la Wi-Fi
npm run evt:simular      # simulacion integra de 30 jugadores y 5 rondas
npm run evt:correccion   # correccion de resultados y re-emparejamiento
npm run evt:whatsapp     # contrato de la cola de WhatsApp con un agente falso
npm run evt:avisos-tiempo # avisos de tiempo de ronda de extremo a extremo
npm run evt:escenario    # deja una ronda a medias para revisar el panel
npm run ext:empaquetar   # rehace el ZIP descargable de la extension (tras cambiarla)
npm run quiz:cartas      # rehace las cartas de los enigmas desde ../s30
node tests/e2e/inscritos-web-y-fotos.mjs  # apuntados en la web, contacto y fotos
node tests/e2e/top-y-final.mjs http://127.0.0.1:8798  # corte, final y cierre (servidor aislado)
node tests/e2e/quiz.mjs http://127.0.0.1:8798         # quiz de enigmas (servidor aislado)
npm run evt:mazos -- http://127.0.0.1:8798            # fotos de los mazos y paso a la galeria
npm run evt:notificaciones             # notificaciones push con un servicio push falso (puerto 8799)
```

Ojo: las pruebas `evt:*` **archivan los eventos que haya en la base local**
antes de empezar (la de apuntados y fotos no). Para no tocar un evento de
prueba a medias, lanzalas contra un servidor con su propia base:

```bash
npx wrangler d1 execute oraculo-db --local --persist-to .wrangler/estado-e2e --file=schema.sql   # y 001, 002, 003
npx wrangler pages dev public --port 8798 --persist-to .wrangler/estado-e2e
ESTADO_WRANGLER=.wrangler/estado-e2e node tests/e2e/avisos-tiempo.mjs http://127.0.0.1:8798
```

Para produccion hacen falta las cinco migraciones (001 a 005).

`npm run evt:db:remote` aplica la migracion en produccion. Es aditiva, pero
conviene hacer copia de seguridad antes (ver `docs/RECOVERY.md` cuando exista).

## 12. Despliegue en Cloudflare

Publicado el 2026-09-14. Proyecto Pages `oraculo-del-norte` (subida directa,
sin Git); la rama de produccion se llama `production`.

```bash
npx wrangler pages deploy public --project-name oraculo-del-norte --branch pruebas      # version de pruebas
npx wrangler pages deploy public --project-name oraculo-del-norte --branch production   # web principal
```

- La version de pruebas (`https://pruebas.oraculo-del-norte.pages.dev`) usa la
  MISMA base D1 que la web principal.
- Secretos: produccion tiene `ADMIN_PASSWORD`, `SESSION_SECRET` y
  `EVENTO_PIN_PEPPER`; la version de pruebas, los mismos con sus propios
  valores salvo `EVENTO_PIN_PEPPER`, que es igual en las dos (la base es la
  misma) y **no debe cambiarse nunca**: invalidaria los PIN guardados. Un
  secreto nuevo solo se aplica en el siguiente despliegue.
- Migraciones 001, 002 y 003 aplicadas en la base remota (`npm run evt:db:remote`).
- Antes de publicar desde otro equipo, comprobar que no se pisan cambios: los
  ficheros de `public/` y las respuestas de la web deben coincidir con lo
  publicado. Para volver atras: panel de Cloudflare, Deployments, «Rollback».

## 13. Quiz de enigmas (al estilo de Shandalar)

En Shandalar (MicroProse, 1997), cuando una criatura te corta el paso puedes
«responder a un enigma». No hay una lista de preguntas: el juego elige cartas y
pregunta por su fuerza, su resistencia, su coste o su habilidad, o ensena
cuatro cartas y pregunta cual cumple algo (las plantillas estan en el bloque
`@RIDDLE` de sus textos, que acompanan a s30). El quiz hace lo mismo:

| Plantilla | Ejemplo |
| --- | --- |
| fuerza / resistencia | ¿Cuál es la fuerza de Serra Angel? |
| coste | ¿Cuánto maná cuesta en total Hurkyl's Recall? |
| habilidad | ¿Qué habilidad tiene Benalish Hero? (Flying, Banding, Swampwalk...) |
| cual_fuerza / cual_resistencia | ¿Cuál de estas criaturas tiene resistencia 8? |
| cual_coste | ¿Cuál de estas cartas cuesta {3}{W}? (con simbolos de mana) |
| cual_habilidad | ¿Cuál de estas criaturas tiene Trample? / ¿...puede regenerarse? |

- **Cartas**: el repertorio de Shandalar (Unlimited, Fourth Edition, Arabian
  Nights, Antiquities y The Dark), sin tierras ni cartas astrales: 592 cartas,
  241 criaturas, con su rareza y su nivel de poder. Salen de los datos de Scryfall incluidos en s30
  (github.com/benprew/s30) con `npm run quiz:cartas`, que genera
  `functions/_lib/quiz/cartas.js`. Las habilidades se detectan solo cuando la
  carta las tiene ella misma (no cuando se las da a otra).
- **Nombres en ingles**: cartas y habilidades como vienen impresas en Old
  School; los enunciados, en castellano.
- **Escala de dificultad** (pedida tras la primera prueba, que resulto
  facil): por posicion, 1 Sencillo, del 2 al 5 Normal, 6 y 7 Dificil, 8 Muy
  dificil y 9 y 10 Legendario. Cuanto mas alto el nivel, mas oscura es la carta:
  `oscuridad()` pesa sobre todo el nivel de poder de la carta en Old School
  93/94 (`card_tiers.toml` de s30: s, a, b, c, d; f = casi no se juega), y
  despues la coleccion y la rareza. Los legendarios salen siempre de cartas d o
  f. Arriba las opciones tampoco dan pistas: los numeros son cuatro seguidos,
  los costes son del mismo color y mismo coste total, y en «cual de estas»
  todas las cartas son igual de oscuras (sin una conocida que descartar). El
  movil muestra la dificultad de cada enigma y los legendarios con aura roja.
- **Sin respuestas discutibles**: las criaturas cuya fuerza o resistencia
  cambia sola (Kird Ape, Sedge Troll, Giant Tortoise...) no entran en enigmas
  de fuerza o resistencia, y una habilidad que la carta solo menciona (la da a
  otras, la gana a ratos: Zombie Master, Goblin Balloon Brigade) nunca es
  opcion falsa. `node scripts/verificar-cartas-quiz.mjs` compara las 592
  cartas con los datos actuales de Scryfall (coste, fuerza, resistencia,
  habilidades y estas marcas); la ultima comprobacion no dio ninguna
  diferencia.
- **Las cuatro opciones a la vista**: en la primera prueba real parecio que un
  enigma no tenia respuesta correcta, pero la correcta era la cuarta opcion y
  quedaba por debajo de la pantalla del movil. La pantalla del enigma es ahora
  compacta (ilustracion mas baja, numeros en 2x2) y, si aun asi algo queda
  tapado, avisa con «Hay más opciones abajo».
- **Generacion** (`functions/_lib/quiz/enigmas.js`, puro): ninguna carta se
  repite, ningun tipo de enigma sale mas de dos veces, las respuestas de
  habilidad no se concentran en Flying, el nombre de la carta nunca delata la
  respuesta y los distractores se parecen al objetivo. Con la misma semilla
  sale el mismo quiz; la semilla queda en la auditoria. Las pruebas vuelven a
  corregir 4.000 enigmas contra los datos de las cartas.
- **Intento** (`functions/_lib/quiz/quiz-db.js`): al empezar se guardan los 10
  enigmas con sus opciones ordenadas; cada respuesta se guarda al momento, en
  orden y sin vuelta atras; el movil nunca recibe la correcta ni si ha
  acertado hasta el final; el servidor corrige y cronometra con milisegundos
  (de aceptar a la ultima respuesta). Un intento por jugador.
- **Personaje**: al terminar, nivel segun la escala del evento y un personaje
  de ese nivel, elegido con aleatoriedad criptografica reproducible
  (`semilla_asignacion`). Si el evento no tiene personajes se crean los de la
  escala del encargo con su ilustracion (`functions/_lib/quiz/personajes.js`).
- **Jugador**: tarjeta «Los enigmas del sabio» en su pagina y pantalla completa
  con pergamino, gemas de progreso, reloj de arena y repaso final con
  «¡Correcto!» / «Incorrecto». Recreada con CSS propio: no usa imagenes del
  juego original. Ilustraciones de Scryfall con su artista.
- **Mesa de control**, pestana Quiz: abrir o cerrar, resultados ordenados por
  aciertos y tiempo, «Reabrir» (anula el intento, queda auditado y el jugador
  lo repite con enigmas nuevos), niveles con sus personajes y 10 enigmas de
  ejemplo con solucion.
- **Fuentes**: Planewalker y Planewalker Dings (simbolos de mana), de Pixel
  Sagas, freeware no comercial que permite incrustarlas en webs
  (`public/evento-assets/fuentes/`, con su licencia).
- Sin migracion: usa las tablas del quiz de la 001 (la carta y la ilustracion
  de cada enigma van en `evt_preguntas.fuente`).

## 14. Cronica del quiz y retratos de Shandalar

Pedido: al terminar el cuestionario, un resultado con texto epico que se
publique en el grupo del evento, y el retrato generado con IA a partir de la
foto del jugador y de su resultado, enviado tambien al grupo.

### Cronica

- `functions/_lib/quiz/cronica.js` (puro): tres variantes por nivel de la
  escala, con el nombre del jugador, sus aciertos, su tiempo y su criatura
  con epiteto («Serra Angel, que vuela, golpea y sigue en guardia»).
  Determinista por intento, sin adjetivos con genero referidos al jugador y
  sin modelos generativos. Las de pleno solo salen con todos los aciertos.
- El jugador la lee en el pergamino del resultado. En el grupo sale con la
  plantilla `quiz_resultado` («Crónica de Shandalar · nivel» y la cronica),
  clave `quiz-result:<intento>` (una vez por intento). Se apaga en la pestana
  WhatsApp («Cronica del quiz»).

### Retratos

Flujo: terminar el quiz (o subir la foto despues) → se pide el retrato →
el generador del portatil lo reclama → ComfyUI lo pinta → se sube → el jugador
lo ve en su movil → si acepto compartirlo, sale al grupo como imagen.

- **Datos, sin migracion**: se reutilizan las tablas del photocall de la 001.
  Cada retrato es una sesion `recreate_art` (id determinista
  `retrato:<jugador>:<foto>:<personaje>`, asi pedirlo dos veces no duplica),
  su cara (el jugador), una `evt_imagenes_generadas` y un trabajo
  `generar_retrato` en `evt_trabajos` (clave `retrato:<imagen>`). La imagen
  va privada en `evt_medios`. Un retrato nuevo cancela lo pendiente del
  anterior.
- **Consentimientos**: la foto sigue exigiendo `consiente_foto` (el texto dice
  ahora que tambien sirve para el retrato con IA). Publicarlo en el grupo es
  otro consentimiento, opcional y sin marcar: `consiente_whatsapp` (la columna
  existia y no se usaba). El jugador lo cambia en su pagina; retirarlo cancela
  lo que no haya salido. Borrar la foto borra los retratos, cancela sus
  trabajos y sus mensajes pendientes, y retira los dos consentimientos.
- **Generador** (`agente-retratos/agente.py`, ver su LEEME): Python del venv
  de ComfyUI, sin dependencias nuevas. Se vincula con su propio codigo
  (`generador_token_hash`, independiente del de la extension) desde la
  pestana Retratos. API: `/api/evento/generador/latido`,
  `/trabajos/reclamar` (atomico, con plazo de 10 minutos que el generador
  renueva), `/trabajos/:id/foto` (solo mientras el trabajo es suyo),
  `/trabajos/:id/resultado` (JPEG de 256 a 2048 px, maximo 1,5 MB, sin EXIF;
  informe en `X-Informe`, del que solo se guardan campos conocidos) y
  `/trabajos/:id/fallo` (reintentable: vuelve a la cola a 1, 3 y 10 minutos;
  si no, fallido con motivo).
- **Modelo**: FLUX.2 [klein] 4B destilado (Apache 2.0), edicion con dos
  referencias (foto = imagen 1, ilustracion de la carta = imagen 2), flujo de
  la plantilla oficial de ComfyUI 0.24 desplegado en `flujo_retrato()`,
  1024x1024 en 4 pasos. El servidor decide el prompt
  (`functions/_lib/retratos/prompts.js`, descripcion por criatura, que
  `evt_personajes.prompt` puede sustituir), la semilla (estable por imagen) y
  el tamano; el generador solo rellena el flujo. `--simulado` hace un montaje
  con Pillow para probar la cadena sin modelos.
- **Probado de verdad (2026-09-16)**: modelos instalados y los 17 personajes
  pintados con una foto real en la RTX 5090: **unos 11 s por retrato** (el
  primero, con la carga del modelo, 12 s) y entre 120 y 240 KB por JPEG. Lo
  aprendido, ya aplicado en las descripciones: hay que **describir lo que hay
  en la ilustracion** y pedir "transformar" a la persona en eso. Con una escena
  inventada ("a dark djinn in a desert palace") el modelo se olvidaba de la
  carta, y ademas "dark" le oscurecia la piel a la persona. Con la version
  actual recrea la carta (composicion, color, estilo y hasta el hombrecillo en
  la mano de Juzam) conservando cara, pelo, barba y gafas. Dos casos hubo que
  afinarlos: el Hypnotic Specter salia con el yelmo cerrado (ahora lo lleva
  bajo el brazo) y el Lord of the Pit no se transformaba (ahora se pide la piel
  carmesi y los cuernos). Si la carta no tiene a nadie con cara (Ornithopter,
  Grizzly Bears, Shivan Dragon), el jugador entra en la escena como piloto,
  junto al oso o montando el dragon.
- **WhatsApp con imagen**: `evt_outbox.medio_id` y pie de foto con la
  plantilla `retrato` («Retrato de Shandalar: Ana como Serra Angel»), clave
  `portrait:<imagen>`. Solo se entrega a una extension que declara
  `capacidades: ["imagen"]` (0.2.0): una antigua mandaria el pie sin la
  imagen. La extension descarga la imagen del mensaje reclamado
  (`/api/evento/agente/outbox/:id/imagen`) antes de tocar WhatsApp, la pega en
  el chat (o la suelta sobre la conversacion), escribe el pie en el editor de
  imagen, lo verifica y pulsa su enviar; ante cualquier duda cierra el editor
  sin enviar. Probado contra el WhatsApp falso (`prueba-dom.html`, 41/41);
  **falta probarlo en el WhatsApp Web real**, que puede tener otro DOM.
- **Mesa de control**, pestana Retratos: estado del generador y de ComfyUI
  (modelos que faltan), vincular, pintar al terminar el quiz si/no, publicar
  en el grupo si/no, revisar antes de publicar, «Pedir los que falten» y una
  ficha por jugador con el retrato, su estado, el motivo si fallo,
  «Regenerar» y «Enviar al grupo».
- Pruebas: `tests/quiz/cronica.test.js`, `tests/retratos/prompts.test.js`,
  `tests/extension/nucleo.test.js` (imagenes) y `tests/e2e/retratos.mjs`
  (85 comprobaciones contra el servidor aislado).

## 15. Fotos de los mazos y galeria de la web

Pedido: que cada jugador pueda subir desde su pagina fotos de su mazo y que,
una vez terminado el evento, pasen a la galeria del evento en la web del club.

- **Jugador**: tarjeta «Fotos de tu mazo» en su pagina. Hasta 4 fotos, con un
  pie opcional (el nombre del mazo). Subir exige marcar en ese momento que
  acepta que se publique en la galeria de la web, con su alias (o su nombre)
  en el pie. La camara se abre con la trasera. La foto pasa por el mismo
  canvas que la del photocall (1280 px, sin EXIF). Puede borrar las suyas
  mientras no esten publicadas; despues, solo la organizacion desde el panel
  de la web.
- **Datos**: migracion `004_fotos_mazo.sql` (tabla `evt_fotos_mazo`, aditiva).
  Las imagenes van privadas en `evt_medios`. Estados: `pendiente`, `oculta`
  (la mesa de control no quiere publicarla) y `publicada` (con su `photo_id`
  de la web).
- **Mesa de control**, pestana Mazos: todas las fotos con su jugador,
  «Ocultar» / «Volver a mostrar», y «Pasar a la galeria de la web», que solo
  se activa con el evento `finalizado` (o `archivado`). La primera vez crea en
  la web la galeria «Mazos · <evento>» (publicada) y guarda su id en
  `evt_ajustes.galeria_mazos`; las fotos que se suban despues van a la misma.
  Si alguien borra esa galeria en el panel de la web, la siguiente
  publicacion crea otra.
- **Publicacion**: por lotes de 10 que el panel repite hasta acabar. Cada foto
  se copia a `media` en SQL (`INSERT ... SELECT`, los bytes no pasan por el
  Worker) y se anade a `photos` con url `/media-db/<id>`, en una transaccion
  que exige que siga pendiente: pulsar dos veces no duplica nada. Las tablas
  de la web solo reciben filas nuevas.
- Verificado en `tests/e2e/fotos-mazo.mjs`: 33 de 33.


## 16. Notificaciones push a los jugadores

Pedido: avisar a cada jugador en el movil, a traves de su pagina personal
(`/evento/#t=...`), sin depender de que mire el grupo de WhatsApp.

- **Jugador**: la primera vez que entra con su enlace ve una tarjeta «Activa
  las notificaciones» con un boton (el permiso solo se puede pedir desde un
  toque: Safari lo exige). «Ahora no» no vuelve a preguntar. Con el permiso
  concedido, cada visita renueva la suscripcion en silencio, con el idioma de
  `localStorage["oraculo.idioma"]` (es, en o da). Todo el codigo de cliente
  esta en `public/evento-assets/notificaciones.js` y el service worker en
  `public/evento/sw.js` (alcance `/evento/`, solo notificaciones).
- **iPhone / iPad**: solo funcionan con iOS 16.4 o posterior y con la web
  **anadida a la pantalla de inicio** (Safari: Compartir, «Anadir a pantalla
  de inicio»), abriendola desde ese icono. La tarjeta lo explica. Como la app
  de la pantalla de inicio no comparte almacenamiento con Safari, en ese caso
  la pagina deja el token en la URL para que el icono abra ya identificado
  (con `manifest.webmanifest`). No verificado aun en un iPhone real.
- **Que se envia solo** (en el idioma de cada uno; en los mismos momentos que
  la cola de WhatsApp, pero sin depender de que WhatsApp este activo):
  - al publicar los emparejamientos, a cada jugador **su mesa y su rival**
    («Ronda 2 · Mesa 5 contra Bea») o su bye;
  - al arrancar el reloj, a los que juegan, con su mesa y los minutos;
  - los avisos de tiempo (cada 10 minutos, minuto a minuto al final y fin de
    tiempo, con los ajustes de la pestana WhatsApp) a los que siguen jugando.
    Los programa el latido de la extension de WhatsApp, asi que solo salen con
    la extension abierta; `evt_push_avisos` evita repetirlos;
  - al terminar el torneo, su puesto final (o la enhorabuena al campeon).
- **Mesa de control**, pestana Notificaciones: cuantos jugadores las tienen
  activadas y quienes, un interruptor para apagar los avisos automaticos
  (`evt_ajustes.push_automaticas`) y un aviso libre a todos.
- **Servidor**: `functions/_lib/evento/push.js` implementa Web Push solo con
  WebCrypto (VAPID RFC 8292 + cifrado aes128gcm RFC 8291), y
  `functions/_lib/evento/notificaciones.js` los textos, las suscripciones y
  los disparadores. Se envia en segundo plano (`waitUntil`) y un fallo nunca
  toca el torneo. Un 404/410 del servicio push borra la suscripcion; otros
  fallos se anotan (`fallos`, `ultimo_error`). Solo se admiten endpoints de
  los servicios push de los navegadores (Google, Mozilla, Apple, Microsoft).
- **Limite**: el plan gratuito de Workers admite 50 `fetch()` por peticion;
  cada envio manda como mucho 45 notificaciones (primero la mas reciente de
  cada jugador). Con ~35 jugadores sobra.
- **Datos**: migracion `007_notificaciones.sql` (tablas
  `evt_push_suscripciones` y `evt_push_avisos`, aditiva).

### Claves VAPID

Sin claves no se envia nada y la web funciona igual (la tarjeta no aparece y
la pestana lo avisa). Se generan una sola vez: cambiarlas obliga a todos los
jugadores a volver a activar las notificaciones.

```bash
node scripts/generar-vapid.mjs      # imprime VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY (base64url)
npx wrangler pages secret put VAPID_PUBLIC_KEY --project-name oraculo-del-norte
npx wrangler pages secret put VAPID_PRIVATE_KEY --project-name oraculo-del-norte
npx wrangler pages secret put VAPID_SUBJECT --project-name oraculo-del-norte   # opcional (mailto: o https:)
npm run evt:db:remote               # incluye la 007
```

La publica es el punto P-256 sin comprimir (65 bytes) y la privada el escalar
`d` (32 bytes), ambas en base64url. `VAPID_SUBJECT` por defecto es
`https://oraculo-del-norte.pages.dev`. En local, las dos lineas en `.dev.vars`.
Los secretos se aplican en el siguiente despliegue.

### Pruebas

- `tests/evento/push.test.js`: el cifrado reproduce el vector de la RFC 8291
  (apendice A), el JWT VAPID se verifica con la clave publica, la peticion
  lleva las cabeceras correctas y los textos existen en los tres idiomas.
- `tests/e2e/notificaciones.mjs` (`npm run evt:notificaciones`): levanta un
  servicio push falso en 127.0.0.1, suscribe a cuatro jugadores con claves de
  navegador propias y descifra lo que llega. Verificado: 35 de 35.

```bash
npx wrangler d1 execute oraculo-db --local --persist-to .wrangler/estado-push --file=schema.sql   # y 001 a 007
npx wrangler pages dev public --port 8799 --persist-to .wrangler/estado-push
npm run evt:notificaciones
```
