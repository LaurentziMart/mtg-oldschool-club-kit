# Seguridad

## Avisar de un fallo

Si encuentras algo que expone datos o deja entrar a quien no debe, **no abras
una incidencia pública**. Usa el aviso privado de GitHub (*Security* →
*Report a vulnerability*) o escribe a laurentzimartinez@gmail.com.

Te contestaremos. Esto lo mantiene gente en su tiempo libre, así que no
prometemos plazos, pero un fallo que exponga datos de jugadores va primero
que cualquier otra cosa.

## Lo que ya hace el proyecto

- **Ningún secreto en el código.** Van en el `.env` (que no se sube) y como
  secretos cifrados en Cloudflare. `npm run bootstrap` los genera; nunca los
  imprime por pantalla y los sube a Cloudflare por la entrada estándar, para
  que no queden en el historial de la terminal.
- **Los PIN de los jugadores se guardan cifrados** con PBKDF2 y un *pepper*
  propio de cada instalación.
- **Las sesiones van firmadas** y las cookies son `HttpOnly` y `Secure`.
- **Las fotos se limpian de metadatos Exif** al subirlas, para no publicar
  dónde se hizo la foto.
- Las comprobaciones de PIN usan comparación de tiempo constante.

## Si montas esto en tu club

Tres cosas que importan de verdad:

1. **Una contraseña larga y solo para esto** en `ADMIN_PASSWORD`. Es la llave
   de todo el panel.
2. **No cambies nunca `EVENTO_PIN_PEPPER` ni las claves VAPID** una vez
   publicada la web: dejarías fuera a todos los jugadores.
3. **Si una contraseña acaba en un commit, cámbiala.** Borrarla del fichero no
   la quita del historial de git, y en un repositorio público eso lo ve
   cualquiera.
