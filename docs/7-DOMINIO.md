# 7. El dominio: elegirlo y conectarlo

La web funciona desde el primer día en una dirección que da Cloudflare gratis,
del tipo `vuestro-club.pages.dev`. Es real, lleva candado y no caduca: podéis
quedaros ahí para siempre sin pagar nada.

Un dominio propio (`vuestroclub.org`) cuesta entre **8 y 15 € al año** y sirve
para dos cosas: que se recuerde al decirlo en voz alta y que no dependáis de
una marca ajena en vuestra dirección.

## Cuál elegir

Pensad que alguien lo va a oír en un bar y lo va a teclear de memoria:

- **Corto.** Si no cabe en una frase hablada, es largo.
- **Sin guiones ni números.** «club-de-magic-2» al dictado es un desastre.
- **Que se escriba como suena.** Evitad las letras que en vuestro idioma se
  confunden: la `b` y la `v`, la `h` muda, la `y` y la `ll`.
- **Sin tildes ni `ñ`.** Técnicamente se puede; en la práctica da problemas en
  los correos y la gente no sabe teclearlo.

### La terminación

| Terminación | Precio orientativo | Cuándo |
| --- | --- | --- |
| `.org` | 10–13 €/año | Asociaciones. La más natural para un club |
| `.com` | 9–12 €/año | La que la gente teclea por defecto si duda |
| `.es` | 5–10 €/año | Si el club es de España y solo se mueve aquí |
| `.club`, `.games` | 10–30 €/año | Se entienden bien, pero suenan menos serias |
| `.eus`, `.cat`, `.gal` | 20–40 €/año | Si la lengua es parte de la identidad del club |

Mirad el precio **de renovación**, no el del primer año: muchos registradores
venden el primero a 1 € y luego cobran 40.

### Dónde comprarlo

Cualquier registrador sirve. Si lo compráis en **Cloudflare Registrar** lo
tenéis todo en el mismo sitio y lo venden a precio de coste, sin recargo de
renovación — pero solo venden algunas terminaciones. Otros habituales: Namecheap,
Porkbun, Gandi, DonDominio.

**Pagadlo con una tarjeta del club, no personal**, y poned un correo del club
como contacto. Un dominio a nombre de alguien que se va del club en dos años es
un problema futuro garantizado.

## Conectarlo a la web

### Si lo compráis en Cloudflare

Panel → **Workers & Pages** → vuestro proyecto → **Custom domains** →
*Set up a domain* → escribís el dominio → *Activate*. Listo. El certificado de
seguridad (el candado) se pone solo en unos minutos.

### Si lo compráis en otro sitio

1. En Cloudflare, arriba a la derecha: **Add a site** → vuestro dominio →
   plan **Free**.
2. Cloudflare os dará **dos nombres de servidor** (algo como
   `ana.ns.cloudflare.com`).
3. En la web donde comprasteis el dominio, buscad *DNS*, *Nameservers* o
   *Servidores de nombres* y sustituid los que hay por esos dos.
4. Esperad. Suele tardar entre diez minutos y unas horas; el aviso dice que
   puede llegar a 24.
5. Cuando Cloudflare diga que el dominio está activo, volved a
   **Workers & Pages** → proyecto → **Custom domains** → *Set up a domain*.

### Con y sin «www»

Añadid los dos: `vuestroclub.org` y `www.vuestroclub.org`. Se hace repitiendo
*Set up a domain*. Si no, la mitad de la gente que escriba «www» verá un error.

## Después de conectarlo

La dirección `.pages.dev` **sigue funcionando**, no se apaga. Eso importa
porque algunas cosas la llevan escrita:

- **El generador de retratos**: el campo `servidor` de
  `agente-retratos/config.local.json`.
- **La extensión de WhatsApp**: la dirección que se pegó en su ventana.
- **Los QR de los jugadores ya repartidos**: los de eventos pasados apuntan a
  la dirección antigua y seguirán funcionando.

No hace falta cambiarlos de golpe. Cuando los toquéis, poned ya el dominio
nuevo.

## Correo con el dominio

Comprar `vuestroclub.org` **no** os da `hola@vuestroclub.org`. Para recibir
correo ahí, lo más sencillo y gratis es **Cloudflare Email Routing**: panel →
vuestro dominio → **Email** → *Email Routing*. Reenvía lo que llegue a
`hola@vuestroclub.org` hacia el Gmail de quien lleve el club. Recibir es
gratis; para *enviar* desde esa dirección hace falta otro servicio.

Si ponéis un correo del club, acordaos de cambiarlo también en el `.env`
(`VAPID_SUBJECT`) y en los textos de la web
([2-CAMBIAR-TEXTOS.md](2-CAMBIAR-TEXTOS.md)).

## Si decidís no comprar ninguno

No pasa nada. `vuestro-club.pages.dev` es una dirección completa y segura.
Podéis añadir el dominio propio más adelante sin tocar la web: solo se añade en
el panel de Cloudflare y la dirección vieja sigue respondiendo.
