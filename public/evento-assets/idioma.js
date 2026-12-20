// Idioma de las paginas de los jugadores: castellano, ingles, danes o aleman.
//
// Las paginas se escriben en castellano. Este modulo traduce lo que se ve en
// pantalla al vuelo: cada texto (y los atributos placeholder, alt, title y
// aria-label) se busca en un diccionario exacto y, si no esta, en una lista
// de patrones para los textos con datos ("Ronda 2 de 5", "Mesa 4", los
// enunciados del quiz, la cronica...). Un MutationObserver traduce tambien lo
// que la pagina pinta despues, y confirm/prompt/alert pasan por aqui. Lo que
// no esta en el diccionario se queda en castellano: nunca se rompe nada.
//
// El idioma se guarda en localStorage (oraculo.idioma). Por defecto, el del
// navegador: danes si es danes, aleman si es aleman, castellano si es
// castellano, catalan, euskera o gallego, e ingles en cualquier otro caso. window.Idioma expone el idioma,
// el locale para las fechas y traducir(), y avisa con el evento
// "idioma:cambio" al cambiarlo.

(function (global) {
  "use strict";

  var IDIOMAS = ["es", "en", "da", "de"];
  var CLAVE = "oraculo.idioma";
  var LOCALES = { es: "es-ES", en: "en-GB", da: "da-DK", de: "de-DE" };
  // Posicion de cada idioma en las traducciones: [ingles, danes, aleman].
  var POSICION = { en: 0, da: 1, de: 2 };

  // ---------------------------------------------------------------------
  //  Diccionario exacto: castellano -> [ingles, danes, aleman]
  // ---------------------------------------------------------------------
  var EXACTO = {
    // Cabecera, acceso y estados generales
    "Mi mesa · Oráculo del Norte": ["My table · Oráculo del Norte", "Mit bord · Oráculo del Norte", "Mein Tisch · Oráculo del Norte"],
    "Escanea tu QR": ["Scan your QR code", "Scan din QR-kode", "Scanne deinen QR-Code"],
    "Para ver tu mesa, escanea con la cámara del móvil el QR que te dio el organizador al inscribirte.": ["To see your table, scan the QR code the organizer gave you at registration with your phone's camera.", "For at se dit bord skal du scanne QR-koden, som arrangøren gav dig ved tilmeldingen, med telefonens kamera.", "Um deinen Tisch zu sehen, scanne mit der Handykamera den QR-Code, den dir der Veranstalter bei der Anmeldung gegeben hat."],
    "Si ya lo escaneaste y has llegado aquí, pide al organizador que te muestre tu QR de nuevo.": ["If you already scanned it and ended up here, ask the organizer to show you your QR code again.", "Hvis du allerede har scannet den og er endt her, så bed arrangøren om at vise dig din QR-kode igen.", "Wenn du ihn schon gescannt hast und hier gelandet bist, bitte den Veranstalter, dir deinen QR-Code noch einmal zu zeigen."],
    "Consultando el oráculo…": ["Consulting the oracle…", "Spørger oraklet…", "Das Orakel wird befragt…"],
    "Tu QR ya no es válido": ["Your QR code is no longer valid", "Din QR-kode er ikke længere gyldig", "Dein QR-Code ist nicht mehr gültig"],
    "El organizador ha generado uno nuevo o se ha desactivado tu acceso. Pídele que te muestre tu QR otra vez.": ["The organizer has generated a new one or your access has been disabled. Ask them to show you your QR code again.", "Arrangøren har lavet en ny, eller din adgang er slået fra. Bed om at få vist din QR-kode igen.", "Der Veranstalter hat einen neuen erstellt oder deinen Zugang deaktiviert. Bitte ihn, dir deinen QR-Code noch einmal zu zeigen."],
    "Has salido": ["You have logged out", "Du er logget ud", "Du hast dich abgemeldet"],
    "Escanea tu QR para volver a entrar.": ["Scan your QR code to log in again.", "Scan din QR-kode for at logge ind igen.", "Scanne deinen QR-Code, um dich wieder anzumelden."],
    "No soy yo · salir": ["Not me · log out", "Det er ikke mig · log ud", "Das bin nicht ich · abmelden"],
    "Se olvidará tu acceso en este móvil. Para volver a entrar necesitarás tu QR. ¿Salir?": ["Your access will be forgotten on this phone. You will need your QR code to get back in. Log out?", "Din adgang glemmes på denne telefon. Du skal bruge din QR-kode for at komme ind igen. Log ud?", "Dein Zugang wird auf diesem Handy vergessen. Um wieder hineinzukommen, brauchst du deinen QR-Code. Abmelden?"],
    "Tu navegador no deja guardar datos (¿modo privado?). Si cierras esta pestaña tendrás que volver a escanear el QR.": ["Your browser won't let us save data (private mode?). If you close this tab you will have to scan the QR code again.", "Din browser tillader ikke at gemme data (privat tilstand?). Hvis du lukker fanen, skal du scanne QR-koden igen.", "Dein Browser lässt uns keine Daten speichern (privater Modus?). Wenn du diesen Tab schließt, musst du den QR-Code erneut scannen."],
    "Parece que lo has abierto desde otra app. Ábrelo en Chrome o Safari para no perder el acceso.": ["It looks like you opened this from another app. Open it in Chrome or Safari so you don't lose access.", "Det ser ud til, at du har åbnet siden fra en anden app. Åbn den i Chrome eller Safari, så du ikke mister adgangen.", "Anscheinend hast du die Seite aus einer anderen App geöffnet. Öffne sie in Chrome oder Safari, damit du den Zugang nicht verlierst."],
    "Sin conexión.": ["No connection.", "Ingen forbindelse.", "Keine Verbindung."],
    "El servidor no responde.": ["The server is not responding.", "Serveren svarer ikke.", "Der Server antwortet nicht."],
    "Reintentando…": ["Retrying…", "Prøver igen…", "Neuer Versuch…"],
    "Actualizado ahora": ["Updated just now", "Opdateret lige nu", "Gerade aktualisiert"],
    "Actualizar": ["Refresh", "Opdater", "Aktualisieren"],
    "‹ Volver": ["‹ Back", "‹ Tilbage", "‹ Zurück"],
    "▼ Hay más opciones abajo": ["▼ More options below", "▼ Flere muligheder nedenfor", "▼ Weitere Optionen unten"],

    // Ronda y mesa
    "Todavía no hay ninguna ronda en juego.": ["No round is being played yet.", "Der spilles endnu ingen runde.", "Es wird noch keine Runde gespielt."],
    "Cuando el organizador publique la ronda, aparecerá aquí tu mesa.": ["When the organizer publishes the round, your table will appear here.", "Når arrangøren offentliggør runden, vises dit bord her.", "Sobald der Veranstalter die Runde veröffentlicht, erscheint hier dein Tisch."],
    "Mesa": ["Table", "Bord", "Tisch"],
    "Bye": ["Bye", "Bye", "Bye"],
    "contra": ["vs", "mod", "gegen"],
    "Descansas esta ronda: se te anota victoria 2-0 y 3 puntos.": ["You have a bye this round: you get a 2-0 win and 3 points.", "Du har bye i denne runde: du får en sejr på 2-0 og 3 point.", "Du hast in dieser Runde ein Bye: Du bekommst einen 2:0-Sieg und 3 Punkte."],
    "Descansas esta ronda. Se te anota victoria 2-0 y 3 puntos.": ["You have a bye this round. You get a 2-0 win and 3 points.", "Du har bye i denne runde. Du får en sejr på 2-0 og 3 point.", "Du hast in dieser Runde ein Bye. Du bekommst einen 2:0-Sieg und 3 Punkte."],
    "No estás emparejado en esta ronda.": ["You are not paired this round.", "Du er ikke parret i denne runde.", "Du bist in dieser Runde nicht gepaart."],
    "a punto de empezar": ["about to start", "starter snart", "beginnt gleich"],
    "en juego": ["in progress", "i gang", "läuft"],
    "en pausa": ["paused", "på pause", "pausiert"],
    "cerrando": ["closing", "afsluttes", "endet"],
    "restante": ["remaining", "tilbage", "verbleibend"],
    "sin empezar": ["not started", "ikke startet", "nicht gestartet"],
    "tiempo: turnos extra": ["time: extra turns", "tid: ekstra ture", "Zeit: Zusatzzüge"],
    "El torneo ha terminado. Mira la clasificación final.": ["The tournament is over. See the final standings.", "Turneringen er slut. Se den endelige stilling.", "Das Turnier ist vorbei. Sieh dir die Endwertung an."],
    "El torneo ha terminado. ¡Gracias por jugar!": ["The tournament is over. Thanks for playing!", "Turneringen er slut. Tak fordi du spillede!", "Das Turnier ist vorbei. Danke fürs Mitspielen!"],
    "El torneo todavia no ha empezado.": ["The tournament hasn't started yet.", "Turneringen er ikke startet endnu.", "Das Turnier hat noch nicht begonnen."],
    "No hay ninguna ronda en juego ahora mismo.": ["No round is being played right now.", "Der spilles ingen runde lige nu.", "Gerade wird keine Runde gespielt."],
    "El organizador ha anulado esta mesa.": ["The organizer has cancelled this table.", "Arrangøren har annulleret dette bord.", "Der Veranstalter hat diesen Tisch annulliert."],
    "Cuartos de final": ["Quarterfinals", "Kvartfinaler", "Viertelfinale"],
    "Semifinales": ["Semifinals", "Semifinaler", "Halbfinale"],
    "Final": ["Final", "Finale", "Finale"],

    // Resultado
    "Resultado de la partida": ["Match result", "Kampresultat", "Ergebnis des Matches"],
    "Cuando terminéis, marca el resultado. Tus juegos van primero.": ["When you finish, enter the result. Your games come first.", "Når I er færdige, så indtast resultatet. Dine spil står først.", "Wenn ihr fertig seid, trag das Ergebnis ein. Deine Spiele zuerst."],
    "Cuando termineis, uno de los dos comunica el resultado.": ["When you finish, one of you reports the result.", "Når I er færdige, indberetter en af jer resultatet.", "Wenn ihr fertig seid, meldet einer von euch das Ergebnis."],
    "Gano": ["I win", "Jeg vinder", "Ich gewinne"],
    "Gano por tiempo": ["I win on time", "Jeg vinder på tid", "Ich gewinne nach Zeit"],
    "Empate": ["Draw", "Uafgjort", "Unentschieden"],
    "Pierdo por tiempo": ["I lose on time", "Jeg taber på tid", "Ich verliere nach Zeit"],
    "Pierdo": ["I lose", "Jeg taber", "Ich verliere"],
    "Vas a enviar este resultado:": ["You are about to send this result:", "Du er ved at sende dette resultat:", "Du bist dabei, dieses Ergebnis zu senden:"],
    "Enviar resultado": ["Send result", "Send resultat", "Ergebnis senden"],
    "Enviado. Falta que tu rival lo confirme.": ["Sent. Your opponent still has to confirm it.", "Sendt. Din modstander skal stadig bekræfte det.", "Gesendet. Dein Gegner muss es noch bestätigen."],
    "¿Es correcto?": ["Is this correct?", "Er det korrekt?", "Stimmt das?"],
    "Sí, es correcto": ["Yes, it's correct", "Ja, det er korrekt", "Ja, das stimmt"],
    "No, no es correcto": ["No, it's not correct", "Nej, det er ikke korrekt", "Nein, das stimmt nicht"],
    "Si lo rechazas, la mesa queda en disputa y la resolverá el organizador. ¿Seguro?": ["If you reject it, the table goes into dispute and the organizer will resolve it. Are you sure?", "Hvis du afviser det, bliver bordet omstridt, og arrangøren afgør det. Er du sikker?", "Wenn du es ablehnst, wird der Tisch strittig und der Veranstalter klärt es. Bist du sicher?"],
    "Responde en el aviso de arriba.": ["Answer in the notice above.", "Svar i beskeden ovenfor.", "Antworte im Hinweis oben."],
    "Confirmado por los dos.": ["Confirmed by both players.", "Bekræftet af begge.", "Von beiden Spielern bestätigt."],
    "No hay acuerdo con el resultado. El organizador pasará por vuestra mesa para resolverlo.": ["You don't agree on the result. The organizer will come to your table to resolve it.", "I er ikke enige om resultatet. Arrangøren kommer forbi jeres bord for at afgøre det.", "Ihr seid euch über das Ergebnis nicht einig. Der Veranstalter kommt an euren Tisch, um es zu klären."],
    "No hay acuerdo con el resultado: el organizador pasará por tu mesa.": ["You don't agree on the result: the organizer will come to your table.", "I er ikke enige om resultatet: arrangøren kommer forbi dit bord.", "Ihr seid euch über das Ergebnis nicht einig: Der Veranstalter kommt an euren Tisch."],
    "Confirma el resultado": ["Confirm the result", "Bekræft resultatet", "Bestätige das Ergebnis"],
    "Tu rival ha confirmado el resultado.": ["Your opponent has confirmed the result.", "Din modstander har bekræftet resultatet.", "Dein Gegner hat das Ergebnis bestätigt."],
    "Resultado confirmado.": ["Result confirmed.", "Resultat bekræftet.", "Ergebnis bestätigt."],
    "Resultado confirmado por ambos.": ["Result confirmed by both players.", "Resultat bekræftet af begge.", "Ergebnis von beiden Spielern bestätigt."],
    "Rechazado. El organizador lo revisará.": ["Rejected. The organizer will review it.", "Afvist. Arrangøren ser på det.", "Abgelehnt. Der Veranstalter prüft es."],
    "Enviarlo ahora": ["Send it now", "Send det nu", "Jetzt senden"],
    "No se ha podido enviar.": ["Could not send.", "Kunne ikke sende.", "Konnte nicht gesendet werden."],
    "Sin conexión: no se ha enviado tu respuesta. Vuelve a intentarlo.": ["No connection: your answer was not sent. Try again.", "Ingen forbindelse: dit svar blev ikke sendt. Prøv igen.", "Keine Verbindung: Deine Antwort wurde nicht gesendet. Versuch es noch einmal."],
    "Esa mesa no es tuya": ["That table isn't yours", "Det bord er ikke dit", "Dieser Tisch ist nicht deiner"],
    "Esta mesa esta en disputa. Tiene que resolverla el organizador.": ["This table is in dispute. The organizer has to resolve it.", "Dette bord er omstridt. Arrangøren skal afgøre det.", "Dieser Tisch ist strittig. Der Veranstalter muss es klären."],
    "Esta mesa ya tiene resultado confirmado. Si es un error, avisa al organizador.": ["This table already has a confirmed result. If it's a mistake, tell the organizer.", "Dette bord har allerede et bekræftet resultat. Hvis det er en fejl, så sig det til arrangøren.", "Dieser Tisch hat schon ein bestätigtes Ergebnis. Wenn es ein Fehler ist, sag dem Veranstalter Bescheid."],
    "Ese resultado acaba de confirmarse. Recarga la pantalla.": ["That result was just confirmed. Reload the screen.", "Det resultat er netop blevet bekræftet. Genindlæs skærmen.", "Dieses Ergebnis wurde gerade bestätigt. Lade die Seite neu."],
    "Has rechazado el resultado. El organizador lo resolvera en vuestra mesa.": ["You rejected the result. The organizer will resolve it at your table.", "Du har afvist resultatet. Arrangøren afgør det ved jeres bord.", "Du hast das Ergebnis abgelehnt. Der Veranstalter klärt es an eurem Tisch."],
    "Hay desacuerdo con el resultado. El organizador tiene que resolverlo.": ["There is a disagreement about the result. The organizer has to resolve it.", "Der er uenighed om resultatet. Arrangøren skal afgøre det.", "Es gibt Uneinigkeit über das Ergebnis. Der Veranstalter muss es klären."],
    "Tiene que confirmarlo tu rival, no tu": ["Your opponent has to confirm it, not you", "Det er din modstander, der skal bekræfte det, ikke dig", "Das muss dein Gegner bestätigen, nicht du"],
    "Tienes bye esta ronda: no hay resultado que comunicar": ["You have a bye this round: there is no result to report", "Du har bye i denne runde: der er intet resultat at indberette", "Du hast in dieser Runde ein Bye: Es gibt kein Ergebnis zu melden"],
    "Tu rival ha comunicado el resultado en el mismo momento. Revisalo y confirmalo.": ["Your opponent reported the result at the same moment. Check it and confirm it.", "Din modstander indberettede resultatet i samme øjeblik. Tjek det og bekræft det.", "Dein Gegner hat das Ergebnis im selben Moment gemeldet. Prüfe es und bestätige es."],
    "Tu rival ya ha comunicado el resultado. Confirmalo o rechazalo en vez de enviar otro.": ["Your opponent has already reported the result. Confirm or reject it instead of sending another one.", "Din modstander har allerede indberettet resultatet. Bekræft eller afvis det i stedet for at sende et nyt.", "Dein Gegner hat das Ergebnis schon gemeldet. Bestätige oder lehne es ab, statt ein weiteres zu senden."],
    "Ya comunicaste un resultado distinto y tu rival aun no lo ha respondido. Pidele que lo rechace para corregirlo.": ["You already reported a different result and your opponent hasn't answered yet. Ask them to reject it so you can correct it.", "Du har allerede indberettet et andet resultat, og din modstander har ikke svaret endnu. Bed om at få det afvist, så du kan rette det.", "Du hast schon ein anderes Ergebnis gemeldet und dein Gegner hat noch nicht geantwortet. Bitte ihn, es abzulehnen, damit du es korrigieren kannst."],
    "No tienes ninguna mesa abierta en este momento": ["You don't have an open table right now", "Du har ikke noget åbent bord lige nu", "Du hast gerade keinen offenen Tisch"],
    "En eliminatorias no puede haber empate. Aplicad el procedimiento de turnos adicionales y avisad al organizador si hace falta.": ["There are no draws in the knockout stage. Apply the extra turns procedure and call the organizer if needed.", "Der kan ikke spilles uafgjort i knockout-runderne. Brug proceduren med ekstra ture, og tilkald arrangøren, hvis det er nødvendigt.", "In der K.-o.-Phase gibt es kein Unentschieden. Wendet das Verfahren für Zusatzzüge an und ruft bei Bedarf den Veranstalter."],
    "Indica cuantos juegos gano cada uno": ["Enter how many games each player won", "Angiv hvor mange spil hver spiller vandt", "Gib ein, wie viele Spiele jeder gewonnen hat"],
    "Demasiados juegos para una partida al mejor de tres": ["Too many games for a best-of-three match", "For mange spil til en bedst-af-tre-kamp", "Zu viele Spiele für ein Best-of-Three"],
    "Numero de juegos fuera de rango": ["Number of games out of range", "Antal spil uden for gyldigt interval", "Anzahl der Spiele außerhalb des gültigen Bereichs"],
    "Resultado no valido": ["Invalid result", "Ugyldigt resultat", "Ungültiges Ergebnis"],

    // Torneo y clasificacion
    "Tu torneo": ["Your tournament", "Din turnering", "Dein Turnier"],
    "Clasificación final": ["Final standings", "Endelig stilling", "Endwertung"],
    // Mis eventos e historial
    "Mis eventos": ["My events", "Mine begivenheder", "Meine Events"],
    "Próximamente": ["Coming up", "Kommer snart", "Demnächst"],
    "En juego": ["In progress", "I gang", "Läuft"],
    "Terminado": ["Finished", "Afsluttet", "Beendet"],
    "Tus partidas": ["Your matches", "Dine kampe", "Deine Matches"],
    "Victoria": ["Win", "Sejr", "Sieg"],
    "Derrota": ["Loss", "Nederlag", "Niederlage"],
    "Empate": ["Draw", "Uafgjort", "Unentschieden"],
    "Pendiente": ["Pending", "Afventer", "Ausstehend"],
    "En disputa": ["Disputed", "Omstridt", "Strittig"],
    "Anulada": ["Voided", "Annulleret", "Annulliert"],
    "Descansas esta ronda": ["You have a bye this round", "Du har bye i denne runde", "Du hast in dieser Runde ein Bye"],
    "Todavía no has jugado ninguna ronda.": ["You haven't played any rounds yet.", "Du har ikke spillet nogen runder endnu.", "Du hast noch keine Runde gespielt."],
    "Ver todas las mesas de cada ronda": ["See every table of each round", "Se alle borde i hver runde", "Alle Tische jeder Runde ansehen"],
    "Clasificación del suizo con puntos": ["Swiss standings with points", "Schweizerstilling med point", "Schweizer Wertung mit Punkten"],
    "Clasificación provisional": ["Provisional standings", "Foreløbig stilling", "Vorläufige Wertung"],
    "V-E-D: victorias, empates y derrotas.": ["W-D-L: wins, draws and losses.", "V-U-T: sejre, uafgjorte og tab.", "S-U-N: Siege, Unentschieden und Niederlagen."],
    "¡Has ganado el torneo!": ["You won the tournament!", "Du har vundet turneringen!", "Du hast das Turnier gewonnen!"],
    "gana el torneo": ["wins the tournament", "vinder turneringen", "gewinnt das Turnier"],
    "finalista": ["finalist", "finalist", "Finalist"],
    "semifinalista": ["semifinalist", "semifinalist", "Halbfinalist"],
    "cuartofinalista": ["quarterfinalist", "kvartfinalist", "Viertelfinalist"],
    "puntos": ["points", "point", "Punkte"],
    "puntos del suizo": ["Swiss points", "point i schweizerrunderne", "Punkte im Schweizer System"],
    "V-E-D": ["W-D-L", "V-U-T", "S-U-N"],
    "V-E-D del suizo": ["Swiss W-D-L", "V-U-T i schweizerrunderne", "S-U-N im Schweizer System"],
    "puesto oculto": ["position hidden", "placering skjult", "Platz verborgen"],
    "El organizador ha ocultado la clasificacion provisional.": ["The organizer has hidden the provisional standings.", "Arrangøren har skjult den foreløbige stilling.", "Der Veranstalter hat die vorläufige Wertung ausgeblendet."],

    // Foto para el photocall y retrato
    "Tu foto para el photocall": ["Your photo for the photocall", "Dit billede til photocall", "Dein Foto für das Photocall"],
    "Opcional. Con ella te reconoceremos en las fotos del photocall y el pintor de la corte hará tu retrato de Shandalar con inteligencia artificial, como la criatura que te toque en el quiz. Nunca sirve para entrar ni para nada más.": ["Optional. We'll use it to recognize you in the photocall pictures, and the court painter will make your Shandalar portrait with artificial intelligence, as the creature you get in the quiz. It is never used to log in or for anything else.", "Valgfrit. Vi bruger det til at genkende dig på billederne fra photocall, og hofmaleren laver dit Shandalar-portræt med kunstig intelligens som det væsen, du får i quizzen. Det bruges aldrig til at logge ind eller til andet.", "Freiwillig. Wir nutzen es, um dich auf den Photocall-Fotos zu erkennen, und der Hofmaler malt mit künstlicher Intelligenz dein Shandalar-Porträt als die Kreatur, die du im Quiz bekommst. Es wird nie zum Anmelden oder für etwas anderes verwendet."],
    "Acepto que se use mi foto para el photocall y para crear mi retrato con IA": ["I agree that my photo may be used for the photocall and to create my AI portrait", "Jeg accepterer, at mit billede bruges til photocall og til at lave mit AI-portræt", "Ich bin einverstanden, dass mein Foto für das Photocall und für mein KI-Porträt verwendet wird"],
    "Y que mi retrato se publique en el grupo de WhatsApp del evento (opcional)": ["And that my portrait may be posted in the event's WhatsApp group (optional)", "Og at mit portræt deles i begivenhedens WhatsApp-gruppe (valgfrit)", "Und dass mein Porträt in der WhatsApp-Gruppe des Events gepostet werden darf (freiwillig)"],
    "Hacerme una foto": ["Take a photo of me", "Tag et billede af mig", "Mach ein Foto von mir"],
    "Elegir una de la galería": ["Choose one from the gallery", "Vælg et fra galleriet", "Eins aus der Galerie wählen"],
    "Hacerme otra foto": ["Take another photo of me", "Tag et nyt billede af mig", "Mach noch ein Foto von mir"],
    "Elegir otra de la galería": ["Choose another from the gallery", "Vælg et andet fra galleriet", "Ein anderes aus der Galerie wählen"],
    "Borrar mi foto": ["Delete my photo", "Slet mit billede", "Mein Foto löschen"],
    "Publicar mi retrato de Shandalar en el grupo de WhatsApp del evento": ["Post my Shandalar portrait in the event's WhatsApp group", "Del mit Shandalar-portræt i begivenhedens WhatsApp-gruppe", "Mein Shandalar-Porträt in der WhatsApp-Gruppe des Events posten"],
    "Tu foto": ["Your photo", "Dit billede", "Dein Foto"],
    "Recibida. La revisaremos antes del photocall.": ["Received. We'll check it before the photocall.", "Modtaget. Vi tjekker det før photocall.", "Erhalten. Wir prüfen es vor dem Photocall."],
    "Lista para el photocall.": ["Ready for the photocall.", "Klar til photocall.", "Bereit für das Photocall."],
    "Esta no nos sirve: haz otra con la cara bien visible y sin nadie más.": ["This one won't work: take another with your face clearly visible and nobody else in it.", "Det her kan vi ikke bruge: tag et nyt, hvor dit ansigt ses tydeligt, og ingen andre er med.", "Dieses geht leider nicht: Mach ein anderes, auf dem dein Gesicht gut zu sehen ist und niemand sonst drauf ist."],
    "Marca primero que aceptas que se use tu foto.": ["First tick that you agree to your photo being used.", "Sæt først flueben ved, at du accepterer, at dit billede bruges.", "Bestätige zuerst, dass du mit der Verwendung deines Fotos einverstanden bist."],
    "Subiendo tu foto…": ["Uploading your photo…", "Uploader dit billede…", "Dein Foto wird hochgeladen…"],
    "Foto guardada. ¡Gracias!": ["Photo saved. Thank you!", "Billede gemt. Tak!", "Foto gespeichert. Danke!"],
    "Foto borrada.": ["Photo deleted.", "Billede slettet.", "Foto gelöscht."],
    "Se borrarán tu foto y tu retrato de Shandalar, y dejarán de usarse. Lo que ya se haya publicado en el grupo no se puede borrar desde aquí. ¿Seguir?": ["Your photo and your Shandalar portrait will be deleted and no longer used. Anything already posted in the group can't be deleted from here. Continue?", "Dit billede og dit Shandalar-portræt slettes og bruges ikke længere. Det, der allerede er delt i gruppen, kan ikke slettes herfra. Fortsæt?", "Dein Foto und dein Shandalar-Porträt werden gelöscht und nicht mehr verwendet. Was schon in der Gruppe gepostet wurde, kann von hier aus nicht gelöscht werden. Weiter?"],
    "Tu retrato se publicará en el grupo cuando esté listo.": ["Your portrait will be posted in the group when it's ready.", "Dit portræt deles i gruppen, når det er klar.", "Dein Porträt wird in der Gruppe gepostet, sobald es fertig ist."],
    "Tu retrato no se publicará. Lo que ya se envió no se puede borrar del grupo.": ["Your portrait won't be posted. Anything already sent can't be deleted from the group.", "Dit portræt deles ikke. Det, der allerede er sendt, kan ikke slettes fra gruppen.", "Dein Porträt wird nicht gepostet. Was schon gesendet wurde, kann nicht aus der Gruppe gelöscht werden."],
    "Hecho: tu retrato se compartirá en el grupo.": ["Done: your portrait will be shared in the group.", "Klaret: dit portræt deles i gruppen.", "Erledigt: Dein Porträt wird in der Gruppe geteilt."],
    "Hecho: tu retrato no se compartirá. Lo que ya se envió no se puede borrar del grupo.": ["Done: your portrait won't be shared. Anything already sent can't be deleted from the group.", "Klaret: dit portræt deles ikke. Det, der allerede er sendt, kan ikke slettes fra gruppen.", "Erledigt: Dein Porträt wird nicht geteilt. Was schon gesendet wurde, kann nicht aus der Gruppe gelöscht werden."],
    "Eso no es una imagen": ["That isn't an image", "Det er ikke et billede", "Das ist kein Bild"],
    "La foto es demasiado pequeña": ["The photo is too small", "Billedet er for lille", "Das Foto ist zu klein"],
    "No se pudo procesar la foto": ["The photo could not be processed", "Billedet kunne ikke behandles", "Das Foto konnte nicht verarbeitet werden"],
    "No se pudo leer la foto": ["The photo could not be read", "Billedet kunne ikke læses", "Das Foto konnte nicht gelesen werden"],
    "No se pudo subir la foto": ["The photo could not be uploaded", "Billedet kunne ikke uploades", "Das Foto konnte nicht hochgeladen werden"],
    "No se pudo borrar la foto": ["The photo could not be deleted", "Billedet kunne ikke slettes", "Das Foto konnte nicht gelöscht werden"],
    "No se pudo guardar": ["Could not save", "Kunne ikke gemme", "Konnte nicht gespeichert werden"],
    "No se ha podido guardar": ["Could not save", "Kunne ikke gemme", "Konnte nicht gespeichert werden"],
    "Tu retrato de Shandalar": ["Your Shandalar portrait", "Dit Shandalar-portræt", "Dein Shandalar-Porträt"],
    "Tu retrato": ["Your portrait", "Dit portræt", "Dein Porträt"],
    "Tu retrato está listo.": ["Your portrait is ready.", "Dit portræt er klar.", "Dein Porträt ist fertig."],
    "El pintor de la corte está pintando tu retrato…": ["The court painter is painting your portrait…", "Hofmaleren maler dit portræt…", "Der Hofmaler malt gerade dein Porträt…"],
    "El pintor de la corte no ha podido terminar tu retrato. La organización lo revisará.": ["The court painter couldn't finish your portrait. The organizers will look into it.", "Hofmaleren kunne ikke gøre dit portræt færdigt. Arrangørerne ser på det.", "Der Hofmaler konnte dein Porträt nicht fertigstellen. Die Veranstalter kümmern sich darum."],
    "Compartir mi retrato en el grupo de WhatsApp del evento": ["Share my portrait in the event's WhatsApp group", "Del mit portræt i begivenhedens WhatsApp-gruppe", "Mein Porträt in der WhatsApp-Gruppe des Events teilen"],
    "Solo lo ves tú y la organización.": ["Only you and the organizers can see it.", "Kun du og arrangørerne kan se det.", "Nur du und die Veranstalter können es sehen."],
    "Ya está publicado en el grupo del evento.": ["It has already been posted in the event group.", "Det er allerede delt i begivenhedens gruppe.", "Es wurde schon in der Event-Gruppe gepostet."],
    "Saldrá en el grupo del evento en breve.": ["It will appear in the event group shortly.", "Det dukker snart op i begivenhedens gruppe.", "Es erscheint gleich in der Event-Gruppe."],
    "Se publicará en el grupo del evento.": ["It will be posted in the event group.", "Det bliver delt i begivenhedens gruppe.", "Es wird in der Event-Gruppe gepostet."],
    "tu criatura": ["your creature", "dit væsen", "deine Kreatur"],
    "Tu retrato aún no está listo": ["Your portrait isn't ready yet", "Dit portræt er ikke klar endnu", "Dein Porträt ist noch nicht fertig"],
    "Para subir tu foto tienes que aceptar que se use en el photocall": ["To upload your photo you have to agree to it being used for the photocall", "For at uploade dit billede skal du acceptere, at det bruges til photocall", "Um dein Foto hochzuladen, musst du der Verwendung für das Photocall zustimmen"],
    "Indica si quieres compartir tu retrato": ["Say whether you want to share your portrait", "Angiv om du vil dele dit portræt", "Sag, ob du dein Porträt teilen möchtest"],
    "Has subido muchas fotos seguidas. Espera un rato antes de probar otra.": ["You've uploaded many photos in a row. Wait a while before trying another.", "Du har uploadet mange billeder i træk. Vent lidt, før du prøver et nyt.", "Du hast viele Fotos hintereinander hochgeladen. Warte eine Weile, bevor du ein weiteres versuchst."],
    "La foto es demasiado pequena para reconocer una cara": ["The photo is too small to recognize a face", "Billedet er for lille til at genkende et ansigt", "Das Foto ist zu klein, um ein Gesicht zu erkennen"],
    "La foto pesa demasiado (maximo 1,5 MB)": ["The photo is too large (maximum 1.5 MB)", "Billedet er for stort (maks. 1,5 MB)", "Das Foto ist zu groß (maximal 1,5 MB)"],
    "La imagen esta danada o no es un JPEG valido": ["The image is damaged or isn't a valid JPEG", "Billedet er beskadiget eller ikke en gyldig JPEG", "Das Bild ist beschädigt oder kein gültiges JPEG"],
    "El JPEG está dañado": ["The JPEG is damaged", "JPEG-filen er beskadiget", "Das JPEG ist beschädigt"],
    "No se recibió ninguna imagen": ["No image was received", "Der blev ikke modtaget noget billede", "Es ist kein Bild angekommen"],
    "No se recibio ninguna imagen": ["No image was received", "Der blev ikke modtaget noget billede", "Es ist kein Bild angekommen"],
    "Envia la foto como image/jpeg": ["Send the photo as image/jpeg", "Send billedet som image/jpeg", "Sende das Foto als image/jpeg"],
    "Foto no encontrada": ["Photo not found", "Billedet blev ikke fundet", "Foto nicht gefunden"],
    "Sin foto": ["No photo", "Intet billede", "Kein Foto"],

    // Fotos del mazo
    "Fotos de tu mazo": ["Photos of your deck", "Billeder af dit deck", "Fotos von deinem Deck"],
    "Foto de tu mazo": ["Photo of your deck", "Billede af dit deck", "Foto von deinem Deck"],
    "Nombre del mazo (opcional)": ["Deck name (optional)", "Deckets navn (valgfrit)", "Name des Decks (freiwillig)"],
    "Acepto que esta foto se publique en la galería de la web del club": ["I agree that this photo may be published in the club website's gallery", "Jeg accepterer, at billedet offentliggøres i galleriet på klubbens hjemmeside", "Ich bin einverstanden, dass dieses Foto in der Galerie der Vereinswebsite veröffentlicht wird"],
    "Hacer una foto": ["Take a photo", "Tag et billede", "Foto machen"],
    "Elegir de la galería": ["Choose from gallery", "Vælg fra galleriet", "Aus der Galerie wählen"],
    "Marca primero que aceptas que se publique.": ["First tick that you agree to it being published.", "Sæt først flueben ved, at du accepterer, at det offentliggøres.", "Bestätige zuerst, dass du mit der Veröffentlichung einverstanden bist."],
    "Subiendo la foto de tu mazo…": ["Uploading the photo of your deck…", "Uploader billedet af dit deck…", "Das Foto deines Decks wird hochgeladen…"],
    "Foto de tu mazo guardada.": ["Deck photo saved.", "Billedet af dit deck er gemt.", "Deck-Foto gespeichert."],
    "¿Borrar esta foto de tu mazo?": ["Delete this photo of your deck?", "Slet dette billede af dit deck?", "Dieses Foto deines Decks löschen?"],
    "Pasará a la galería al terminar el evento": ["It will go to the gallery when the event ends", "Det kommer i galleriet, når begivenheden slutter", "Es kommt in die Galerie, wenn das Event endet"],
    "La organización no la publicará": ["The organizers won't publish it", "Arrangørerne offentliggør det ikke", "Die Veranstalter veröffentlichen es nicht"],
    "Ya está en la galería de la web": ["It's already in the website gallery", "Det er allerede i galleriet på hjemmesiden", "Es ist schon in der Galerie der Website"],
    "Borrar": ["Delete", "Slet", "Löschen"],
    "Para subir la foto tienes que aceptar que se publique en la galería de la web": ["To upload the photo you have to agree to it being published in the website gallery", "For at uploade billedet skal du acceptere, at det offentliggøres i galleriet på hjemmesiden", "Um das Foto hochzuladen, musst du der Veröffentlichung in der Galerie der Website zustimmen"],
    "Este evento ya está cerrado: no admite fotos nuevas": ["This event is closed: no new photos are accepted", "Denne begivenhed er lukket: der modtages ikke flere billeder", "Dieses Event ist abgeschlossen: Es werden keine neuen Fotos angenommen"],
    "Esta foto ya está en la galería de la web. Pide a la organización que la quite.": ["This photo is already in the website gallery. Ask the organizers to remove it.", "Billedet er allerede i galleriet på hjemmesiden. Bed arrangørerne om at fjerne det.", "Dieses Foto ist schon in der Galerie der Website. Bitte die Veranstalter, es zu entfernen."],

    // Concurso de mazo original
    "Concurso de mazo original": ["Most original deck contest", "Konkurrence om det mest originale deck", "Wettbewerb um das originellste Deck"],
    "¿Tu mazo es el más original? Apúntate y sube fotos de tu mazo. Solo las verá la organización, que votará el mazo más original.": ["Is your deck the most original? Sign up and upload photos of your deck. Only the organizers will see them, and they will vote for the most original deck.", "Er dit deck det mest originale? Tilmeld dig og upload billeder af dit deck. Kun arrangørerne ser dem, og de stemmer om det mest originale deck.", "Ist dein Deck das originellste? Melde dich an und lade Fotos deines Decks hoch. Nur die Veranstalter sehen sie und stimmen über das originellste Deck ab."],
    "días": ["days", "dage", "Tage"],
    "horas": ["hours", "timer", "Stunden"],
    "min": ["min", "min", "Min."],
    "seg": ["sec", "sek", "Sek."],
    "Nombre de tu mazo (opcional)": ["Your deck's name (optional)", "Dit decks navn (valgfrit)", "Name deines Decks (freiwillig)"],
    "Me apunto al concurso": ["Sign me up for the contest", "Tilmeld mig konkurrencen", "Melde mich zum Wettbewerb an"],
    "¡Apuntado! Ahora sube las fotos de tu mazo.": ["You're in! Now upload the photos of your deck.", "Du er tilmeldt! Upload nu billederne af dit deck.", "Du bist dabei! Lade jetzt die Fotos deines Decks hoch."],
    "Estás apuntado.": ["You're signed up.", "Du er tilmeldt.", "Du bist angemeldet."],
    "Foto de tu mazo para el concurso": ["Photo of your deck for the contest", "Billede af dit deck til konkurrencen", "Foto deines Decks für den Wettbewerb"],
    "Todavía no has subido ninguna foto: sin fotos la organización no podrá ver tu mazo.": ["You haven't uploaded any photos yet: without photos the organizers can't see your deck.", "Du har ikke uploadet nogen billeder endnu: uden billeder kan arrangørerne ikke se dit deck.", "Du hast noch keine Fotos hochgeladen: Ohne Fotos können die Veranstalter dein Deck nicht sehen."],
    "No subiste ninguna foto.": ["You didn't upload any photos.", "Du uploadede ingen billeder.", "Du hast keine Fotos hochgeladen."],
    "No te apuntaste al concurso.": ["You didn't sign up for the contest.", "Du tilmeldte dig ikke konkurrencen.", "Du hast dich nicht zum Wettbewerb angemeldet."],
    "Cambiar el nombre del mazo": ["Change the deck name", "Skift deckets navn", "Namen des Decks ändern"],
    "Nombre de tu mazo:": ["Your deck's name:", "Dit decks navn:", "Name deines Decks:"],
    "Nombre guardado.": ["Name saved.", "Navn gemt.", "Name gespeichert."],
    "Retirarme del concurso": ["Withdraw from the contest", "Træk mig fra konkurrencen", "Vom Wettbewerb zurücktreten"],
    "¿Retirarte del concurso? Se borrarán las fotos que hayas subido.": ["Withdraw from the contest? The photos you uploaded will be deleted.", "Trække dig fra konkurrencen? De billeder, du har uploadet, bliver slettet.", "Vom Wettbewerb zurücktreten? Die hochgeladenen Fotos werden gelöscht."],
    "Te has retirado del concurso.": ["You have withdrawn from the contest.", "Du har trukket dig fra konkurrencen.", "Du bist vom Wettbewerb zurückgetreten."],
    "Foto guardada para el concurso.": ["Photo saved for the contest.", "Billede gemt til konkurrencen.", "Foto für den Wettbewerb gespeichert."],
    "¿Borrar esta foto del concurso?": ["Delete this contest photo?", "Slet dette konkurrencebillede?", "Dieses Wettbewerbsfoto löschen?"],
    "Apúntate primero al concurso": ["Sign up for the contest first", "Tilmeld dig konkurrencen først", "Melde dich zuerst zum Wettbewerb an"],
    "El plazo del concurso ya ha terminado": ["The contest deadline has passed", "Fristen for konkurrencen er udløbet", "Die Frist für den Wettbewerb ist abgelaufen"],
    "No hay concurso de mazos en este evento": ["There is no deck contest at this event", "Der er ingen deck-konkurrence ved denne begivenhed", "Bei diesem Event gibt es keinen Deck-Wettbewerb"],
    "Sin conexión. Vuelve a intentarlo.": ["No connection. Try again.", "Ingen forbindelse. Prøv igen.", "Keine Verbindung. Versuch es noch einmal."],
    "Sin conexión. Vuelve a intentarlo en un momento.": ["No connection. Try again in a moment.", "Ingen forbindelse. Prøv igen om lidt.", "Keine Verbindung. Versuch es gleich noch einmal."],

    // Quiz
    "Los enigmas del sabio": ["The sage's riddles", "Vismandens gåder", "Die Rätsel des Weisen"],
    "Diez enigmas sobre cartas, como los de Shandalar. Se cronometra, solo sabrás tus aciertos al final y de ellos depende la criatura que serás en el evento.": ["Ten riddles about cards, like the ones in Shandalar. You're timed, you only find out your score at the end, and it decides which creature you'll be at the event.", "Ti gåder om kort, ligesom i Shandalar. Der tages tid, du får først dit resultat at vide til sidst, og det afgør, hvilket væsen du bliver ved begivenheden.", "Zehn Rätsel über Karten, wie in Shandalar. Die Zeit läuft, dein Ergebnis erfährst du erst am Ende, und es entscheidet, welche Kreatur du beim Event sein wirst."],
    "Aceptar el desafío": ["Accept the challenge", "Tag imod udfordringen", "Nimm die Herausforderung an"],
    "Desplegando el pergamino…": ["Unrolling the scroll…", "Ruller pergamentet ud…", "Die Schriftrolle wird entrollt…"],
    "Un anciano de mirada antigua te cierra el paso en el camino de Shandalar. «Nadie cruza sin responder a mis diez enigmas», dice. «Y según lo que sepas de las cartas, así será la criatura en la que te convertirás.»": ["An old man with ancient eyes blocks your path on the road to Shandalar. “No one passes without answering my ten riddles,” he says. “And what you know of the cards will decide the creature you become.”", "En gammel mand med ældgamle øjne spærrer din vej på landevejen i Shandalar. »Ingen kommer forbi uden at svare på mine ti gåder,« siger han. »Og det, du ved om kortene, afgør, hvilket væsen du bliver til.«", "Ein alter Mann mit uralten Augen versperrt dir auf dem Weg nach Shandalar den Weg. „Niemand kommt vorbei, ohne meine zehn Rätsel zu beantworten“, sagt er. „Und was du über die Karten weißt, entscheidet, welche Kreatur du wirst.“"],
    "Diez enigmas sobre cartas, elegidos al azar.": ["Ten riddles about cards, chosen at random.", "Ti gåder om kort, valgt tilfældigt.", "Zehn zufällig ausgewählte Rätsel über Karten."],
    "El reloj empieza al aceptar y no se detiene.": ["The clock starts when you accept and doesn't stop.", "Uret starter, når du accepterer, og stopper ikke.", "Die Uhr startet, wenn du annimmst, und hält nicht an."],
    "No sabrás si aciertas hasta el final.": ["You won't know if you're right until the end.", "Du får først at vide, om du har ret, til sidst.", "Ob du richtig liegst, erfährst du erst am Ende."],
    "Solo hay un intento.": ["You only get one attempt.", "Du har kun ét forsøg.", "Du hast nur einen Versuch."],
    "Consultando al sabio…": ["Consulting the sage…", "Spørger vismanden…", "Der Weise wird befragt…"],
    "El sabio no responde.": ["The sage doesn't answer.", "Vismanden svarer ikke.", "Der Weise antwortet nicht."],
    "El quiz todavía no está abierto. Vuelve más tarde.": ["The quiz isn't open yet. Come back later.", "Quizzen er ikke åben endnu. Kom tilbage senere.", "Das Quiz ist noch nicht geöffnet. Komm später wieder."],
    "Sin conexión: el quiz no ha empezado. Vuelve a intentarlo.": ["No connection: the quiz hasn't started. Try again.", "Ingen forbindelse: quizzen er ikke startet. Prøv igen.", "Keine Verbindung: Das Quiz hat nicht begonnen. Versuch es noch einmal."],
    "No se ha podido empezar.": ["Could not start.", "Kunne ikke starte.", "Konnte nicht starten."],
    "Sin conexión: tu respuesta no ha llegado. Tócala otra vez.": ["No connection: your answer didn't arrive. Tap it again.", "Ingen forbindelse: dit svar nåede ikke frem. Tryk på det igen.", "Keine Verbindung: Deine Antwort ist nicht angekommen. Tippe sie noch einmal an."],
    "No se ha podido guardar la respuesta.": ["Could not save the answer.", "Kunne ikke gemme svaret.", "Die Antwort konnte nicht gespeichert werden."],
    "Ver el resultado": ["See the result", "Se resultatet", "Ergebnis ansehen"],
    "El sabio ha hablado": ["The sage has spoken", "Vismanden har talt", "Der Weise hat gesprochen"],
    "acierto": ["correct answer", "rigtigt svar", "richtige Antwort"],
    "aciertos": ["correct answers", "rigtige svar", "richtige Antworten"],
    "Tu destino en Shandalar:": ["Your fate in Shandalar:", "Din skæbne i Shandalar:", "Dein Schicksal in Shandalar:"],
    "Tus enigmas": ["Your riddles", "Dine gåder", "Deine Rätsel"],
    "¡Correcto!": ["Correct!", "Rigtigt!", "Richtig!"],
    "Incorrecto": ["Wrong", "Forkert", "Falsch"],
    "Tu respuesta:": ["Your answer:", "Dit svar:", "Deine Antwort:"],
    "La correcta era:": ["The right answer was:", "Det rigtige svar var:", "Die richtige Antwort war:"],
    "Volver a mi mesa": ["Back to my table", "Tilbage til mit bord", "Zurück zu meinem Tisch"],
    "Crónica de Shandalar": ["Chronicle of Shandalar", "Krønike fra Shandalar", "Chronik von Shandalar"],
    "Ilustración de una carta misteriosa": ["Artwork of a mysterious card", "Illustration af et mystisk kort", "Illustration einer geheimnisvollen Karte"],
    "Sencillo": ["Easy", "Let", "Leicht"],
    "Normal": ["Normal", "Normal", "Normal"],
    "Difícil": ["Hard", "Svær", "Schwer"],
    "Muy difícil": ["Very hard", "Meget svær", "Sehr schwer"],
    "Legendario": ["Legendary", "Legendarisk", "Legendär"],
    "Carne de cañón": ["Cannon fodder", "Kanonføde", "Kanonenfutter"],
    "Criatura humilde": ["Humble creature", "Ydmygt væsen", "Bescheidene Kreatur"],
    "Aventurero": ["Adventurer", "Eventyrer", "Abenteurer"],
    "Criatura poderosa": ["Mighty creature", "Mægtigt væsen", "Mächtige Kreatur"],
    "Élite": ["Elite", "Elite", "Elite"],
    "Leyenda del evento": ["Legend of the event", "Begivenhedens legende", "Legende des Events"],
    "¿Qué carta tiene este texto de reglas?": ["Which card has this rules text?", "Hvilket kort har denne regeltekst?", "Welche Karte hat diesen Regeltext?"],
    "¿De qué carta es esta ilustración?": ["Which card is this artwork from?", "Hvilket kort er denne illustration fra?", "Zu welcher Karte gehört diese Illustration?"],
    "¿Cuál de estas criaturas puede regenerarse?": ["Which of these creatures can regenerate?", "Hvilket af disse væsner kan regenerere?", "Welche dieser Kreaturen kann regenerieren?"],
    "¿Cuál de estas cartas cuesta": ["Which of these cards costs", "Hvilket af disse kort koster", "Welche dieser Karten kostet"],
    "Ya has respondido a este enigma": ["You've already answered this riddle", "Du har allerede svaret på denne gåde", "Dieses Rätsel hast du schon beantwortet"],
    "Falta la respuesta": ["The answer is missing", "Svaret mangler", "Die Antwort fehlt"],

    // Errores de acceso del servidor
    "Sesion no valida o caducada": ["Invalid or expired session", "Ugyldig eller udløbet session", "Ungültige oder abgelaufene Sitzung"],
    "Necesitas iniciar sesion": ["You need to log in", "Du skal logge ind", "Du musst dich anmelden"],
    "Tu acceso esta desactivado. Habla con el organizador.": ["Your access is disabled. Talk to the organizer.", "Din adgang er slået fra. Tal med arrangøren.", "Dein Zugang ist deaktiviert. Sprich mit dem Veranstalter."],
    "El evento no admite acceso ahora mismo": ["The event doesn't allow access right now", "Begivenheden giver ikke adgang lige nu", "Das Event erlaubt gerade keinen Zugang"],
    "Ahora mismo no hay ningun evento abierto.": ["There's no open event right now.", "Der er ingen åben begivenhed lige nu.", "Gerade ist kein Event geöffnet."],
    "No hay evento activo.": ["No active event.", "Ingen aktiv begivenhed.", "Kein aktives Event."],
    "Demasiados intentos desde esta conexion. Espera unos minutos.": ["Too many attempts from this connection. Wait a few minutes.", "For mange forsøg fra denne forbindelse. Vent et par minutter.", "Zu viele Versuche von dieser Verbindung. Warte ein paar Minuten."],

    // Listado de inscritos
    "Inscritos": ["Registered players", "Tilmeldte", "Angemeldete Spieler"],
    "Listado no disponible": ["List not available", "Listen er ikke tilgængelig", "Liste nicht verfügbar"],
    "Este enlace no existe o la organización ya no lo comparte.": ["This link doesn't exist or the organizers no longer share it.", "Linket findes ikke, eller arrangørerne deler det ikke længere.", "Dieser Link existiert nicht oder die Veranstalter teilen ihn nicht mehr."],
    "Este listado no existe o ya no se comparte": ["This list doesn't exist or is no longer shared", "Listen findes ikke eller deles ikke længere", "Diese Liste existiert nicht oder wird nicht mehr geteilt"],
    "Este listado ya no está disponible": ["This list is no longer available", "Listen er ikke længere tilgængelig", "Diese Liste ist nicht mehr verfügbar"],
    "Cargando…": ["Loading…", "Indlæser…", "Wird geladen…"],
    "¿Estás en la lista y te falta el teléfono? Pulsa «Poner mi teléfono» junto a tu nombre: la organización te mandará por WhatsApp tu enlace personal del evento. Los teléfonos no se muestran a nadie.": ["Are you on the list but missing your phone number? Tap “Add my phone” next to your name: the organizers will send you your personal event link on WhatsApp. Phone numbers are never shown to anyone.", "Står du på listen, men mangler dit telefonnummer? Tryk på »Tilføj min telefon« ud for dit navn: arrangørerne sender dig dit personlige link til begivenheden på WhatsApp. Telefonnumre vises aldrig for nogen.", "Du stehst auf der Liste, aber deine Telefonnummer fehlt? Tippe neben deinem Namen auf „Meine Nummer hinzufügen“: Die Veranstalter schicken dir deinen persönlichen Event-Link per WhatsApp. Telefonnummern werden niemandem angezeigt."],
    "Poner mi teléfono": ["Add my phone", "Tilføj min telefon", "Meine Nummer hinzufügen"],
    "✓ teléfono": ["✓ phone", "✓ telefon", "✓ Telefon"],
    "Tu teléfono (WhatsApp), p. ej. 600 123 456": ["Your phone (WhatsApp), e.g. +45 12 34 56 78", "Din telefon (WhatsApp), f.eks. +45 12 34 56 78", "Deine Nummer (WhatsApp), z. B. +49 151 2345 6789"],
    "Guardar mi teléfono": ["Save my phone", "Gem min telefon", "Meine Nummer speichern"],
    "¡Guardado! La organización te mandará tu enlace por WhatsApp.": ["Saved! The organizers will send you your link on WhatsApp.", "Gemt! Arrangørerne sender dig dit link på WhatsApp.", "Gespeichert! Die Veranstalter schicken dir deinen Link per WhatsApp."],
    "Sin prefijo se entiende un número español. Una vez guardado solo la organización puede cambiarlo.": ["Without a country code it's taken as a Spanish number (add +45, +44…). Once saved, only the organizers can change it.", "Uden landekode regnes det som et spansk nummer (skriv +45 foran). Når det er gemt, kan kun arrangørerne ændre det.", "Ohne Ländervorwahl gilt die Nummer als spanisch (füge +49, +45… hinzu). Einmal gespeichert, können nur die Veranstalter sie ändern."],
    "Ese teléfono no parece válido. Sin prefijo se entiende un número español.": ["That phone number doesn't look valid. Without a country code it's taken as a Spanish number.", "Det telefonnummer ser ikke gyldigt ud. Uden landekode regnes det som et spansk nummer.", "Diese Telefonnummer scheint nicht gültig zu sein. Ohne Ländervorwahl gilt sie als spanische Nummer."],
    "Ese jugador ya tiene teléfono. Si no es el correcto, avisa a la organización.": ["That player already has a phone number. If it's wrong, tell the organizers.", "Den spiller har allerede et telefonnummer. Hvis det er forkert, så sig det til arrangørerne.", "Dieser Spieler hat schon eine Telefonnummer. Wenn sie falsch ist, sag den Veranstaltern Bescheid."],
    "Ese jugador no está en el listado": ["That player isn't on the list", "Den spiller er ikke på listen", "Dieser Spieler steht nicht auf der Liste"],
    "Demasiados teléfonos desde esta conexión. Prueba más tarde o habla con la organización.": ["Too many phone numbers from this connection. Try later or talk to the organizers.", "For mange telefonnumre fra denne forbindelse. Prøv senere, eller tal med arrangørerne.", "Zu viele Telefonnummern von dieser Verbindung. Versuch es später oder sprich mit den Veranstaltern."],
    "No se ha podido guardar.": ["Could not save.", "Kunne ikke gemme.", "Konnte nicht gespeichert werden."],
    "Todavía no hay nadie inscrito.": ["Nobody has registered yet.", "Der er ikke nogen tilmeldte endnu.", "Es hat sich noch niemand angemeldet."],
    "Cambiar mi teléfono": ["Change my phone", "Skift min telefon", "Meine Nummer ändern"],
    "Prefijo del país": ["Country code", "Landekode", "Ländervorwahl"],
    "Tu teléfono (WhatsApp)": ["Your phone (WhatsApp)", "Din telefon (WhatsApp)", "Deine Nummer (WhatsApp)"],
    "Otro (+…)": ["Other (+…)", "Andet (+…)", "Andere (+…)"],
    "Elige el prefijo de tu país y escribe tu número. Si tu país no está, elige «Otro» y escríbelo con + delante.": ["Choose your country code and type your number. If your country isn't listed, choose “Other” and type it with + in front.", "Vælg din landekode og skriv dit nummer. Hvis dit land ikke er på listen, så vælg »Andet« og skriv det med + foran.", "Wähle deine Ländervorwahl und gib deine Nummer ein. Wenn dein Land nicht dabei ist, wähle „Andere“ und schreib sie mit + davor."],
    // Contador de vidas (contador.js)
    "Contador de vidas": ["Life counter", "Livstæller", "Lebenszähler"],
    "20 vidas cada uno. Toca la mitad izquierda para restar y la derecha para sumar; mantén pulsado para ir más rápido.": ["20 life each. Tap the left half to subtract and the right half to add; hold to go faster.", "20 liv hver. Tryk på venstre halvdel for at trække fra og højre halvdel for at lægge til; hold nede for at gå hurtigere.", "20 Leben für jeden. Tippe auf die linke Hälfte zum Abziehen und auf die rechte zum Hinzufügen; gedrückt halten geht schneller."],
    "Abrir el contador": ["Open the counter", "Åbn tælleren", "Zähler öffnen"],
    "Dentro, en las opciones, están las cartas de azar: Mana Clash, Bottle of Suleiman y las demás tiradas de moneda.": ["Inside, under options, you have the chance cards: Mana Clash, Bottle of Suleiman and the rest of the coin flips.", "Inde under indstillinger finder du chancekortene: Mana Clash, Bottle of Suleiman og de andre møntkast.", "Drinnen, unter Optionen, findest du die Zufallskarten: Mana Clash, Bottle of Suleiman und die übrigen Münzwürfe."],
    "Tú": ["You", "Dig", "Du"],
    "Rival": ["Opponent", "Modstander", "Gegner"],
    "Opciones": ["Options", "Indstillinger", "Optionen"],
    "Lanzar moneda": ["Flip a coin", "Slå plat og krone", "Münze werfen"],
    "Reiniciar a 20 vidas": ["Reset to 20 life", "Nulstil til 20 liv", "Auf 20 Leben zurücksetzen"],
    "Sonido: sí": ["Sound: on", "Lyd: til", "Ton: an"],
    "Sonido: no": ["Sound: off", "Lyd: fra", "Ton: aus"],
    "Seguir jugando": ["Keep playing", "Spil videre", "Weiterspielen"],
    "Tu fondo": ["Your background", "Din baggrund", "Dein Hintergrund"],
    "Fondo del rival": ["Opponent's background", "Modstanderens baggrund", "Hintergrund des Gegners"],
    "Mapa": ["Map", "Kort", "Karte"],
    "Llanuras": ["Plains", "Sletter", "Ebenen"],
    "Islas": ["Islands", "Øer", "Inseln"],
    "Pantano": ["Swamp", "Sump", "Sumpf"],
    "Montañas": ["Mountains", "Bjerge", "Berge"],
    "Bosque": ["Forest", "Skov", "Wald"],
    "Azul": ["Blue", "Blå", "Blau"],
    "Rosa": ["Pink", "Lyserød", "Rosa"],
    "¡Cara!": ["Heads!", "Plat!", "Kopf!"],
    "¡Cruz!": ["Tails!", "Krone!", "Zahl!"],
    "Toca la moneda para lanzarla otra vez": ["Tap the coin to flip it again", "Tryk på mønten for at slå igen", "Tippe auf die Münze, um sie erneut zu werfen"],
    "¿Empezar otra partida a 20 vidas?": ["Start a new game at 20 life?", "Start et nyt spil med 20 liv?", "Neues Spiel mit 20 Leben starten?"],
    "Restar una vida": ["Subtract one life", "Træk et liv fra", "Ein Leben abziehen"],
    "Sumar una vida": ["Add one life", "Læg et liv til", "Ein Leben hinzufügen"],
    "Derrotado": ["Defeated", "Besejret", "Besiegt"],
    // Cartas de azar del contador (cartas-azar.js)
    "Cartas de azar": ["Chance cards", "Chancekort", "Zufallskarten"],
    "Las cartas de Old School que piden tirar moneda.": ["The Old School cards that call for a coin flip.", "De Old School-kort, der kræver et møntkast.", "Die Old-School-Karten, für die man eine Münze wirft."],
    "Volver a las opciones": ["Back to options", "Tilbage til indstillinger", "Zurück zu den Optionen"],
    "Volver a las cartas": ["Back to the cards", "Tilbage til kortene", "Zurück zu den Karten"],
    "Otra tirada": ["Flip again", "Slå igen", "Nochmal werfen"],
    "Ganas la tirada": ["You win the flip", "Du vinder slaget", "Du gewinnst den Wurf"],
    "Pierdes la tirada": ["You lose the flip", "Du taber slaget", "Du verlierst den Wurf"],
    "Quitarme 5 vidas": ["Take 5 off my life", "Træk 5 fra mine liv", "Mir 5 Leben abziehen"],
    "Ficha de criatura artefacto incolora": ["Colorless artifact creature token", "Farveløs artefaktkreatur-token", "Farbloser Artefaktkreatur-Spielstein"],
    "Vuela": ["Flying", "Flyvende", "Fliegend"],
    "Cada uno toca su moneda": ["Each of you taps your own coin", "I trykker hver på jeres egen mønt", "Jeder tippt auf seine eigene Münze"],
    "Que vuele la otra": ["Now the other one", "Nu den anden", "Jetzt die andere"],
    "Falta tu moneda": ["Your coin is missing", "Din mønt mangler", "Deine Münze fehlt"],
    "Falta la del rival": ["The opponent's coin is missing", "Modstanderens mangler", "Die des Gegners fehlt"],
    "Otra vez: las dos monedas": ["Again: both coins", "Igen: begge mønter", "Nochmal: beide Münzen"],
    "Las dos cara: se acabó": ["Both heads: that's it", "Begge plat: så er det slut", "Beide Kopf: das war's"],
    "Apuntar en las vidas": ["Apply to the life totals", "Skriv det på livstallene", "Auf die Lebenspunkte anwenden"],
    "Otro Mana Clash": ["Another Mana Clash", "Endnu et Mana Clash", "Noch ein Mana Clash"],
    "Lanzar las dos": ["Flip both", "Slå begge", "Beide werfen"],
    "Descarte al azar": ["Random discard", "Tilfældigt afkast", "Zufälliges Abwerfen"],
    "Cartas en la mano": ["Cards in hand", "Kort på hånden", "Karten auf der Hand"],
    "Cuántas descarta": ["How many are discarded", "Hvor mange afkastes", "Wie viele abgeworfen werden"],
    "Sacar al azar": ["Draw them at random", "Udtræk tilfældigt", "Zufällig ziehen"],
    "Ordena la mano boca abajo de izquierda a derecha y descarta esas posiciones.": ["Lay the hand face down from left to right and discard those positions.", "Læg hånden med bagsiden opad fra venstre mod højre, og afkast de positioner.", "Lege die Hand verdeckt von links nach rechts und wirf diese Positionen ab."],
    "Una menos": ["One less", "En mindre", "Eins weniger"],
    "Una más": ["One more", "En mere", "Eins mehr"],
    "Los dos a la vez, tirada tras tirada, hasta que salgan dos caras": ["Both of you, flip after flip, until two heads come up", "Jer begge, slag efter slag, indtil der kommer to plat", "Beide, Wurf für Wurf, bis zweimal Kopf kommt"],
    "Cara, sale el Djinn 5/5 con vuelo; cruz, te hace 5 daños": ["Heads, a 5/5 flying Djinn; tails, 5 damage to you", "Plat, en 5/5 flyvende Djinn; krone, 5 skade til dig", "Kopf, ein 5/5 fliegender Djinn; Zahl, 5 Schaden für dich"],
    "Sale el Djinn de la botella.": ["The Djinn comes out of the bottle.", "Djinnen kommer ud af flasken.", "Der Djinn kommt aus der Flasche."],
    "La botella te hace 5 daños.": ["The bottle deals 5 damage to you.", "Flasken giver dig 5 skade.", "Die Flasche fügt dir 5 Schaden zu."],
    "Al atacar: si pierdes la tirada, sale del combate y se gira": ["On attack: if you lose the flip, it leaves combat and taps", "Ved angreb: taber du slaget, går den ud af kampen og tappes", "Beim Angriff: verlierst du den Wurf, verlässt er den Kampf und wird getappt"],
    "Ataca tan tranquilo: 6/3 a la cara.": ["It attacks just fine: 6/3 to the face.", "Den angriber uden videre: 6/3 i hovedet.", "Er greift seelenruhig an: 6/3 ins Gesicht."],
    "Sale del combate y se gira.": ["It leaves combat and taps.", "Den går ud af kampen og tappes.", "Er verlässt den Kampf und wird getappt."],
    "Al bloquear: si pierdes la tirada, no llega a bloquear": ["On block: if you lose the flip, it doesn't get to block", "Ved blok: taber du slaget, når den ikke at blokere", "Beim Blocken: verlierst du den Wurf, blockt er gar nicht"],
    "Bloquea sin problema: 3/6 aguantando.": ["It blocks just fine: a 3/6 holding the line.", "Den blokerer fint: en 3/6, der holder stand.", "Er blockt ohne Probleme: ein 3/6, der standhält."],
    "Sale del combate y no puede bloquear este turno. Lo que solo bloqueaba él se queda sin bloquear.": ["It leaves combat and can't block this turn. Anything it alone was blocking becomes unblocked.", "Den går ud af kampen og kan ikke blokere denne tur. Det, som kun den blokerede, bliver ublokeret.", "Er verlässt den Kampf und kann diesen Zug nicht blocken. Was nur er geblockt hat, gilt als ungeblockt."],
    "Girándolo: cara robas una carta, cruz contrarrestas un artefacto tuyo": ["Tap it: heads you draw a card, tails you counter an artifact of yours", "Tap den: plat trækker du et kort, krone modvirker du et af dine artefakter", "Tappen: Kopf ziehst du eine Karte, Zahl neutralisierst du ein eigenes Artefakt"],
    "Robas una carta.": ["You draw a card.", "Du trækker et kort.", "Du ziehst eine Karte."],
    "Contrarrestas un hechizo de artefacto tuyo.": ["You counter an artifact spell of yours.", "Du modvirker en af dine artefaktbesværgelser.", "Du neutralisierst einen eigenen Artefaktzauber."],
    "Pagando 1: cara, un Orco gana +2/+0; cruz, se queda en -0/-2": ["For 1: heads, an Orc gets +2/+0; tails, it gets -0/-2", "For 1: plat får en ork +2/+0; krone får den -0/-2", "Für 1: Kopf bekommt ein Ork +2/+0; Zahl bekommt er -0/-2"],
    "El Orco gana +2/+0 hasta el final del turno.": ["The Orc gets +2/+0 until end of turn.", "Orken får +2/+0 indtil slutningen af turen.", "Der Ork bekommt +2/+0 bis zum Ende des Zuges."],
    "El Orco se queda con -0/-2 hasta el final del turno.": ["The Orc gets -0/-2 until end of turn.", "Orken får -0/-2 indtil slutningen af turen.", "Der Ork bekommt -0/-2 bis zum Ende des Zuges."],
    "Le das vuelo; al final del turno, si pierdes la tirada, la sacrificas": ["You give it flying; at end of turn, if you lose the flip, you sacrifice it", "Du giver den flyvende; ved turens slutning ofrer du den, hvis du taber slaget", "Du gibst ihr Fliegend; am Zugende opferst du sie, wenn du den Wurf verlierst"],
    "La criatura se queda contigo.": ["The creature stays with you.", "Kreaturen bliver hos dig.", "Die Kreatur bleibt bei dir."],
    "Sacrificas la criatura.": ["You sacrifice the creature.", "Du ofrer kreaturen.", "Du opferst die Kreatur."],
    "La tirada es al principio del paso final del turno.": ["The flip happens at the beginning of the end step.", "Slaget sker i begyndelsen af sluttrinnet.", "Der Wurf erfolgt zu Beginn des Endsegments."],
    "Para Mind Twist y Hymn to Tourach: saca las cartas sin mirarlas": ["For Mind Twist and Hymn to Tourach: pick the cards without looking", "Til Mind Twist og Hymn to Tourach: udtræk kortene uden at se dem", "Für Mind Twist und Hymn to Tourach: die Karten ungesehen auswählen"],
    "Pon el teléfono con el prefijo de tu país: +34 España, +45 Dinamarca, +49 Alemania…": ["Enter your phone with your country code: +34 Spain, +45 Denmark, +49 Germany…", "Skriv dit telefonnummer med landekode: +34 Spanien, +45 Danmark, +49 Tyskland…", "Gib deine Nummer mit Ländervorwahl ein: +34 Spanien, +45 Dänemark, +49 Deutschland…"],
  };

  // Epitetos de las criaturas del quiz (functions/_lib/quiz/cronica.js).
  var EPITETOS = {
    "Ornithopter, un pájaro de latón que aletea con más fe que plumas": ["Ornithopter, a brass bird that flaps with more faith than feathers", "Ornithopter, en messingfugl, der flagrer med mere tro end fjer", "Ornithopter, ein Messingvogel, der mehr mit Glauben als mit Federn flattert"],
    "Goblin Balloon Brigade, la brigada que despega sin saber aterrizar": ["Goblin Balloon Brigade, the brigade that takes off without knowing how to land", "Goblin Balloon Brigade, brigaden der letter uden at vide, hvordan man lander", "Goblin Balloon Brigade, die Brigade, die abhebt, ohne landen zu können"],
    "Merfolk of the Pearl Trident, guardián de las aguas someras": ["Merfolk of the Pearl Trident, guardian of the shallow waters", "Merfolk of the Pearl Trident, vogter af det lave vand", "Merfolk of the Pearl Trident, Hüter der seichten Gewässer"],
    "Mons's Goblin Raiders, saqueadores con más ganas que colmillos": ["Mons's Goblin Raiders, raiders with more eagerness than fangs", "Mons's Goblin Raiders, plyndrere med mere iver end hugtænder", "Mons's Goblin Raiders, Plünderer mit mehr Eifer als Reißzähnen"],
    "Squire, escudero que sueña con una armadura propia": ["Squire, a squire who dreams of armour of his own", "Squire, en væbner, der drømmer om sin egen rustning", "Squire, ein Knappe, der von einer eigenen Rüstung träumt"],
    "Ironclaw Orcs, garras de hierro y peor carácter": ["Ironclaw Orcs, iron claws and a worse temper", "Ironclaw Orcs, jernkløer og et endnu værre temperament", "Ironclaw Orcs, eiserne Klauen und noch schlechtere Laune"],
    "Apprentice Wizard, con más maná que prudencia": ["Apprentice Wizard, with more mana than caution", "Apprentice Wizard, med mere mana end forsigtighed", "Apprentice Wizard, mit mehr Mana als Vorsicht"],
    "Llanowar Elves, hijos del bosque a los que nunca les falta maná": ["Llanowar Elves, children of the forest who never run short of mana", "Llanowar Elves, skovens børn, der aldrig mangler mana", "Llanowar Elves, Kinder des Waldes, denen nie das Mana ausgeht"],
    "Grizzly Bears, dos de fuerza y ninguna prisa": ["Grizzly Bears, two power and no hurry", "Grizzly Bears, to i styrke og ingen hast", "Grizzly Bears, zwei Stärke und keine Eile"],
    "Sengir Vampire, señor de la noche que se crece con cada caído": ["Sengir Vampire, lord of the night who grows with every fallen foe", "Sengir Vampire, nattens herre, der vokser for hver falden", "Sengir Vampire, Herr der Nacht, der mit jedem Gefallenen wächst"],
    "Serra Angel, que vuela, golpea y sigue en guardia": ["Serra Angel, who flies, strikes and stays on guard", "Serra Angel, der flyver, slår og stadig står vagt", "Serra Angel, der fliegt, zuschlägt und trotzdem Wache hält"],
    "Hypnotic Specter, la pesadilla que roba sueños y cartas": ["Hypnotic Specter, the nightmare that steals dreams and cards", "Hypnotic Specter, mareridtet der stjæler drømme og kort", "Hypnotic Specter, der Albtraum, der Träume und Karten stiehlt"],
    "Shivan Dragon, el fuego que no conoce techo": ["Shivan Dragon, the fire that knows no ceiling", "Shivan Dragon, ilden der ikke kender noget loft", "Shivan Dragon, das Feuer, das keine Grenze kennt"],
    "Merfolk Assassin, que asoma del agua solo para cobrarse una vida": ["Merfolk Assassin, who surfaces only to claim a life", "Merfolk Assassin, der kun dukker op af vandet for at tage et liv", "Merfolk Assassin, der nur aus dem Wasser auftaucht, um ein Leben zu fordern"],
    "Ghazbán Ogre, que siempre acaba en manos del más rico de la mesa": ["Ghazbán Ogre, who always ends up with the richest player at the table", "Ghazbán Ogre, der altid ender hos den rigeste ved bordet", "Ghazbán Ogre, der immer beim Reichsten am Tisch landet"],
    "Serendib Efreet, genio de fuego que muerde la mano que lo invoca": ["Serendib Efreet, a fire spirit that bites the hand that summons it", "Serendib Efreet, en ildånd der bider den hånd, der fremkalder den", "Serendib Efreet, ein Feuergeist, der die Hand beißt, die ihn beschwört"],
    "Mahamoti Djinn, el genio azul que gobierna los cielos": ["Mahamoti Djinn, the blue genie who rules the skies", "Mahamoti Djinn, den blå ånd der hersker over himlen", "Mahamoti Djinn, der blaue Dschinn, der über den Himmel herrscht"],
    "Juzám Djinn, poder prohibido que cobra su precio en sangre": ["Juzám Djinn, forbidden power that takes its price in blood", "Juzám Djinn, forbuden magt, der kræver sin pris i blod", "Juzám Djinn, verbotene Macht, die ihren Preis in Blut fordert"],
    "Lord of the Pit, que exige un sacrificio cada amanecer": ["Lord of the Pit, who demands a sacrifice every dawn", "Lord of the Pit, der kræver et offer hver daggry", "Lord of the Pit, der jeden Morgen ein Opfer verlangt"],
    "Force of Nature, la ira del bosque hecha carne": ["Force of Nature, the wrath of the forest made flesh", "Force of Nature, skovens vrede gjort til kød", "Force of Nature, der Zorn des Waldes, Fleisch geworden"],
  };
  Object.keys(EPITETOS).forEach(function (k) { EXACTO[k] = EPITETOS[k]; });

  // Cronicas del quiz (functions/_lib/quiz/cronica.js), con sus marcadores.
  var CRONICAS = [
    ["Los enigmas del sabio derribaron a {jugador} antes del primer torreón. Pero Shandalar no olvida a quien se atreve: renace como {epiteto}, rumbo a la gloria o al suelo, lo que llegue antes.",
      "The sage's riddles brought {jugador} down before the first tower. But Shandalar never forgets those who dare: reborn as {epiteto}, bound for glory or for the ground, whichever comes first.",
      "Vismandens gåder fældede {jugador} før det første tårn. Men Shandalar glemmer aldrig dem, der tør: genfødt som {epiteto}, på vej mod hæder eller jorden, hvad der end kommer først.",
      "Die Rätsel des Weisen haben {jugador} vor dem ersten Turm zu Fall gebracht. Doch Shandalar vergisst niemanden, der etwas wagt: wiedergeboren als {epiteto}, unterwegs zu Ruhm oder Boden, je nachdem, was zuerst kommt."],
    ["{jugador} cruzó el laberinto de enigmas con {aciertos} de {total} y el mapa del revés. Los bardos ya cantan su hazaña, entre risas: desde hoy marcha a la batalla como {epiteto}.",
      "{jugador} crossed the maze of riddles with {aciertos} of {total} and the map upside down. The bards already sing of the feat, between laughs: from today, off to battle as {epiteto}.",
      "{jugador} krydsede gådernes labyrint med {aciertos} af {total} og kortet på hovedet. Bardene synger allerede om bedriften, mellem grinene: fra i dag drager {jugador} i kamp som {epiteto}.",
      "{jugador} hat das Labyrinth der Rätsel mit {aciertos} von {total} und verkehrt herum gehaltener Karte durchquert. Die Barden besingen die Tat schon, unter Gelächter: Ab heute zieht {jugador} als {epiteto} in die Schlacht."],
    ["Toda leyenda empieza en primera línea, y la de {jugador} empieza hoy: {aciertos} de {total} enigmas en {tiempo}. Shandalar le recibe como {epiteto}.",
      "Every legend starts on the front line, and {jugador}'s starts today: {aciertos} of {total} riddles in {tiempo}. Shandalar welcomes them as {epiteto}.",
      "Enhver legende begynder i forreste række, og {jugador}s begynder i dag: {aciertos} af {total} gåder på {tiempo}. Shandalar tager imod som {epiteto}.",
      "Jede Legende beginnt an der Front, und die von {jugador} beginnt heute: {aciertos} von {total} Rätseln in {tiempo}. Shandalar empfängt {jugador} als {epiteto}."],
    ["Con {aciertos} enigmas resueltos, {jugador} deja atrás la aldea y empuña su destino: {epiteto}. Poca cosa hoy; mañana, quién sabe.",
      "With {aciertos} riddles solved, {jugador} leaves the village behind and grasps their fate: {epiteto}. Not much today; tomorrow, who knows.",
      "Med {aciertos} gåder løst forlader {jugador} landsbyen og griber sin skæbne: {epiteto}. Ikke meget i dag; i morgen, hvem ved.",
      "Mit {aciertos} gelösten Rätseln lässt {jugador} das Dorf hinter sich und ergreift das eigene Schicksal: {epiteto}. Heute nicht viel; morgen, wer weiß."],
    ["{jugador} pagó su peaje al sabio con {aciertos} respuestas certeras en {tiempo}. No es la gesta de un campeón, pero basta para ir a la guerra como {epiteto}.",
      "{jugador} paid the sage's toll with {aciertos} right answers in {tiempo}. Not a champion's feat, but enough to go to war as {epiteto}.",
      "{jugador} betalte vismandens told med {aciertos} rigtige svar på {tiempo}. Det er ikke en mesters bedrift, men nok til at drage i krig som {epiteto}.",
      "{jugador} hat dem Weisen den Zoll mit {aciertos} richtigen Antworten in {tiempo} bezahlt. Keine Heldentat eines Champions, aber genug, um als {epiteto} in den Krieg zu ziehen."],
    ["En las tabernas de Shandalar ya se habla de {jugador}: pocas monedas, mucha tozudez y {aciertos} enigmas en el zurrón. Se une a la contienda como {epiteto}.",
      "The taverns of Shandalar are already talking about {jugador}: few coins, plenty of stubbornness and {aciertos} riddles in the pouch. Joining the fray as {epiteto}.",
      "I Shandalars kroer taler man allerede om {jugador}: få mønter, masser af stædighed og {aciertos} gåder i posen. Slutter sig til striden som {epiteto}.",
      "In den Tavernen von Shandalar spricht man schon von {jugador}: wenig Münzen, viel Sturheit und {aciertos} Rätsel im Beutel. Zieht als {epiteto} in den Kampf."],
    ["{jugador} descifró {aciertos} de {total} enigmas en {tiempo} y el sabio le abrió las puertas del bosque. Ahora recorre Shandalar como {epiteto}, con el maná justo y la espada lista.",
      "{jugador} cracked {aciertos} of {total} riddles in {tiempo} and the sage opened the forest gates. Now roaming Shandalar as {epiteto}, with just enough mana and sword at the ready.",
      "{jugador} løste {aciertos} af {total} gåder på {tiempo}, og vismanden åbnede skovens porte. Nu drager {jugador} gennem Shandalar som {epiteto}, med netop nok mana og sværdet parat.",
      "{jugador} hat {aciertos} von {total} Rätseln in {tiempo} geknackt, und der Weise öffnete die Tore des Waldes. Jetzt streift {jugador} als {epiteto} durch Shandalar, mit gerade genug Mana und dem Schwert in der Hand."],
    ["Mitad astucia, mitad fortuna: {aciertos} aciertos que convierten a {jugador} en {epiteto}. Los caminos de Shandalar ya guardan sus huellas.",
      "Half cunning, half luck: {aciertos} right answers that turn {jugador} into {epiteto}. The roads of Shandalar already bear their footprints.",
      "Halvt list, halvt held: {aciertos} rigtige svar, der forvandler {jugador} til {epiteto}. Shandalars veje bærer allerede sporene.",
      "Halb List, halb Glück: {aciertos} richtige Antworten machen {jugador} zu {epiteto}. Die Wege von Shandalar tragen schon die Spuren."],
    ["Ni carne de cañón ni leyenda: {jugador} es algo más peligroso, alguien con {aciertos} enigmas a la espalda y ganas de más. Entra en la liza como {epiteto}.",
      "Neither cannon fodder nor legend: {jugador} is something more dangerous, someone with {aciertos} riddles behind them and hungry for more. Enters the lists as {epiteto}.",
      "Hverken kanonføde eller legende: {jugador} er noget farligere, en med {aciertos} gåder bag sig og lyst til mere. Træder ind på kamppladsen som {epiteto}.",
      "Weder Kanonenfutter noch Legende: {jugador} ist etwas Gefährlicheres, jemand mit {aciertos} Rätseln im Rücken und Hunger auf mehr. Betritt die Arena als {epiteto}."],
    ["¡Temblad, mesas del Oráculo! {jugador} resolvió {aciertos} de {total} enigmas en {tiempo} y se alza como {epiteto}. Pocos rivales aguantarán su primer ataque.",
      "Tremble, tables of the Oráculo! {jugador} solved {aciertos} of {total} riddles in {tiempo} and rises as {epiteto}. Few opponents will survive the first attack.",
      "Skælv, Oráculos borde! {jugador} løste {aciertos} af {total} gåder på {tiempo} og rejser sig som {epiteto}. Få modstandere vil overleve det første angreb.",
      "Zittert, Tische des Oráculo! {jugador} hat {aciertos} von {total} Rätseln in {tiempo} gelöst und erhebt sich als {epiteto}. Wenige Gegner werden den ersten Angriff überstehen."],
    ["El sabio guardó silencio ante {jugador}: {aciertos} respuestas certeras sin titubear. De las sombras de Shandalar surge {epiteto}, y el torneo ya no es el mismo.",
      "The sage fell silent before {jugador}: {aciertos} right answers without hesitation. From the shadows of Shandalar emerges {epiteto}, and the tournament will never be the same.",
      "Vismanden tav over for {jugador}: {aciertos} rigtige svar uden tøven. Fra Shandalars skygger træder {epiteto} frem, og turneringen er ikke længere den samme.",
      "Der Weise verstummte vor {jugador}: {aciertos} richtige Antworten ohne Zögern. Aus den Schatten von Shandalar tritt {epiteto} hervor, und das Turnier wird nie mehr dasselbe sein."],
    ["{aciertos} enigmas cayeron ante {jugador} como murallas de papel. Ahora es {epiteto}, y los demás aspirantes empiezan a contar sus vidas.",
      "{aciertos} riddles fell before {jugador} like paper walls. Now {epiteto}, and the other contenders are starting to count their life points.",
      "{aciertos} gåder faldt for {jugador} som mure af papir. Nu {epiteto}, og de andre deltagere begynder at tælle deres liv.",
      "{aciertos} Rätsel fielen vor {jugador} wie Mauern aus Papier. Jetzt {epiteto}, und die anderen Anwärter beginnen, ihre Lebenspunkte zu zählen."],
    ["{aciertos} de {total} enigmas en {tiempo}: {jugador} ha rozado la perfección. Despierta {epiteto}, y Arzakon ya ha oído su nombre.",
      "{aciertos} of {total} riddles in {tiempo}: {jugador} came close to perfection. {epiteto} awakens, and Arzakon has already heard the name.",
      "{aciertos} af {total} gåder på {tiempo}: {jugador} har strejfet perfektionen. {epiteto} vågner, og Arzakon har allerede hørt navnet.",
      "{aciertos} von {total} Rätseln in {tiempo}: {jugador} hat die Perfektion gestreift. {epiteto} erwacht, und Arzakon hat den Namen schon gehört."],
    ["Los enigmas ardieron uno tras otro en manos de {jugador}: {aciertos} de {total}. Los cielos de Shandalar se oscurecen, porque llega {epiteto}.",
      "The riddles burned one after another in {jugador}'s hands: {aciertos} of {total}. The skies of Shandalar darken, for here comes {epiteto}.",
      "Gåderne brændte den ene efter den anden i {jugador}s hænder: {aciertos} af {total}. Shandalars himmel formørkes, for nu kommer {epiteto}.",
      "Die Rätsel verbrannten eines nach dem anderen in den Händen von {jugador}: {aciertos} von {total}. Der Himmel über Shandalar verdunkelt sich, denn es kommt {epiteto}."],
    ["Pocos mortales llegan tan lejos. {jugador} arrancó {aciertos} secretos al sabio en {tiempo} y se une a la élite como {epiteto}.",
      "Few mortals get this far. {jugador} wrested {aciertos} secrets from the sage in {tiempo} and joins the elite as {epiteto}.",
      "Få dødelige når så langt. {jugador} vristede {aciertos} hemmeligheder fra vismanden på {tiempo} og slutter sig til eliten som {epiteto}.",
      "Wenige Sterbliche kommen so weit. {jugador} hat dem Weisen in {tiempo} {aciertos} Geheimnisse entrissen und gehört nun als {epiteto} zur Elite."],
    ["¡{aciertos} de {total}! {jugador} resolvió todos los enigmas en {tiempo} y el sabio se inclina ante su nombre. Que tiemble Shandalar: ha nacido {epiteto}.",
      "{aciertos} of {total}! {jugador} solved every riddle in {tiempo} and the sage bows before that name. Let Shandalar tremble: {epiteto} is born.",
      "{aciertos} af {total}! {jugador} løste alle gåderne på {tiempo}, og vismanden bøjer sig for navnet. Lad Shandalar skælve: {epiteto} er født.",
      "{aciertos} von {total}! {jugador} hat alle Rätsel in {tiempo} gelöst, und der Weise verneigt sich vor diesem Namen. Shandalar soll zittern: {epiteto} ist geboren."],
    ["Ni un solo error. En {tiempo}, {jugador} desentrañó los {total} enigmas y reclamó su sitio entre las leyendas: desde hoy es {epiteto}.",
      "Not a single mistake. In {tiempo}, {jugador} unravelled all {total} riddles and claimed a place among the legends: from today, {epiteto}.",
      "Ikke en eneste fejl. På {tiempo} løste {jugador} alle {total} gåder og tog sin plads blandt legenderne: fra i dag {epiteto}.",
      "Kein einziger Fehler. In {tiempo} hat {jugador} alle {total} Rätsel gelöst und einen Platz unter den Legenden eingenommen: ab heute {epiteto}."],
    ["Los bardos tendrán que inventar palabras nuevas: {jugador}, {aciertos} de {total} en {tiempo}, asciende a leyenda del evento como {epiteto}.",
      "The bards will have to invent new words: {jugador}, {aciertos} of {total} in {tiempo}, ascends to legend of the event as {epiteto}.",
      "Bardene må opfinde nye ord: {jugador}, {aciertos} af {total} på {tiempo}, stiger op som begivenhedens legende som {epiteto}.",
      "Die Barden werden neue Wörter erfinden müssen: {jugador}, {aciertos} von {total} in {tiempo}, steigt als {epiteto} zur Legende des Events auf."],
  ];

  // ---------------------------------------------------------------------
  //  Patrones: textos con datos. $1, $2... son los grupos capturados, que a
  //  su vez se traducen (un nivel del quiz, un epiteto...).
  // ---------------------------------------------------------------------
  var PATRONES = [
    [/^Ronda (\d+) de (\d+)$/, "Round $1 of $2", "Runde $1 af $2", "Runde $1 von $2"],
    [/^Ronda (\d+)$/, "Round $1", "Runde $1", "Runde $1"],
    [/^Ronda (\d+): descansas\.$/, "Round $1: you have a bye.", "Runde $1: du har bye.", "Runde $1: Du hast ein Bye."],
    [/^Ronda (\d+): te toca la mesa (\d+)\.$/, "Round $1: you're at table $2.", "Runde $1: du sidder ved bord $2.", "Runde $1: Du spielst an Tisch $2."],
    [/^(.+): descansas\.$/, "$1: you have a bye.", "$1: du har bye.", "$1: Du hast ein Bye."],
    [/^(.+): te toca la mesa (\d+)\.$/, "$1: you're at table $2.", "$1: du sidder ved bord $2.", "$1: Du spielst an Tisch $2."],
    [/^· (.+) pts$/, "· $1 pts", "· $1 point", "· $1 Pkt."],
    [/^(-?\d+) pts$/, "$1 pts", "$1 point", "$1 Pkt."],
    [/^Tú · (.+)$/, "You · $1", "Dig · $1", "Du · $1"],
    [/^Enviado\. Esperando a que (.+) lo confirme\.$/, "Sent. Waiting for $1 to confirm it.", "Sendt. Venter på, at $1 bekræfter det.", "Gesendet. Warte, bis $1 es bestätigt."],
    [/^(.+) ha enviado el resultado$/, "$1 has sent the result", "$1 har sendt resultatet", "$1 hat das Ergebnis gesendet"],
    [/^(.+)\. (.+) tendrá que confirmarlo\.$/, "$1. $2 will have to confirm it.", "$1. $2 skal bekræfte det.", "$1. $2 muss es bestätigen."],
    [/^Tu resultado (\d+) - (\d+) NO se ha enviado \(no había conexión\)\.$/, "Your result $1 - $2 was NOT sent (there was no connection).", "Dit resultat $1 - $2 blev IKKE sendt (der var ingen forbindelse).", "Dein Ergebnis $1 - $2 wurde NICHT gesendet (es gab keine Verbindung)."],
    [/^Gana el torneo: (.+)$/, "Tournament winner: $1", "Vinder af turneringen: $1", "Turniersieger: $1"],
    [/^Has quedado en el puesto (\d+) de (\d+)\.$/, "You finished in position $1 of $2.", "Du endte på plads $1 af $2.", "Du bist auf Platz $1 von $2 gelandet."],
    [/^(.+) \(tú\) \(retirado\)$/, "$1 (you) (dropped)", "$1 (dig) (udgået)", "$1 (du) (ausgeschieden)"],
    [/^(.+) \(tú\)$/, "$1 (you)", "$1 (dig)", "$1 (du)"],
    [/^(.+) \(retirado\)$/, "$1 (dropped)", "$1 (udgået)", "$1 (ausgeschieden)"],
    [/^(.+) · (Próximamente|En juego|Terminado)$/, "$1 · $2", "$1 · $2", "$1 · $2"],
    [/^Mesa (\d+) · contra (.+)$/, "Table $1 · vs $2", "Bord $1 · mod $2", "Tisch $1 · gegen $2"],
    [/^contra (.+)$/, "vs $1", "mod $1", "gegen $1"],
    [/^(-?\d+) pts · (\d+)-(\d+)-(\d+)$/, "$1 pts · $2-$3-$4", "$1 point · $2-$3-$4", "$1 Pkt. · $2-$3-$4"],
    [/^puesto final de (\d+)$/, "final position of $1", "endelig placering af $1", "Endplatzierung von $1"],
    [/^de (\d+)$/, "of $1", "af $1", "von $1"],
    [/^Actualizado hace (\d+) s$/, "Updated $1 s ago", "Opdateret for $1 s siden", "Vor $1 s aktualisiert"],
    [/^Actualizado hace (\d+) min$/, "Updated $1 min ago", "Opdateret for $1 min siden", "Vor $1 Min. aktualisiert"],
    [/^Sin conexión\. Lo que ves es de las (.+) y puede no estar al día\.$/, "No connection. What you see is from $1 and may be out of date.", "Ingen forbindelse. Det, du ser, er fra kl. $1 og er måske ikke opdateret.", "Keine Verbindung. Was du siehst, ist von $1 Uhr und vielleicht nicht aktuell."],
    [/^El servidor no responde\. Lo que ves es de las (.+) y puede no estar al día\.$/, "The server is not responding. What you see is from $1 and may be out of date.", "Serveren svarer ikke. Det, du ser, er fra kl. $1 og er måske ikke opdateret.", "Der Server antwortet nicht. Was du siehst, ist von $1 Uhr und vielleicht nicht aktuell."],
    [/^Sin conexión\. Reintentando…$/, "No connection. Retrying…", "Ingen forbindelse. Prøver igen…", "Keine Verbindung. Neuer Versuch…"],
    [/^El servidor no responde\. Reintentando…$/, "The server is not responding. Retrying…", "Serveren svarer ikke. Prøver igen…", "Der Server antwortet nicht. Neuer Versuch…"],

    // Fotos y concurso
    [/^Sube hasta (\d+) fotos de tu mazo\. Cuando termine el evento las publicaremos en la galería de la web del club, con tu nombre en el pie \(o tu alias, si tienes\)\.$/, "Upload up to $1 photos of your deck. When the event ends we'll publish them in the club website's gallery, with your name in the caption (or your alias, if you have one).", "Upload op til $1 billeder af dit deck. Når begivenheden slutter, offentliggør vi dem i galleriet på klubbens hjemmeside med dit navn i billedteksten (eller dit alias, hvis du har et).", "Lade bis zu $1 Fotos deines Decks hoch. Wenn das Event endet, veröffentlichen wir sie in der Galerie der Vereinswebsite, mit deinem Namen in der Bildunterschrift (oder deinem Alias, falls du einen hast)."],
    [/^Ya tienes (\d+) fotos\. Borra alguna si quieres cambiarla\.$/, "You already have $1 photos. Delete one if you want to change it.", "Du har allerede $1 billeder. Slet et, hvis du vil skifte det.", "Du hast schon $1 Fotos. Lösche eins, wenn du es austauschen willst."],
    [/^Mazo: (.+)$/, "Deck: $1", "Deck: $1", "Deck: $1"],
    [/^Plazo para subir tu mazo: hasta el (.+)\.$/, "Deadline to upload your deck: $1.", "Frist for at uploade dit deck: $1.", "Frist zum Hochladen deines Decks: bis $1."],
    [/^El plazo terminó el (.+)\.$/, "The deadline ended on $1.", "Fristen udløb $1.", "Die Frist ist am $1 abgelaufen."],
    [/^Estás apuntado con «(.+)»\.$/, "You're signed up with “$1”.", "Du er tilmeldt med »$1«.", "Du bist mit „$1“ angemeldet."],
    [/^Puedes subir hasta (\d+) fotos\. Que se vean bien las cartas\.$/, "You can upload up to $1 photos. Make sure the cards are clearly visible.", "Du kan uploade op til $1 billeder. Sørg for, at kortene ses tydeligt.", "Du kannst bis zu $1 Fotos hochladen. Die Karten sollten gut zu erkennen sein."],
    [/^Ya tienes (\d+) fotos en el concurso\. Borra alguna para subir otra\.$/, "You already have $1 photos in the contest. Delete one to upload another.", "Du har allerede $1 billeder i konkurrencen. Slet et for at uploade et nyt.", "Du hast schon $1 Fotos im Wettbewerb. Lösche eins, um ein anderes hochzuladen."],
    [/^Ya tienes (\d+) fotos de tu mazo\. Borra alguna para subir otra\.$/, "You already have $1 photos of your deck. Delete one to upload another.", "Du har allerede $1 billeder af dit deck. Slet et for at uploade et nyt.", "Du hast schon $1 Fotos deines Decks. Lösche eins, um ein anderes hochzuladen."],

    // Quiz
    [/^Tienes el quiz a medias: (\d+) de (\d+) enigmas\. El reloj sigue corriendo\.$/, "You're halfway through the quiz: $1 of $2 riddles. The clock is still running.", "Du er midt i quizzen: $1 af $2 gåder. Uret kører stadig.", "Du bist mitten im Quiz: $1 von $2 Rätseln. Die Uhr läuft weiter."],
    [/^Enigma (\d+) de (\d+)$/, "Riddle $1 of $2", "Gåde $1 af $2", "Rätsel $1 von $2"],
    [/^Enigma (\d+) · (.+)$/, "Riddle $1 · $2", "Gåde $1 · $2", "Rätsel $1 · $2"],
    [/^Enigma (\d+)$/, "Riddle $1", "Gåde $1", "Rätsel $1"],
    [/^(\d+) de (\d+) · (.+) · (.+)$/, "$1 of $2 · $3 · $4", "$1 af $2 · $3 · $4", "$1 von $2 · $3 · $4"],
    [/^(\d+) de (\d+) · (.+)$/, "$1 of $2 · $3", "$1 af $2 · $3", "$1 von $2 · $3"],
    [/^(acierto|aciertos) en (.+)$/, "$1 in $2", "$1 på $2", "$1 in $2"],
    [/^Ilus\. (.+)$/, "Illus. $1", "Illus. $1", "Illus. $1"],
    [/^Ilustración de (.+)$/, "Artwork of $1", "Illustration af $1", "Illustration von $1"],
    [/^¿Cuál es la fuerza de (.+)\?$/, "What is the power of $1?", "Hvad er styrken på $1?", "Welche Stärke hat $1?"],
    [/^¿Cuál es la resistencia de (.+)\?$/, "What is the toughness of $1?", "Hvad er udholdenheden på $1?", "Welche Widerstandskraft hat $1?"],
    [/^¿Cuál de estas criaturas tiene fuerza (\d+)\?$/, "Which of these creatures has power $1?", "Hvilket af disse væsner har styrke $1?", "Welche dieser Kreaturen hat Stärke $1?"],
    [/^¿Cuál de estas criaturas tiene resistencia (\d+)\?$/, "Which of these creatures has toughness $1?", "Hvilket af disse væsner har udholdenhed $1?", "Welche dieser Kreaturen hat Widerstandskraft $1?"],
    [/^¿Cuál de estas criaturas tiene (.+)\?$/, "Which of these creatures has $1?", "Hvilket af disse væsner har $1?", "Welche dieser Kreaturen hat $1?"],
    [/^¿Cuánto maná cuesta en total (.+)\?$/, "What is the total mana cost of $1?", "Hvad er den samlede manapris for $1?", "Wie viel Mana kostet $1 insgesamt?"],
    [/^¿Qué habilidad tiene (.+)\?$/, "Which ability does $1 have?", "Hvilken evne har $1?", "Welche Fähigkeit hat $1?"],
    [/^¿Qué carta de (.+) lleva esta cita\?$/, "Which $1 card bears this flavor text?", "Hvilket kort fra $1 har denne stemningstekst?", "Welche Karte aus $1 trägt dieses Zitat?"],
    [/^¿Quién ilustró (.+) en (.+)\?$/, "Who illustrated $1 in $2?", "Hvem illustrerede $1 i $2?", "Wer hat $1 in $2 illustriert?"],
    [/^Tu retrato como (.+) espera en el caballete del pintor de la corte\. Aparecerá aquí en cuanto esté\.$/, "Your portrait as $1 is waiting on the court painter's easel. It will appear here as soon as it's ready.", "Dit portræt som $1 venter på hofmalerens staffeli. Det dukker op her, så snart det er klar.", "Dein Porträt als $1 wartet auf der Staffelei des Hofmalers. Es erscheint hier, sobald es fertig ist."],
    [/^El pintor de la corte está dando las últimas pinceladas a tu retrato como (.+)…$/, "The court painter is putting the final touches to your portrait as $1…", "Hofmaleren lægger sidste hånd på dit portræt som $1…", "Der Hofmaler setzt gerade die letzten Pinselstriche an dein Porträt als $1…"],
    [/^Sube tu foto en tu página \(tarjeta «Tu foto para el photocall»\) y el pintor de la corte hará tu retrato como (.+)\.$/, "Upload your photo on your page (“Your photo for the photocall” card) and the court painter will make your portrait as $1.", "Upload dit billede på din side (kortet »Dit billede til photocall«), så laver hofmaleren dit portræt som $1.", "Lade dein Foto auf deiner Seite hoch (Karte „Dein Foto für das Photocall“), dann malt der Hofmaler dein Porträt als $1."],
    [/^Tu retrato como (.+)$/, "Your portrait as $1", "Dit portræt som $1", "Dein Porträt als $1"],

    // Listado de inscritos
    [/^(\d+) inscritos · a (\d+) les falta el teléfono$/, "$1 registered · $2 missing a phone number", "$1 tilmeldte · $2 mangler telefonnummer", "$1 angemeldet · $2 ohne Telefonnummer"],
    [/^(\d+) inscritos$/, "$1 registered", "$1 tilmeldte", "$1 angemeldet"],
    [/^Soy (.+) y este es mi número$/, "I am $1 and this is my number", "Jeg er $1, og dette er mit nummer", "Ich bin $1 und das ist meine Nummer"],
    [/^Inscritos · (.+)$/, "Registered · $1", "Tilmeldte · $1", "Angemeldet · $1"],
  ];

  // Las cronicas se convierten en patrones: cada marcador es un grupo.
  var MARCADOR = /\{(jugador|epiteto|aciertos|total|tiempo)\}/g;
  CRONICAS.forEach(function (c) {
    var orden = [];
    var fuente = "^" + c[0].replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(MARCADOR, function (_, m) { orden.push(m); return "(.+?)"; }).replace(/\{|\}/g, "") + "$";
    var plantilla = function (texto) {
      return texto.replace(MARCADOR, function (_, m) { return "$" + (orden.indexOf(m) + 1); });
    };
    PATRONES.push([new RegExp(fuente), plantilla(c[1]), plantilla(c[2]), plantilla(c[3])]);
  });

  // ---------------------------------------------------------------------
  //  Traductor
  // ---------------------------------------------------------------------
  function traducir(texto, idioma) {
    idioma = idioma || actual;
    if (idioma === "es" || texto == null) return texto;
    var s = String(texto);
    var recorte = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    var limpio = recorte[2];
    if (!limpio) return s;
    var i = POSICION[idioma];
    if (i == null) return s;
    var exacto = EXACTO[limpio];
    if (exacto) return recorte[1] + exacto[i] + recorte[3];
    for (var p = 0; p < PATRONES.length; p++) {
      var m = PATRONES[p][0].exec(limpio);
      if (!m) continue;
      var salida = PATRONES[p][1 + i].replace(/\$(\d)/g, function (_, n) {
        var grupo = m[Number(n)];
        return grupo == null ? "" : traducir(grupo, idioma);
      });
      return recorte[1] + salida + recorte[3];
    }
    return s;
  }

  // ---------------------------------------------------------------------
  //  Idioma actual
  // ---------------------------------------------------------------------
  function leer() {
    try { return localStorage.getItem(CLAVE); } catch (e) { return null; }
  }
  function delNavegador() {
    var nav = global.navigator;
    var lista = (nav && (nav.languages || [nav.language])) || [];
    for (var k = 0; k < lista.length; k++) {
      var l = String(lista[k] || "").toLowerCase();
      if (/^(da|nb|nn|no)\b/.test(l)) return "da";
      if (/^de\b/.test(l)) return "de";
      if (/^(es|ca|eu|gl)\b/.test(l)) return "es";
      if (/^en\b/.test(l)) return "en";
    }
    return lista.length ? "en" : "es";
  }
  var guardado = leer();
  var actual = IDIOMAS.indexOf(guardado) >= 0 ? guardado : delNavegador();

  // ---------------------------------------------------------------------
  //  Traduccion del DOM
  // ---------------------------------------------------------------------
  var ATRIBUTOS = ["placeholder", "alt", "title", "aria-label"];
  var originales = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  function traducirTexto(nodo) {
    if (!originales) return;
    var padre = nodo.parentNode;
    if (!padre || /^(SCRIPT|STYLE|TEXTAREA)$/.test(padre.nodeName)) return;
    if (padre.closest && padre.closest("[data-sin-traducir]")) return;
    var valor = nodo.nodeValue;
    var previo = originales.get(nodo);
    // Si la pagina cambio el texto despues de traducirlo, ese es el nuevo original.
    var original = previo && previo.salida === valor ? previo.original : valor;
    var salida = traducir(original);
    originales.set(nodo, { original: original, salida: salida });
    if (salida !== valor) nodo.nodeValue = salida;
  }

  function traducirAtributos(el) {
    if (!originales || !el.getAttribute || (el.closest && el.closest("[data-sin-traducir]"))) return;
    var previos = originales.get(el) || {};
    for (var a = 0; a < ATRIBUTOS.length; a++) {
      var nombre = ATRIBUTOS[a];
      if (!el.hasAttribute(nombre)) continue;
      var valor = el.getAttribute(nombre);
      var previo = previos[nombre];
      // Igual que en los textos: si la pagina lo cambio, ese es el nuevo original.
      var original = previo && previo.salida === valor ? previo.original : valor;
      var salida = traducir(original);
      previos[nombre] = { original: original, salida: salida };
      if (salida !== valor) el.setAttribute(nombre, salida);
    }
    originales.set(el, previos);
  }

  function recorrer(raiz) {
    if (!raiz) return;
    if (raiz.nodeType === 3) { traducirTexto(raiz); return; }
    if (raiz.nodeType !== 1 && raiz.nodeType !== 9) return;
    if (raiz.nodeType === 1) traducirAtributos(raiz);
    var andador = document.createTreeWalker(raiz, 5 /* elementos y textos */, null, false);
    var n;
    while ((n = andador.nextNode())) {
      if (n.nodeType === 3) traducirTexto(n);
      else traducirAtributos(n);
    }
  }

  var observador = null;
  function observar() {
    if (observador || typeof MutationObserver === "undefined") return;
    observador = new MutationObserver(function (cambios) {
      for (var c = 0; c < cambios.length; c++) {
        var cambio = cambios[c];
        if (cambio.type === "characterData") traducirTexto(cambio.target);
        else if (cambio.type === "attributes") traducirAtributos(cambio.target);
        else for (var k = 0; k < cambio.addedNodes.length; k++) recorrer(cambio.addedNodes[k]);
      }
    });
    observador.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
  }

  // confirm, prompt y alert tambien pasan por el traductor.
  ["confirm", "alert"].forEach(function (f) {
    var original = global[f];
    if (typeof original !== "function") return;
    global[f] = function (mensaje) { return original.call(global, traducir(mensaje)); };
  });
  if (typeof global.prompt === "function") {
    var promptOriginal = global.prompt;
    global.prompt = function (mensaje, valor) { return promptOriginal.call(global, traducir(mensaje), valor); };
  }

  // ---------------------------------------------------------------------
  //  Selector
  // ---------------------------------------------------------------------
  function pintarSelector() {
    if (!document.body || document.getElementById("selector-idioma")) return;
    var caja = document.createElement("div");
    caja.id = "selector-idioma";
    caja.setAttribute("data-sin-traducir", "");
    caja.setAttribute("role", "group");
    caja.setAttribute("aria-label", "Idioma / Language / Sprog / Sprache");
    caja.style.cssText = "position:fixed;top:calc(6px + env(safe-area-inset-top));right:calc(6px + env(safe-area-inset-right));z-index:50;display:flex;gap:2px;background:rgba(20,12,10,0.86);border:1px solid rgba(217,182,111,0.42);border-radius:999px;padding:2px;font:13px Georgia,serif";
    IDIOMAS.forEach(function (l) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = l.toUpperCase();
      b.setAttribute("lang", l);
      b.style.cssText = "all:unset;cursor:pointer;padding:3px 8px;border-radius:999px;color:#e8dcc4;line-height:1.2";
      if (l === actual) { b.style.background = "#d9b66f"; b.style.color = "#1b100d"; b.setAttribute("aria-pressed", "true"); }
      b.addEventListener("click", function () { poner(l); });
      caja.appendChild(b);
    });
    document.body.appendChild(caja);
  }

  function poner(idioma) {
    if (IDIOMAS.indexOf(idioma) < 0 || idioma === actual) return;
    actual = idioma;
    try { localStorage.setItem(CLAVE, idioma); } catch (e) {}
    document.documentElement.lang = idioma;
    recorrer(document.documentElement);
    var viejo = document.getElementById("selector-idioma");
    if (viejo) viejo.remove();
    pintarSelector();
    try { document.dispatchEvent(new CustomEvent("idioma:cambio", { detail: idioma })); } catch (e) {}
    // Las notificaciones llegan en el idioma de la suscripcion: se actualiza.
    if (global.OraculoNotificaciones) global.OraculoNotificaciones.actualizarIdioma();
  }

  global.Idioma = {
    get actual() { return actual; },
    locale: function () { return LOCALES[actual]; },
    traducir: traducir,
    poner: poner,
    IDIOMAS: IDIOMAS,
  };

  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = actual;
    observar();
    var arrancar = function () { recorrer(document.documentElement); pintarSelector(); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
    else arrancar();
  }
})(typeof window !== "undefined" ? window : globalThis);
