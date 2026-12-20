---
nombre: chrome-no-pasa-de-diez-ficheros
descripcion: Chrome en Android revienta con «Permission denied» si compartes mas de diez imagenes
tipo: incidencia
fecha: 2026-12-20
---

`navigator.share` con mas de **diez ficheros** falla en Chrome para Android con
*Failed to execute 'share' on 'Navigator': Permission denied*. No falta ningun
permiso: es lo que suelta cuando la hoja de compartir no acepta el lote. Hay
ademas topes de tamano que no estan publicados.

**Por que:** el mensaje de error no dice nada de limites, asi que se pierde
tiempo buscando un permiso que no existe.

**Como aplicarlo:** las tandas son de diez. Antes de mandar se pregunta con
`canShare({files})` usando los ficheros **de verdad**, no uno de muestra; y si
aun asi los rechaza, se baja el tope a la mitad y se reintenta. La cola solo se
descuenta cuando la tanda sale, para no dar por enviado lo que no salio.
