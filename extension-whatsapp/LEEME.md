# Publicador de WhatsApp del Oráculo del Norte

Extensión de Chrome que publica en el grupo del club los resultados, emparejamientos y avisos del torneo **desde tu propia sesión de WhatsApp Web**.

## Qué hace y qué no

- **No** crea un dispositivo vinculado nuevo ni usa un navegador automatizado: escribe en tu WhatsApp Web como lo harías tú.
- **Solo publica con el grupo abierto** y cuyo nombre coincida al carácter con el configurado. Con otro chat abierto, no escribe nada.
- **No pisa lo que estés escribiendo**: si la caja de texto tiene algo, espera.
- **Como mucho una vez**: si no puede confirmar que un mensaje salió, lo marca como *incierto* y **no lo reintenta solo**. Lo revisas tú en la mesa de control.
- Pausa entre mensajes (5 s por defecto, nunca menos de 3) y tope por hora.
- Nunca lee ni guarda tus conversaciones.
- **Imágenes** (desde la 0.2.0): los retratos de Shandalar salen como imagen con su pie de foto. La extensión pega la imagen en el chat (si WhatsApp no reacciona, la suelta sobre la conversación), escribe el pie en el editor de imagen de WhatsApp, comprueba que ha quedado tal cual y pulsa su botón de enviar. Ante cualquier duda cierra el editor sin enviar nada. Una extensión anterior a la 0.2.0 no recibe los mensajes con imagen: esperan en la cola hasta que la actualices.

**Riesgo, dicho claro:** automatizar WhatsApp Web no está autorizado oficialmente por WhatsApp. Esta forma (tu sesión, tu navegador, pocos mensajes, espaciados y a tu propio grupo) es la de menor riesgo, pero no es riesgo cero. Si en algún momento prefieres no usarla, cada mensaje de la cola tiene **Copiar** y **Compartir** en la mesa de control para enviarlo a mano.

## Instalar

En un portátil nuevo, descárgala desde la mesa de control: pestaña **WhatsApp** → **Instalar la extensión en otro portátil** → **Descargar**. Descomprime el ZIP y guarda la carpeta `oraculo-whatsapp` en un sitio fijo (por ejemplo, Documentos): Chrome la usa desde ahí.

1. Abre `chrome://extensions`.
2. Activa **Modo de desarrollador** (arriba a la derecha).
3. **Cargar descomprimida** → elige la carpeta `oraculo-whatsapp` (o `extension-whatsapp` si trabajas con el repositorio).
4. Fija la extensión en la barra (icono del puzle → chincheta).

Si WhatsApp Web ya estaba abierto, **recarga su pestaña** para que la extensión pueda actuar en ella.

## Actualizar

Descarga el ZIP nuevo, copia sus ficheros **dentro de la misma carpeta** (sustituyendo los antiguos), pulsa el botón de recargar de la extensión en `chrome://extensions` y recarga WhatsApp Web. Si la cargas desde otra carpeta, Chrome la trata como una extensión distinta y hay que volver a vincularla.

## Vincular con la web del club

1. Mesa de control → pestaña **WhatsApp** → **Vincular extensión**.
2. Abre la extensión y pega la **web del club** y el **código de vinculación**.
3. Escribe el **nombre exacto del grupo**, tal cual aparece arriba del chat.
4. **Guardar**. Chrome te pedirá permiso para conectar con la web del club: acéptalo. Es el único sitio al que se conecta, además de WhatsApp Web.
5. **Probar (no envía)**: comprueba la conexión, el código y lo que ve en WhatsApp Web, sin mandar nada.

El código se guarda solo en este Chrome (no se sincroniza). Generar uno nuevo en la mesa de control invalida el anterior.

## Primera prueba recomendada

Antes de usarla en el grupo del club:

1. Crea un **grupo de prueba** con alguien de confianza.
2. En la extensión, pon ese grupo y el modo **«Lo preparo y yo pulso Enviar»**.
3. En la mesa de control, activa WhatsApp y manda un **aviso** de prueba.
4. Verás el texto preparado en la caja: revísalo y pulsa Enviar tú.

Cuando lo veas funcionar, cambia al grupo real y, si quieres, al modo automático.

## El día del evento

- Deja WhatsApp Web abierto **en el grupo del club**, en una ventana de Chrome que no uses para otra cosa.
- Activa el interruptor **Publicar en el grupo** de la extensión.
- En la mesa de control, pestaña WhatsApp, verás si la extensión está conectada y lista, y la cola de mensajes.

## Si algo va mal

| Lo que ves | Qué significa | Qué hacer |
| --- | --- | --- |
| «Abre el grupo en WhatsApp Web» | El chat abierto no es el grupo | Abre el grupo |
| «Recarga la pestaña de WhatsApp Web» | La pestaña se abrió antes de instalar | Recárgala |
| Mensaje **fallido / incierto** | No se pudo confirmar el envío | Mira el grupo. Si no salió, **Reenviar**; si salió, **Ya lo envié a mano** |
| «No da señales» en la mesa de control | Chrome cerrado o extensión en pausa | Abre Chrome o activa el interruptor |

Pase lo que pase con WhatsApp, **el torneo sigue funcionando igual**.

## Para desarrolladores

- `nucleo.js` — lógica del ciclo, sin API de Chrome. Pruebas: `tests/extension/nucleo.test.js`.
- `whatsapp-dom.js` — escritura en WhatsApp Web. Pruebas contra una imitación local: `npm.cmd run ext:probar-dom` y abrir `http://127.0.0.1:8791/tests/extension/prueba-dom.html`.
- Si WhatsApp cambia su web y deja de encontrar algo, **Probar (no envía)** dice exactamente qué pieza falla (título del chat, caja de texto, botón) sin exponer mensajes ni nombres.
