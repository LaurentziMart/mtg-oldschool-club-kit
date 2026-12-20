# 5. Mantenimiento

## Publicar un cambio

```bash
npm test          # comprobar que no se ha roto nada
npm run deploy    # publicar en la web principal
git add -A && git commit -m "Qué he cambiado"   # guardar el cambio en el historial
```

Para probar antes en una dirección aparte (`https://pruebas.<proyecto>.pages.dev`):

```bash
npm run deploy:pruebas
```

Ojo: la versión de pruebas **usa la misma base de datos** que la principal. Sirve para ver diseño y textos, no para hacer torneos de prueba (para eso, el servidor local de [1-INSTALAR.md](1-INSTALAR.md)).

## Volver atrás

Panel de Cloudflare → Workers & Pages → el proyecto → **Deployments** → en una versión anterior, **Rollback**. Deshace el código, no los datos.

En el código: `git log` para ver los cambios y `git revert <id>` para deshacer uno.

## Copias de seguridad de la base de datos

```bash
npm run copia
```

Deja `copias-seguridad/prod-<fecha>.sql`. Hacedla:

- antes de cada evento grande;
- antes de aplicar una migración;
- antes de cualquier cambio de datos a mano.

Guardad las copias fuera del ordenador también (contienen nombres, emails y teléfonos: en un sitio privado).

Cloudflare guarda además los últimos 7 días automáticamente (30 en el plan de pago) («Time Travel»): `npx wrangler d1 time-travel info oraculo-db`.

## Migraciones (cambios en las tablas)

Las tablas nuevas van en `migrations/NNN_nombre.sql`, siempre **aditivas** (crear tablas o índices, nunca borrar ni renombrar) y con `IF NOT EXISTS`. Para aplicarlas:

1. `npm run copia`
2. Añadid el fichero nuevo a los scripts `evt:db:local` y `evt:db:remote` de `package.json`.
3. `npm run evt:db:local` y probad en local.
4. `npm run evt:db:remote` (aplica todas; las que ya estaban no cambian nada).
5. `npm run deploy`.

## Secretos

Ver: `npx wrangler pages secret list --project-name oraculo-del-norte`. Cambiar uno: `npx wrangler pages secret put NOMBRE --project-name oraculo-del-norte` y después `npm run deploy`.

- **`ADMIN_PASSWORD`**: se puede cambiar cuando queráis.
- **`SESSION_SECRET`**: cambiarlo cierra la sesión de todos los organizadores.
- **`EVENTO_PIN_PEPPER`**: **no se cambia nunca**.
- **`VAPID_*`**: cambiarlas obliga a todos los jugadores a reactivar las notificaciones.

## Límites del plan gratuito

| Recurso | Límite gratis | Uso real |
| --- | --- | --- |
| Peticiones a la API | 100.000 al día | Un torneo de 40 jugadores y 10 horas: unas 20.000 |
| Filas leídas de la base | 5 millones al día | Ese mismo torneo: menos de 1 millón (gracias a la clasificación cacheada) |
| Base de datos D1 | 500 MB por base | Con fotos de 35 jugadores y varios eventos, unos 30 MB |
| Despliegues | 500 al mes | |

Al pasar un límite, la web deja de responder hasta la 01:00 (hora de España). Todo el detalle, y qué hace el código para no llegar, en **[LIMITES-Y-RENDIMIENTO.md](LIMITES-Y-RENDIMIENTO.md)**. Para un torneo grande, la red de seguridad es el plan de pago de Workers (5 $/mes), que se puede activar solo ese mes.

## Problemas habituales

| Síntoma | Causa y solución |
| --- | --- |
| No puedo entrar al panel | Contraseña: la de `ADMIN_PASSWORD`, usuario `admin`. Si la habéis cambiado, hay que desplegar |
| «Falta el secreto EVENTO_PIN_PEPPER» | No se configuró (instalación, paso 6) o no se desplegó después |
| Un jugador no ve otro de sus eventos en el menú | Se reconoce por el mismo email o teléfono. Revisad en su ficha (Editar) que coincidan en los dos eventos. Un teléfono puesto desde el listado público no cuenta hasta que la organización lo guarda |
| No llegan las notificaciones | Faltan las claves VAPID (`npm run vapid:subir` y desplegar), o el jugador no las activó. En iPhone solo funcionan con la página añadida a la pantalla de inicio |
| Los retratos no salen | Pestaña Retratos: ¿generador conectado? Si no, abrid `agente-retratos\arrancar.bat` en el PC de la GPU |
| `wrangler` pide iniciar sesión | `npx wrangler login` |
| `npm run deploy` dice que el proyecto no existe | El nombre de `--project-name` en `package.json` no coincide con el de Cloudflare: ejecutad `npm run personalizar` con el nombre correcto |
