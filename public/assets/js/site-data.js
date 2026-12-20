/**
 * Oráculo del Norte Clandestina content model.
 *
 * This file is intentionally data-only. Future edits by a human, an LLM or Codex
 * should usually happen here instead of inside index.html.
 *
 * To add a gallery card:
 * 1. Add the id to ORACULO_SHARED.galleryOrder.
 * 2. Add media for that id in ORACULO_SHARED.galleryMedia.
 * 3. Add translated title/tag/text for that id in every ORACULO_I18N language.
 *
 * To add an event:
 * 1. Add the id to ORACULO_SHARED.eventOrder.
 * 2. Add translated title/date/place/format/description for that id in every language.
 *
 * Keep ids stable across languages. The renderer uses ids to match shared media
 * with translated copy.
 */
window.ORACULO_LANGUAGES = [
  { code: "es", label: "ES", name: "Español" },
  { code: "en", label: "EN", name: "English" },
  { code: "eu", label: "EU", name: "Euskera" },
  { code: "ca", label: "CA", name: "Català" }
];

window.ORACULO_SHARED = {
  contactEmail: "oraculo-del-norte@example.com",
  navItems: [
    { id: "about", href: "#about", icon: "✦" },
    { id: "blog", href: "#blog", icon: "✒" },
    { id: "gallery", href: "#gallery", icon: "◈" },
    { id: "events", href: "#events", icon: "☾" },
    { id: "contact", href: "#contact", icon: "✉" }
  ],
  galleryOrder: ["partidas", "mazos", "encuentros", "detalles", "trofeos"],
  galleryMedia: {
    partidas: { image: "assets/img/gallery-codex.jpg", featured: true, watcher: true },
    mazos: { image: "assets/img/hero-city-table.jpg" },
    encuentros: { image: "assets/img/assassin-gallery.jpg", watcher: true },
    detalles: { image: "assets/img/texture-parchment.jpg" },
    trofeos: { image: "assets/img/events-board.jpg" }
  },
  eventOrder: ["niebla", "loto", "norte"],
  socialLinks: [
    { id: "discord", icon: "◆", href: "https://discord.gg/oraculo-del-norte" },
    { id: "email", icon: "✉", href: "mailto:oraculo-del-norte@example.com" },
    { id: "instagram", icon: "◇", href: "https://instagram.com/oraculo_del_norte" }
  ]
};

window.ORACULO_I18N = {
  es: {
    meta: {
      title: "Oráculo del Norte Clandestina",
      description: "Comunidad de Magic: The Gathering Old School, encuentros clandestinos, coleccionismo y duelos con cartas antiguas."
    },
    a11y: {
      skip: "Saltar al contenido",
      primaryNav: "Navegación principal",
      mobileNav: "Navegación móvil",
      sections: "Secciones"
    },
    brand: {
      name: "Oráculo del Norte",
      clandestine: "Clandestina"
    },
    language: {
      label: "Idioma",
      changeTo: "Cambiar idioma a"
    },
    nav: {
      about: "Sobre nosotros",
      blog: "Bitácora",
      gallery: "Galería",
      events: "Eventos",
      contact: "Contacto"
    },
    blog: {
      kicker: "Crónicas del norte",
      title: "Bitácora",
      intro: "Relatos de partidas, mazos y encuentros escritos a la luz de las velas.",
      readMore: "Leer más",
      back: "Volver a la bitácora",
      viewGallery: "Ver galería:",
      empty: "Aún no hay entradas. Vuelve pronto."
    },
    share: { button: "Compartir", copied: "Enlace copiado ✓" },
    hero: {
      kicker: "Vieja escuela, norte y pactos no escritos",
      title: "Oráculo del Norte Clandestina",
      subtitle: "Una hermandad old school donde los conjuros antiguos aún dictan el destino.",
      primaryCta: "Desvelar el camino",
      secondaryCta: "Ver edictos"
    },
    about: {
      kicker: "La hermandad",
      title: "Sobre nosotros",
      body1: "Somos una comunidad nacida entre niebla, cartón antiguo y pactos no escritos. En nuestras mesas se juegan hechizos de otra era, criaturas olvidadas y estrategias que huelen a tinta vieja, madera y victoria robada en el último turno.",
      body2: "Nos reunimos alrededor de Magic: The Gathering Old School para jugar casual y competitivo, compartir colecciones, recuperar mazos clásicos y mantener viva una forma de duelo más lenta, presencial y ritual.",
      caption: "Un guardián silencioso observa desde la galería elevada.",
      imageAlt: "Figura sombría vigilando una estancia de fantasía oscura"
    },
    gallery: {
      kicker: "Archivo secreto",
      title: "Galería",
      intro: "Un códice visual de partidas, mazos, encuentros, cartas antiguas y recuerdos de mesa.",
      items: {
        partidas: {
          tag: "Partidas old school",
          title: "Duelos a la luz de las velas",
          text: "Mesas de madera, contadores gastados y turnos que se deciden con paciencia antigua."
        },
        mazos: {
          tag: "Mazos clásicos",
          title: "Bibliotecas de otra era",
          text: "Listas nacidas entre bordes viejos, maná exigente y hechizos que todavía pesan."
        },
        encuentros: {
          tag: "Encuentros clandestinos",
          title: "La mesa vigilada",
          text: "Reuniones discretas donde la contraseña vale tanto como la primera mano."
        },
        detalles: {
          tag: "Cartas antiguas",
          title: "Tinta, desgaste y memoria",
          text: "Primeros planos de reliquias que conservan cicatrices de torneos pasados."
        },
        trofeos: {
          tag: "Trofeos y recuerdos",
          title: "Sellos del norte",
          text: "Pequeñas victorias, pactos firmados y objetos que vuelven cada temporada."
        }
      }
    },
    events: {
      kicker: "Tablón medieval",
      title: "Eventos",
      intro: "Edictos clavados en madera oscura para quienes conocen la contraseña.",
      cta: "Solicitar invitación",
      closed: "Inscripciones cerradas",
      signup: {
        title: "Solicitar asistencia",
        intro: "Déjanos tus datos y te avisaremos por email con la confirmación.",
        name: "Nombre", email: "Email", phone: "Teléfono (WhatsApp)", message: "Mensaje (opcional)",
        submit: "Enviar solicitud", sending: "Enviando…",
        success: "¡Solicitud enviada! Te avisaremos por email.",
        error: "No se pudo enviar. Inténtalo de nuevo.",
        closedMsg: "Las inscripciones para este evento están cerradas.",
        close: "Cerrar"
      },
      fields: {
        date: "Fecha",
        place: "Lugar",
        format: "Formato"
      },
      items: {
        niebla: {
          title: "Noche de Duelo bajo la Niebla",
          date: "14 de junio de 2026",
          place: "Taberna reservada, Bilbao",
          format: "Old School 93/94",
          description: "Una noche de rondas lentas, luz de vela y decisiones robadas a la oscuridad."
        },
        loto: {
          title: "Torneo del Loto Marchito",
          date: "27 de junio de 2026",
          place: "Sala norte, Vitoria-Gasteiz",
          format: "Sueco con reprints permitidos",
          description: "Competitivo, sobrio y ceremonial: trae tu baraja más afinada y tu pacto mejor guardado."
        },
        norte: {
          title: "Encuentro Clandestino del Norte",
          date: "12 de julio de 2026",
          place: "Ubicación revelada por invitación",
          format: "Casual, intercambio y colección",
          description: "Una reunión presencial para jugar, cambiar reliquias y hablar de cartón antiguo."
        }
      }
    },
    contact: {
      kicker: "La cámara",
      title: "Contacto",
      quote: "No todos los caminos llevan al Oráculo. Algunos deben ser susurrados.",
      nameLabel: "Nombre",
      namePlaceholder: "Ej. El Viajero del Este",
      emailLabel: "Email",
      emailPlaceholder: "tucorreo@dominio.com",
      messageLabel: "Mensaje",
      messagePlaceholder: "Escribe tu petición con claridad...",
      submit: "Enviar cuervo",
      socialLabel: "Enlaces sociales",
      mailSubject: "Petición de audiencia - Oráculo del Norte",
      mailIntro: "Petición enviada desde la web estática.",
      statusMailto: "Se abrirá tu cliente de correo para enviar el mensaje.",
      socials: {
        discord: "Discord",
        email: "Email",
        instagram: "Instagram"
      }
    }
  },
  en: {
    meta: {
      title: "Oráculo del Norte Clandestina",
      description: "A Magic: The Gathering Old School community for clandestine gatherings, collecting and duels with ancient cards."
    },
    a11y: {
      skip: "Skip to content",
      primaryNav: "Primary navigation",
      mobileNav: "Mobile navigation",
      sections: "Sections"
    },
    brand: {
      name: "Oráculo del Norte",
      clandestine: "Clandestina"
    },
    language: {
      label: "Language",
      changeTo: "Change language to"
    },
    nav: {
      about: "About us",
      blog: "Journal",
      gallery: "Gallery",
      events: "Events",
      contact: "Contact"
    },
    blog: {
      kicker: "Chronicles of the north",
      title: "Journal",
      intro: "Tales of games, decks and gatherings written by candlelight.",
      readMore: "Read more",
      back: "Back to the journal",
      viewGallery: "View gallery:",
      empty: "No entries yet. Come back soon."
    },
    share: { button: "Share", copied: "Link copied ✓" },
    hero: {
      kicker: "Old school, northern mists and unwritten pacts",
      title: "Oráculo del Norte Clandestina",
      subtitle: "An old school brotherhood where ancient spells still dictate fate.",
      primaryCta: "Reveal the path",
      secondaryCta: "View edicts"
    },
    about: {
      kicker: "The brotherhood",
      title: "About us",
      body1: "We are a community born among mist, old cardboard and unwritten pacts. At our tables, spells from another age, forgotten creatures and strategies that smell of old ink, wood and last-turn stolen victory are still played.",
      body2: "We gather around Magic: The Gathering Old School to play casually and competitively, share collections, recover classic decks and keep alive a slower, in-person and ritual way of dueling.",
      caption: "A silent guardian watches from the raised gallery.",
      imageAlt: "Shadowy figure watching a dark fantasy chamber"
    },
    gallery: {
      kicker: "Secret archive",
      title: "Gallery",
      intro: "A visual codex of games, decks, gatherings, ancient cards and table memories.",
      items: {
        partidas: {
          tag: "Old school games",
          title: "Duels by candlelight",
          text: "Wooden tables, worn counters and turns decided with old patience."
        },
        mazos: {
          tag: "Classic decks",
          title: "Libraries from another age",
          text: "Lists born among old borders, demanding mana and spells that still carry weight."
        },
        encuentros: {
          tag: "Clandestine gatherings",
          title: "The watched table",
          text: "Discreet meetings where the password is worth as much as the opening hand."
        },
        detalles: {
          tag: "Ancient cards",
          title: "Ink, wear and memory",
          text: "Close details of relics that still keep the scars of past tournaments."
        },
        trofeos: {
          tag: "Trophies and keepsakes",
          title: "Seals of the north",
          text: "Small victories, signed pacts and objects that return every season."
        }
      }
    },
    events: {
      kicker: "Medieval notice board",
      title: "Events",
      intro: "Edicts pinned to dark wood for those who know the password.",
      cta: "Request invitation",
      closed: "Registration closed",
      signup: {
        title: "Request attendance",
        intro: "Leave your details and we'll email you the confirmation.",
        name: "Name", email: "Email", phone: "Phone (WhatsApp)", message: "Message (optional)",
        submit: "Send request", sending: "Sending…",
        success: "Request sent! We'll email you.",
        error: "Could not send. Please try again.",
        closedMsg: "Registration for this event is closed.",
        close: "Close"
      },
      fields: {
        date: "Date",
        place: "Place",
        format: "Format"
      },
      items: {
        niebla: {
          title: "Duel Night under the Mist",
          date: "June 14, 2026",
          place: "Reserved tavern, Bilbao",
          format: "Old School 93/94",
          description: "A night of slow rounds, candlelight and decisions stolen from the dark."
        },
        loto: {
          title: "Withered Lotus Tournament",
          date: "June 27, 2026",
          place: "Northern hall, Vitoria-Gasteiz",
          format: "Swedish with reprints allowed",
          description: "Competitive, sober and ceremonial: bring your sharpest deck and your best-kept pact."
        },
        norte: {
          title: "Clandestine Northern Gathering",
          date: "July 12, 2026",
          place: "Location revealed by invitation",
          format: "Casual, trading and collecting",
          description: "An in-person meeting to play, trade relics and talk about old cardboard."
        }
      }
    },
    contact: {
      kicker: "The chamber",
      title: "Contact",
      quote: "Not every road leads to the Oracle. Some must be whispered.",
      nameLabel: "Name",
      namePlaceholder: "E.g. The Eastern Wanderer",
      emailLabel: "Email",
      emailPlaceholder: "yourmail@domain.com",
      messageLabel: "Message",
      messagePlaceholder: "Write your request clearly...",
      submit: "Send raven",
      socialLabel: "Social links",
      mailSubject: "Audience request - Oráculo del Norte",
      mailIntro: "Request sent from the static website.",
      statusMailto: "Your email client will open to send the message.",
      socials: {
        discord: "Discord",
        email: "Email",
        instagram: "Instagram"
      }
    }
  },
  eu: {
    meta: {
      title: "Oráculo del Norte Clandestina",
      description: "Magic: The Gathering Old School komunitatea, bilkura klandestinoak, bildumazaletasuna eta karta zaharrekin duelak egiteko."
    },
    a11y: {
      skip: "Joan edukira",
      primaryNav: "Nabigazio nagusia",
      mobileNav: "Mugikorreko nabigazioa",
      sections: "Atalak"
    },
    brand: {
      name: "Oráculo del Norte",
      clandestine: "Clandestina"
    },
    language: {
      label: "Hizkuntza",
      changeTo: "Aldatu hizkuntza hona"
    },
    nav: {
      about: "Guri buruz",
      blog: "Egunkaria",
      gallery: "Galeria",
      events: "Ekitaldiak",
      contact: "Kontaktua"
    },
    blog: {
      kicker: "Iparraldeko kronikak",
      title: "Egunkaria",
      intro: "Partiden, sorten eta bilkuren kontakizunak, kandelen argitan idatziak.",
      readMore: "Irakurri gehiago",
      back: "Egunkarira itzuli",
      viewGallery: "Ikusi galeria:",
      empty: "Oraindik ez dago sarrerarik. Itzuli laster."
    },
    share: { button: "Partekatu", copied: "Esteka kopiatuta ✓" },
    hero: {
      kicker: "Old school, iparraldea eta idatzi gabeko itunak",
      title: "Oráculo del Norte Clandestina",
      subtitle: "Old school hermandade bat, non sorginkeria zaharrek oraindik patua agintzen duten.",
      primaryCta: "Bidea agertu",
      secondaryCta: "Ediktuak ikusi"
    },
    about: {
      kicker: "Hermandadea",
      title: "Guri buruz",
      body1: "Lainoaren, kartoi zaharraren eta idatzi gabeko itunen artean sortutako komunitatea gara. Gure mahaietan beste aro bateko sorginkeriak, ahaztutako izakiak eta tinta zaharraren, egurraren eta azken txandan lapurtutako garaipenaren usaina duten estrategiak jokatzen dira.",
      body2: "Magic: The Gathering Old Schoolen inguruan biltzen gara joko kasual eta lehiakorrerako, bildumak partekatzeko, sorta klasikoak berreskuratzeko eta aurrez aurreko duelo geldoago eta erritualago bat bizirik mantentzeko.",
      caption: "Zaindari isil batek goiko galerian behatzen du.",
      imageAlt: "Fantasia iluneko gelan zaintza egiten duen figura itzaltsua"
    },
    gallery: {
      kicker: "Artxibo sekretua",
      title: "Galeria",
      intro: "Partiden, sorten, bilkuren, karta zaharren eta mahaiko oroitzapenen kodex bisuala.",
      items: {
        partidas: {
          tag: "Old school partidak",
          title: "Dueluak kandelen argitan",
          text: "Egurrezko mahaiak, kontagailu gastatuak eta pazientzia zaharrarekin erabakitako txandak."
        },
        mazos: {
          tag: "Sorta klasikoak",
          title: "Beste aro bateko liburutegiak",
          text: "Ertz zaharren, mana zorrotzaren eta oraindik pisua duten sorginkerien artean jaiotako zerrendak."
        },
        encuentros: {
          tag: "Bilkura klandestinoak",
          title: "Mahai zaindua",
          text: "Bilera diskretuak, non pasahitzak hasierako eskuak adina balio duen."
        },
        detalles: {
          tag: "Karta zaharrak",
          title: "Tinta, higadura eta memoria",
          text: "Iraganeko txapelketen orbainak gordetzen dituzten erlikien xehetasun hurbilak."
        },
        trofeos: {
          tag: "Garaikurrak eta oroigarriak",
          title: "Iparraldeko zigiluak",
          text: "Garaipen txikiak, sinatutako itunak eta denboraldi bakoitzean itzultzen diren objektuak."
        }
      }
    },
    events: {
      kicker: "Erdi Aroko iragarki-taula",
      title: "Ekitaldiak",
      intro: "Pasahitza dakitenentzat egur ilunean iltzatutako ediktuak.",
      cta: "Gonbidapena eskatu",
      closed: "Izen-ematea itxita",
      signup: {
        title: "Eskatu bertaratzea",
        intro: "Utzi zure datuak eta emailez jakinaraziko dizugu.",
        name: "Izena", email: "Emaila", phone: "Telefonoa (WhatsApp)", message: "Mezua (aukerakoa)",
        submit: "Bidali eskaera", sending: "Bidaltzen…",
        success: "Eskaera bidalita! Emailez jakinaraziko dizugu.",
        error: "Ezin izan da bidali. Saiatu berriro.",
        closedMsg: "Ekitaldi honetako izen-ematea itxita dago.",
        close: "Itxi"
      },
      fields: {
        date: "Data",
        place: "Lekua",
        format: "Formatua"
      },
      items: {
        niebla: {
          title: "Duelu gaua lainopean",
          date: "2026ko ekainaren 14a",
          place: "Taberna erreserbatua, Bilbo",
          format: "Old School 93/94",
          description: "Erronda geldoen, kandelen argiaren eta iluntasunari lapurtutako erabakien gaua."
        },
        loto: {
          title: "Loto zimelduaren txapelketa",
          date: "2026ko ekainaren 27a",
          place: "Ipar aretoa, Gasteiz",
          format: "Suediarra, berrinprimaketak onartuta",
          description: "Lehiakorra, neurritsua eta zeremoniala: ekarri zure sortarik zorrotzena eta gordetzen duzun itunik onena."
        },
        norte: {
          title: "Iparraldeko bilkura klandestinoa",
          date: "2026ko uztailaren 12a",
          place: "Kokapena gonbidapenez jakinaraziko da",
          format: "Kasuala, trukea eta bilduma",
          description: "Aurrez aurreko topaketa, jolasteko, erlikien trukea egiteko eta kartoi zaharraz hitz egiteko."
        }
      }
    },
    contact: {
      kicker: "Ganbera",
      title: "Kontaktua",
      quote: "Bide guztiek ez dute Orakulura eramaten. Batzuk xuxurlatu egin behar dira.",
      nameLabel: "Izena",
      namePlaceholder: "Adib. Ekialdeko Ibiltaria",
      emailLabel: "Emaila",
      emailPlaceholder: "zureposta@domeinua.com",
      messageLabel: "Mezua",
      messagePlaceholder: "Idatzi zure eskaera argi...",
      submit: "Erroia bidali",
      socialLabel: "Sare sozialen estekak",
      mailSubject: "Audientzia eskaera - Oráculo del Norte",
      mailIntro: "Web estatikoaren bidez bidalitako eskaera.",
      statusMailto: "Zure posta bezeroa irekiko da mezua bidaltzeko.",
      socials: {
        discord: "Discord",
        email: "Emaila",
        instagram: "Instagram"
      }
    }
  },
  ca: {
    meta: {
      title: "Oráculo del Norte Clandestina",
      description: "Comunitat de Magic: The Gathering Old School, trobades clandestines, col·leccionisme i duels amb cartes antigues."
    },
    a11y: {
      skip: "Salta al contingut",
      primaryNav: "Navegació principal",
      mobileNav: "Navegació mòbil",
      sections: "Seccions"
    },
    brand: {
      name: "Oráculo del Norte",
      clandestine: "Clandestina"
    },
    language: {
      label: "Idioma",
      changeTo: "Canvia l'idioma a"
    },
    nav: {
      about: "Sobre nosaltres",
      blog: "Bitàcola",
      gallery: "Galeria",
      events: "Esdeveniments",
      contact: "Contacte"
    },
    blog: {
      kicker: "Cròniques del nord",
      title: "Bitàcola",
      intro: "Relats de partides, baralles i trobades escrits a la llum de les espelmes.",
      readMore: "Llegir més",
      back: "Tornar a la bitàcola",
      viewGallery: "Veure galeria:",
      empty: "Encara no hi ha entrades. Torna aviat."
    },
    share: { button: "Compartir", copied: "Enllaç copiat ✓" },
    hero: {
      kicker: "Old school, nord i pactes no escrits",
      title: "Oráculo del Norte Clandestina",
      subtitle: "Una germandat old school on els conjurs antics encara dicten el destí.",
      primaryCta: "Revelar el camí",
      secondaryCta: "Veure edictes"
    },
    about: {
      kicker: "La germandat",
      title: "Sobre nosaltres",
      body1: "Som una comunitat nascuda entre boira, cartró antic i pactes no escrits. A les nostres taules es juguen encanteris d'una altra era, criatures oblidades i estratègies que fan olor de tinta vella, fusta i victòria robada a l'últim torn.",
      body2: "Ens reunim al voltant de Magic: The Gathering Old School per jugar de manera casual i competitiva, compartir col·leccions, recuperar baralles clàssiques i mantenir viva una forma de duel més lenta, presencial i ritual.",
      caption: "Un guardià silenciós observa des de la galeria elevada.",
      imageAlt: "Figura ombrívola vigilant una cambra de fantasia fosca"
    },
    gallery: {
      kicker: "Arxiu secret",
      title: "Galeria",
      intro: "Un còdex visual de partides, baralles, trobades, cartes antigues i records de taula.",
      items: {
        partidas: {
          tag: "Partides old school",
          title: "Duels a la llum de les espelmes",
          text: "Taules de fusta, comptadors gastats i torns que es decideixen amb paciència antiga."
        },
        mazos: {
          tag: "Baralles clàssiques",
          title: "Biblioteques d'una altra era",
          text: "Llistes nascudes entre vores velles, mana exigent i encanteris que encara pesen."
        },
        encuentros: {
          tag: "Trobades clandestines",
          title: "La taula vigilada",
          text: "Reunions discretes on la contrasenya val tant com la mà inicial."
        },
        detalles: {
          tag: "Cartes antigues",
          title: "Tinta, desgast i memòria",
          text: "Primers plans de relíquies que conserven cicatrius de tornejos passats."
        },
        trofeos: {
          tag: "Trofeus i records",
          title: "Segells del nord",
          text: "Petites victòries, pactes signats i objectes que tornen cada temporada."
        }
      }
    },
    events: {
      kicker: "Tauler medieval",
      title: "Esdeveniments",
      intro: "Edictes clavats en fusta fosca per a qui coneix la contrasenya.",
      cta: "Sol·licitar invitació",
      closed: "Inscripcions tancades",
      signup: {
        title: "Sol·licitar assistència",
        intro: "Deixa'ns les teves dades i t'avisarem per email amb la confirmació.",
        name: "Nom", email: "Email", phone: "Telèfon (WhatsApp)", message: "Missatge (opcional)",
        submit: "Enviar sol·licitud", sending: "Enviant…",
        success: "Sol·licitud enviada! T'avisarem per email.",
        error: "No s'ha pogut enviar. Torna-ho a provar.",
        closedMsg: "Les inscripcions per a aquest esdeveniment estan tancades.",
        close: "Tancar"
      },
      fields: {
        date: "Data",
        place: "Lloc",
        format: "Format"
      },
      items: {
        niebla: {
          title: "Nit de Duel sota la Boira",
          date: "14 de juny de 2026",
          place: "Taverna reservada, Bilbao",
          format: "Old School 93/94",
          description: "Una nit de rondes lentes, llum d'espelmes i decisions robades a la foscor."
        },
        loto: {
          title: "Torneig del Lotus Marcit",
          date: "27 de juny de 2026",
          place: "Sala nord, Vitòria-Gasteiz",
          format: "Suec amb reimpressions permeses",
          description: "Competitiu, sobri i cerimonial: porta la teva baralla més afinada i el teu pacte més ben guardat."
        },
        norte: {
          title: "Trobada Clandestina del Nord",
          date: "12 de juliol de 2026",
          place: "Ubicació revelada per invitació",
          format: "Casual, intercanvi i col·lecció",
          description: "Una trobada presencial per jugar, intercanviar relíquies i parlar de cartró antic."
        }
      }
    },
    contact: {
      kicker: "La cambra",
      title: "Contacte",
      quote: "No tots els camins porten a l'Oracle. Alguns han de ser xiuxiuejats.",
      nameLabel: "Nom",
      namePlaceholder: "Ex. El Viatger de l'Est",
      emailLabel: "Email",
      emailPlaceholder: "elteucorreu@domini.com",
      messageLabel: "Missatge",
      messagePlaceholder: "Escriu la teva petició amb claredat...",
      submit: "Enviar corb",
      socialLabel: "Enllaços socials",
      mailSubject: "Petició d'audiència - Oráculo del Norte",
      mailIntro: "Petició enviada des del web estàtic.",
      statusMailto: "S'obrirà el teu client de correu per enviar el missatge.",
      socials: {
        discord: "Discord",
        email: "Email",
        instagram: "Instagram"
      }
    }
  }
};
