# Locational

Standort teilen – **nur mit ausdrücklicher Zustimmung**. Anmeldung per SMS (Firebase), Karte mit Google Maps, Hosting auf Cloudflare Pages.

## So funktioniert die App

1. Person A meldet sich mit ihrer Telefonnummer an und sendet eine Anfrage an die Nummer von Person B.
2. Person B meldet sich an, sieht die Anfrage (mit der Nummer von A) und nimmt sie an oder lehnt ab.
3. Erst nach dem Annehmen **und** wenn B „Standort freigeben“ drückt, sieht A den Standort von B auf der Karte.
4. B kann die Freigabe jederzeit entziehen oder beenden. Beim Beenden werden die Koordinaten gelöscht.

Die Firestore-Regeln (`firestore.rules`) erzwingen das auf dem Server – auch wer den Code manipuliert, kann keine fremden Standorte lesen.

## Projektstruktur

```
index.html              Seite
css/style.css           Design (hell/dunkel, mobil zuerst)
js/app.js               App-Logik
functions/api/config.js Cloudflare-Funktion: liefert Schlüssel aus Umgebungsvariablen
_headers                Sicherheits-Header + Caching für Cloudflare
firestore.rules         Firestore-Sicherheitsregeln
manifest.webmanifest    Als App auf dem Homescreen installierbar
.dev.vars.example       Vorlage für lokale Tests
```

Es stehen **keine Schlüssel im Code**. Sie werden in Cloudflare als Umgebungsvariablen gespeichert.

## Einrichtung

### 1. Firebase
1. Projekt in der [Firebase Console](https://console.firebase.google.com) öffnen.
2. **Authentication → Sign-in method → Telefon** aktivieren.
3. **Authentication → Settings → Authorized domains**: `locational.pages.dev` (und später deine eigene Domain) hinzufügen.
4. **Firestore Database** erstellen, dann unter **Regeln** den Inhalt von `firestore.rules` einfügen und **Veröffentlichen**.
5. **Projekteinstellungen → Deine Apps → Web-App** → die Werte `apiKey`, `authDomain`, `projectId`, `appId`, `messagingSenderId` notieren.

### 2. Google Maps API-Schlüssel
1. [Google Cloud Console](https://console.cloud.google.com) → dasselbe Projekt wie Firebase wählen.
2. **APIs & Dienste → Bibliothek** → **Maps JavaScript API** aktivieren (Rechnungskonto nötig, es gibt ein monatliches Gratiskontingent).
3. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → API-Schlüssel**.
4. Schlüssel bearbeiten:
   - **Anwendungseinschränkungen → Websites**:
     `https://locational.pages.dev/*` und `https://*.locational.pages.dev/*` (Vorschau-Deployments), später deine Domain.
   - **API-Einschränkungen → Schlüssel einschränken → nur „Maps JavaScript API“**.
5. Optional: unter **Google Maps Platform → Kartenverwaltung** eine **Map-ID** (JavaScript, Vektor) erstellen. Ohne eigene ID wird `DEMO_MAP_ID` verwendet.

> Ein Maps-Schlüssel ist im Browser immer sichtbar – das ist normal. Geschützt wird er durch die Einschränkungen in Schritt 4. Ohne diese könnte ihn jemand kopieren und auf deine Kosten nutzen.

### 3. Cloudflare Pages mit GitHub verbinden
1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages → Erstellen → Pages → Mit Git verbinden**.
2. Repository **locational** auswählen.
3. Build-Einstellungen: **Framework: Keins**, **Build-Befehl: leer**, **Ausgabeverzeichnis: `/`**.
4. **Einstellungen → Variablen und Geheimnisse** (für *Production* und *Preview*) anlegen:

| Name | Wert |
|---|---|
| `GOOGLE_MAPS_API_KEY` | dein Maps-Schlüssel |
| `GOOGLE_MAPS_MAP_ID` | deine Map-ID (optional) |
| `FIREBASE_API_KEY` | aus Firebase |
| `FIREBASE_AUTH_DOMAIN` | `dein-projekt.firebaseapp.com` |
| `FIREBASE_PROJECT_ID` | `dein-projekt` |
| `FIREBASE_APP_ID` | aus Firebase |
| `FIREBASE_MESSAGING_SENDER_ID` | aus Firebase |

5. **Deployments → Neu deployen** (Variablen gelten erst nach einem neuen Deployment).
6. Testen: `https://locational.pages.dev/api/config` muss JSON anzeigen.

Jeder `git push` auf `main` veröffentlicht die Seite automatisch neu.

### Lokal testen (optional)
```bash
cp .dev.vars.example .dev.vars   # Werte eintragen
npx wrangler pages dev .
```
Für lokale Tests `http://localhost:8788/*` beim Maps-Schlüssel und `localhost` in Firebase erlauben.

## Fehlersuche
- **„Konfiguration fehlt“** → Variablen in Cloudflare fehlen oder es wurde nicht neu deployt.
- **Karte grau / „Oops! Something went wrong“** → Maps JavaScript API nicht aktiviert, kein Rechnungskonto oder die Website-Einschränkung passt nicht zur Domain.
- **SMS kommt nicht / `auth/unauthorized-domain`** → Domain in Firebase unter Authorized domains eintragen.
- **Etwas wird blockiert** → Browser-Konsole öffnen (F12). Steht dort „Content Security Policy“, die Domain in `_headers` ergänzen.
