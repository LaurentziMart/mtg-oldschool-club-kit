---
nombre: nunca-publicar-sin-permiso
descripcion: Publicar y tocar datos de produccion solo si una persona lo pide en ese momento
tipo: decision
fecha: 2026-12-20
---

Publicar la web (`npm run deploy`) y cambiar o borrar datos en la base de
produccion (`--remote`) solo se hacen cuando una persona lo pide **en esa
conversacion**. Consultar con `SELECT` si se puede sin preguntar.

**Por que:** detras de esa web hay un club con contenido real y, durante un
torneo, con gente jugando. Un despliegue a destiempo deja la mesa de control
recargandose en mitad de una ronda.

**Como aplicarlo:** termina el trabajo, pasa las pruebas, haz el commit y
entonces ofrece publicar. Antes de cualquier migracion o cambio de datos en
produccion, copia de seguridad: ver [[copia-antes-de-migrar]].
