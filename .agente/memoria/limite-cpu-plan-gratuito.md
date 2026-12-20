---
nombre: limite-cpu-plan-gratuito
descripcion: Cloudflare da 10 ms de CPU por peticion: nada de una consulta por jugador
tipo: incidencia
fecha: 2026-12-20
---

El plan gratuito corta a los **10 ms de CPU por peticion** con un error 1102
(«Worker exceeded resource limits»). Paso de verdad: el generador de retratos
hacia una consulta por evento en cada latido y con unos cuantos eventos empezo
a devolver 503.

**Por que:** no es el tiempo de espera de la base, es el tiempo de CPU del
codigo. Un bucle que recorre jugadores y lanza una consulta por cada uno se lo
come enseguida.

**Como aplicarlo:** todo lo que se consulta a menudo va en **una sola consulta**
para todo el evento, no una por fila. Antes de tocar algo del sondeo del movil
o de la clasificacion, mide con `npm run evt:medir`. Lo cuenta entero
`docs/LIMITES-Y-RENDIMIENTO.md`.
