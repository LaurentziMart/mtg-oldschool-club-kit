# Memoria

Índice de lo aprendido en este proyecto. **Léelo entero al empezar** y abre
solo los recuerdos que te hagan falta. Cómo funciona y cómo se escribe:
[LEEME.md](LEEME.md).

## Decisiones — por qué el proyecto es así

- [claves-que-no-se-cambian](memoria/claves-que-no-se-cambian.md) — EVENTO_PIN_PEPPER y las claves VAPID no se cambian nunca una vez publicada la web
- [copia-antes-de-migrar](memoria/copia-antes-de-migrar.md) — Copia de la base de produccion antes de cualquier migracion o cambio de datos
- [migraciones-solo-aditivas](memoria/migraciones-solo-aditivas.md) — Las migraciones solo anaden: nunca DROP, ni ALTER que borre, ni renombrar
- [nunca-publicar-sin-permiso](memoria/nunca-publicar-sin-permiso.md) — Publicar y tocar datos de produccion solo si una persona lo pide en ese momento
- [whatsapp-movil-y-extension-son-dos-caminos](memoria/whatsapp-movil-y-extension-son-dos-caminos.md) — Compartir desde el movil no pasa por la cola ni por la extension de WhatsApp Web

## Incidencias — lo que ya falló una vez

- [avisos-solo-al-publicar-la-ronda](memoria/avisos-solo-al-publicar-la-ronda.md) — Los avisos salen al PUBLICAR la ronda, no al generar la propuesta
- [chrome-no-pasa-de-diez-ficheros](memoria/chrome-no-pasa-de-diez-ficheros.md) — Chrome en Android revienta con «Permission denied» si compartes mas de diez imagenes
- [fotos-de-iphone-traen-exif](memoria/fotos-de-iphone-traen-exif.md) — Safari escribe Exif al exportar: rechazar fotos con metadatos dejaba fuera a todos los iPhone
- [limite-cpu-plan-gratuito](memoria/limite-cpu-plan-gratuito.md) — Cloudflare da 10 ms de CPU por peticion: nada de una consulta por jugador
- [resultado-sin-confirmacion-del-rival](memoria/resultado-sin-confirmacion-del-rival.md) — El resultado que manda un jugador vale al momento: pedir que el rival confirme no funciono
- [retratos-una-sola-cara-y-ocho-pasos](memoria/retratos-una-sola-cara-y-ocho-pasos.md) — Los retratos salian deformes por describir dos personajes y pintar con 4 pasos
- [share-necesita-el-gesto-del-usuario](memoria/share-necesita-el-gesto-del-usuario.md) — navigator.share tiene que salir del propio toque: preparar antes, mandar despues
