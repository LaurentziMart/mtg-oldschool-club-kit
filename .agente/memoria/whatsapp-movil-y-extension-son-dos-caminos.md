---
nombre: whatsapp-movil-y-extension-son-dos-caminos
descripcion: Compartir desde el movil no pasa por la cola ni por la extension de WhatsApp Web
tipo: decision
fecha: 2026-12-20
---

Hay dos formas de que algo llegue al grupo de WhatsApp, y son independientes:

1. **La cola** (`evt_outbox`) + la extension de Chrome, que escribe en WhatsApp
   Web desde un portatil. Automatica, pero necesita ese portatil encendido y
   con la sesion abierta.
2. **Los botones «Compartir»** de la mesa de control, que usan la hoja de
   compartir del propio telefono. Manual, pero funciona desde el movil y **sin
   la cola**: va igual con `whatsapp_activo` apagado.

**Por que:** quien lleva la mesa de control suele llevarla desde el telefono,
y ahi la extension no existe.

**Como aplicarlo:** si el organizador dice que «no sale nada al grupo», lo
primero es saber **cual de los dos** esta usando. Ver
[[chrome-no-pasa-de-diez-ficheros]].
