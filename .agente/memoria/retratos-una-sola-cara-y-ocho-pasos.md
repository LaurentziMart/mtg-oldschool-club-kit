---
nombre: retratos-una-sola-cara-y-ocho-pasos
descripcion: Los retratos salian deformes por describir dos personajes y pintar con 4 pasos
tipo: incidencia
fecha: 2026-12-20
---

El generador sacaba caras dobles y brazos de mas. Dos causas juntas:

1. Varias descripciones de `functions/_lib/retratos/prompts.js` pedian un
   **segundo personaje con cara**.
2. Se pintaba con **4 pasos**, el minimo del modelo.

Arreglado: una sola figura por descripcion, el prompt dice cuantas caras y
brazos tiene que haber, y **8 pasos**. Pasa de unos 11 a unos 16 segundos por
retrato y la anatomia cierra mucho mejor.

**Por que:** el modelo reparte la atencion entre las figuras que le nombras, y
con pocos pasos no llega a cerrar ninguna.

**Como aplicarlo:** al tocar los prompts o los pasos, repinta **uno solo**
primero («Repintar uno (prueba)») y mira como queda antes de lanzar cientos.
