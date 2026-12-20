---
nombre: claves-que-no-se-cambian
descripcion: EVENTO_PIN_PEPPER y las claves VAPID no se cambian nunca una vez publicada la web
tipo: decision
fecha: 2026-12-20
---

Dos secretos del `.env` son de un solo uso en la vida del proyecto:

- `EVENTO_PIN_PEPPER`: si cambia, **ningun jugador puede volver a entrar con su
  PIN**. Habria que ponerlos todos de nuevo, uno a uno.
- `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`: si cambian, todos los moviles que
  activaron los avisos dejan de recibirlos y hay que activarlos otra vez.

`SESSION_SECRET` si se puede cambiar: solo cierra las sesiones abiertas del
panel.

**Por que:** el PIN se guarda cifrado junto con el pepper, y las suscripciones
push del navegador estan atadas a la clave publica que se uso al crearlas.

**Como aplicarlo:** `npm run bootstrap` las genera una vez y no las vuelve a
tocar. Guarda una copia del `.env` fuera del ordenador. Si alguien pregunta por
regenerarlas, explicale lo que pierde antes de hacerlo.
