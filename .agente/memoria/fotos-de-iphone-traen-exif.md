---
nombre: fotos-de-iphone-traen-exif
descripcion: Safari escribe Exif al exportar: rechazar fotos con metadatos dejaba fuera a todos los iPhone
tipo: incidencia
fecha: 2026-12-20
---

Para no publicar la localizacion de nadie, las fotos con metadatos Exif se
rechazaban. Resultado: **ningun iPhone podia subir foto**, porque el Safari del
movil escribe un Exif propio al exportar la imagen.

Ahora el servidor **se los quita** (`limpiarJpeg` en
`functions/_lib/evento/imagen.js`) y devuelve los bytes limpios.

**Por que:** la intencion era buena, pero validar rechazando dejaba fuera a
media sala. Limpiar consigue lo mismo sin excluir a nadie.

**Como aplicarlo:** nunca rechaces una foto por sus metadatos. Quitalos.
