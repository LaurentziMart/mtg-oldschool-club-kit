---
nombre: share-necesita-el-gesto-del-usuario
descripcion: navigator.share tiene que salir del propio toque: preparar antes, mandar despues
tipo: incidencia
fecha: 2026-12-20
---

`navigator.share` solo funciona dentro del gesto de la persona. Descargar las
imagenes y llamar despues falla en iOS, porque el permiso del toque ya ha
caducado.

**Por que:** los navegadores lo exigen para que ninguna web abra la hoja de
compartir por su cuenta.

**Como aplicarlo:** dos toques. El primero descarga y deja el lote listo; el
segundo llama a `share` sin nada asincrono por medio. Y con varias imagenes **no
se manda `text`**: hay apps que entonces se quedan solo con el texto y tiran las
fotos; el pie va en el nombre de cada fichero.
