<!-- Este fichero es la versión en inglés de README.md. Si cambias uno, cambia el otro. -->

# Old School club kit — website + tournament platform

*[Versión en castellano](README.md) · this is the English version*

[![tests](https://github.com/LaurentziMart/mtg-oldschool-club-kit/actions/workflows/pruebas.yml/badge.svg)](https://github.com/LaurentziMart/mtg-oldschool-club-kit/actions/workflows/pruebas.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node ≥ 22](https://img.shields.io/badge/node-%E2%89%A5%2022-5FA04E?logo=node.js&logoColor=white)](https://nodejs.org)
[![runs on Cloudflare free tier](https://img.shields.io/badge/runs%20on-Cloudflare%20free%20tier-F38020?logo=cloudflare&logoColor=white)](https://dash.cloudflare.com/sign-up)
[![build step: none](https://img.shields.io/badge/build%20step-none-success)](#why-no-framework)

<img src="docs/img/portada.jpg" alt="The public front page: side menu and headline over a night sky" width="100%">

A complete website and tournament platform for a **Magic: The Gathering Old
School** club. Swiss pairings, QR check-in, every player's table and standings
on their own phone, and a few things you have probably not seen at a tournament
before.

It runs entirely on **Cloudflare's free tier**: no server to rent, no monthly
bill, no credit card. The whole thing is HTML, CSS and JavaScript — edit a
file, reload, done.

Born at **Oráculo del Norte Clandestina**, a 93/94 club in the Basque Country,
and used at its tournaments. Everything tied to that club has been stripped out
or replaced with examples.

> **Heads up:** the interface and the guides are written in **Spanish**. The
> player's phone pages are translated into **English, Danish and German**, and
> the public site into English, Basque and Catalan. If you want the organizer
> side in another language, that is a translation job, not a rewrite — and
> help is welcome.

## What you get

| Part | What it does |
| --- | --- |
| **Public site** | Front page, blog, events with a sign-up form, galleries, contact |
| **Site admin** | Write posts, create events, manage galleries, accept sign-ups |
| **Tournament desk** | QR check-in, Swiss pairings, round clock, results, top cut, standings, side events |
| **Player's phone** | Their table, their opponent, the clock, reporting results, their history across every event you have run, push notifications, and a life counter with a flippable coin |
| **Server** | Cloudflare Pages Functions + D1 (SQLite). No server of your own |
| **AI portraits** *(optional)* | Turns a player's selfie into the character they drew in the quiz, on your own NVIDIA GPU |
| **WhatsApp publisher** *(optional)* | A Chrome extension that posts pairings and results to the club's group |

## Getting started

```bash
git clone https://github.com/LaurentziMart/mtg-oldschool-club-kit.git
cd mtg-oldschool-club-kit
npm run bootstrap
```

The bootstrap writes a `.env`, generates the random keys for you, and then
**stops** to tell you the only two things a human has to type: an admin
password and a contact email. Fill them in, run it again, and it installs,
prepares the local database and hands you a working site at
`http://127.0.0.1:8788`.

Publishing it to the internet is step 3 of
[docs/1-INSTALAR.md](docs/1-INSTALAR.md) *(in Spanish)*.

## Built for organizers who don't code

This is the part that makes the kit different from a normal repository.

Most club software assumes someone technical will keep it alive. Clubs don't
work like that: the person who runs the tournament is the person who has to
change the front page on Thursday night.

So the kit is written to be driven by **an AI coding assistant** — Claude Code,
Codex, Cursor, Copilot, whichever — and it ships with what one needs:

- **[AGENTS.md](AGENTS.md)** (and an identical `CLAUDE.md`): the rules. What
  never to touch, where each piece of text lives, how to deploy, what to ask
  before doing.
- **[`.agente/`](.agente/LEEME.md): the assistant's memory.** One file per
  thing learned, an index it reads every time, and a validator. An assistant
  starts every conversation from nothing; this is what stops it from proposing
  again what was ruled out three months ago.

That memory ships with **twelve real entries** from the tournaments this ran
at. A few of them, because they may save you the same evening they cost us:

- Asking a player's **opponent to confirm** a reported result sounded correct
  and produced **zero** confirmations in a real tournament. People leave their
  phone in their pocket while they play.
- Chrome on Android refuses `navigator.share` with **more than ten files** and
  reports it as `Permission denied`, which sends you hunting for a permission
  that does not exist.
- Rejecting photos that carry Exif metadata, to protect people's location,
  locked out **every iPhone**: Safari writes its own Exif on export. Strip the
  metadata instead of refusing the upload.

So: `npm run bootstrap`, open the folder in your assistant, and ask it for
things like *"change the club name to X"*, *"put Saturday's event on the front
page"*, *"deploy"*, or *"remember that our tournaments are five rounds"*.

## Why no framework

Everything here is plain HTML, CSS and JavaScript. No bundler, no build step,
no dependencies in production — `npm install` only fetches Wrangler and a QR
library for development.

That is not nostalgia. It is so that a person who does not program can open a
file, change one line, reload the page, and see it work. A build step is one
more thing that breaks at 23:40 the night before a tournament.

It also has to fit **10 ms of CPU per request**, which is what Cloudflare's
free tier gives you. [docs/LIMITES-Y-RENDIMIENTO.md](docs/LIMITES-Y-RENDIMIENTO.md)
documents what the code does to stay inside it.

## Tests

```bash
npm test        # 331 tests, no browser, no network, under 10 seconds
npm run memoria # checks the assistant's memory: index matches files, no pasted secrets
```

## Documentation

All in `docs/`, in Spanish, written for someone who has never deployed
anything:

1. **1-INSTALAR.md** — put it live on your own Cloudflare account
2. **2-CAMBIAR-TEXTOS.md** — which text lives in which file
3. **3-USAR-LOS-PANELES.md** — running the thing on tournament day
4. **4-IA-RETRATOS.md** — the portrait generator
5. **5-MANTENIMIENTO.md** — deploying, backups, rolling back
6. **6-DISENO.md** — colours, images, fonts
7. **7-DOMINIO.md** — picking and connecting a domain

Plus **EVENTO_SHANDALAR.md** (technical reference) and
**LIMITES-Y-RENDIMIENTO.md** (the free-tier limits).

## Security

No secret is ever in the code. Read [SECURITY.md](SECURITY.md) before you run
this for a real club — especially the part about never changing
`EVENTO_PIN_PEPPER` once you are live.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md). Saying *"step 4 of the install guide makes
no sense"* is as useful as a patch, and translations are very welcome.

## Licence

[MIT](LICENSE). Use it, fork it, change it. If you run it at your club we would
love to hear about it, but you owe nobody anything.

The fonts in `public/evento-assets/fuentes/` are Pixel Sagas, free for this
use, with their licence alongside. The illustrations are our own. Nothing is
copied from Wizards of the Coast or any game: *Magic: The Gathering* is a
trademark of Wizards of the Coast, which has no connection with this project.
