# 1. Instalar la web en vuestra cuenta de Cloudflare

Tiempo: unos 30 minutos la primera vez. Todo se hace desde una terminal (en Windows, PowerShell o «Git Bash») abierta en la carpeta del repositorio.

> Con un asistente de IA: abridlo en esta carpeta y decidle «sigue docs/1-INSTALAR.md conmigo». Los pasos que piden iniciar sesión o escribir una contraseña los tenéis que hacer vosotros.

## 0. Qué hace falta

- **Node.js 22+**: `node --version` debe decir v22 o más.
- **Git**: `git --version`.
- **Cuenta de Cloudflare** (gratis): [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).

## 1. Descargar las dependencias

```bash
npm install
```

## 2. Poner el nombre de vuestra asociación

Editad `personalizar.json`:

```json
{
  "nombre_completo": "Club Dragón de Bilbao",
  "nombre_corto": "Club Dragón",
  "proyecto_cloudflare": "club-dragon",
  "email_contacto": "hola@clubdragon.org"
}
```

- `proyecto_cloudflare` será la dirección: `https://club-dragon.pages.dev`. Solo minúsculas, números y guiones, y tiene que estar libre en Cloudflare (si está cogido, el paso 5 lo dirá: elegid otro y repetid este paso).

Y aplicadlo a todo el código:

```bash
npm run personalizar
```

Después id a [2-CAMBIAR-TEXTOS.md](2-CAMBIAR-TEXTOS.md) para los textos de la portada; se puede hacer ahora o más tarde.

## 3. Entrar en Cloudflare desde la terminal

```bash
npx wrangler login
```

Se abre el navegador: aceptad. A partir de aquí los comandos actúan en vuestra cuenta.

## 4. Crear la base de datos

```bash
npx wrangler d1 create oraculo-db
```

La respuesta trae una línea `database_id = "…"`. Copiad ese valor en `wrangler.toml`, sustituyendo `PEGA_AQUI_EL_DATABASE_ID`.

Cread las tablas (la web y la plataforma de torneos):

```bash
npm run db:remote
npm run evt:db:remote
```

`schema.sql` crea también unos eventos, una galería y una entrada de ejemplo; se borran desde el panel.

## 5. Crear el proyecto de la web

```bash
npx wrangler pages project create oraculo-del-norte --production-branch production
```

(Con el nombre de `proyecto_cloudflare`; si habéis ejecutado `npm run personalizar`, en esta documentación ya aparece el vuestro.)

## 6. Guardar las contraseñas y claves (secretos)

Son tres obligatorias. Cada comando pide el valor; escribidlo y pulsad Enter.

```bash
npx wrangler pages secret put ADMIN_PASSWORD --project-name oraculo-del-norte
npx wrangler pages secret put SESSION_SECRET --project-name oraculo-del-norte
npx wrangler pages secret put EVENTO_PIN_PEPPER --project-name oraculo-del-norte
```

| Secreto | Qué poner |
| --- | --- |
| `ADMIN_PASSWORD` | La contraseña para entrar a los paneles (usuario: `admin`). Larga y que no uséis en otro sitio |
| `SESSION_SECRET` | Una cadena larga aleatoria. Generadla con `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"` |
| `EVENTO_PIN_PEPPER` | Otra cadena aleatoria, generada igual. **No la cambiéis nunca** después: invalidaría los PIN de los jugadores |

Guardad una copia de los tres en un gestor de contraseñas.

**Notificaciones en el móvil de los jugadores** (opcional, recomendado):

```bash
npm run vapid:subir
```

Genera las claves, las sube y deja una copia en `copias-seguridad/` (guardadla: si se pierden, todos los jugadores tienen que volver a activar las notificaciones).

## 7. Publicar

```bash
npm run deploy
```

Al terminar da la dirección. Entrad en:

- `https://oraculo-del-norte.pages.dev` → la web.
- `https://oraculo-del-norte.pages.dev/admin/` → panel (usuario `admin`, la contraseña del paso 6).
- `https://oraculo-del-norte.pages.dev/admin/evento/` → mesa de control de torneos.

Los secretos se aplican en cada despliegue: si cambiáis uno, volved a ejecutar `npm run deploy`.

## 8. (Opcional) Dominio propio

Panel de Cloudflare → Workers & Pages → el proyecto → **Custom domains** → *Set up a domain*. Si el dominio ya está en Cloudflare es automático; si no, os dirá qué registro DNS crear.

## 9. (Opcional) Imágenes en R2

Sin hacer nada, las imágenes que se suben desde el panel se guardan en la base de datos (vale para una asociación normal). Para muchas fotos, activad R2 (pide añadir tarjeta a la cuenta, gratis hasta 10 GB): `npx wrangler r2 bucket create oraculo-media`, descomentad las tres líneas `[[r2_buckets]]` de `wrangler.toml` y `npm run deploy`.

## Probar en vuestro ordenador (opcional)

Para ver cambios antes de publicarlos:

1. Cread un fichero `.dev.vars` en la raíz (no se sube a git):

   ```
   ADMIN_PASSWORD=una-contraseña-de-prueba
   SESSION_SECRET=cualquier-cadena-larga
   EVENTO_PIN_PEPPER=otra-cadena-larga
   ```

2. Base de datos local y servidor:

   ```bash
   npm run db:local
   npm run evt:db:local
   npm run dev
   ```

3. Abrid `http://127.0.0.1:8788`. Lo que hagáis aquí no toca la web real.

Para probar con los móviles de la misma Wi‑Fi: `npm run dev:lan`.
