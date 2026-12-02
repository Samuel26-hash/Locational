# Locational

Standort teilen – **nur mit ausdrücklicher Zustimmung**. Anmeldung per SMS (Firebase), Karte mit OpenStreetMap (kostenlos, kein API-Schlüssel), Hosting auf Cloudflare Pages.

## So funktioniert die App

1. Person A meldet sich mit ihrer Telefonnummer an und sendet eine Anfrage an die Nummer von Person B.
2. Person B meldet sich an, sieht die Anfrage (mit der Nummer von A) und nimmt sie an oder lehnt ab.
3. Erst nach dem Annehmen **und** wenn B „Standort freigeben“ drückt, sieht A den Standort von B auf der Karte.
4. B kann die Freigabe jederzeit entziehen oder beenden. Beim Beenden werden die Koordinaten gelöscht.

Die Firestore-Regeln (`firestore.rules`) erzwingen das auf dem Server – auch wer den Code manipuliert, kann keine fremden Standorte lesen.

## Projektstruktur

```
public/                 Alles, was im Browser landet
  index.html            Seite
  css/style.css         Design (hell/dunkel, mobil zuerst)
  js/app.js             App-Logik
  _headers              Sicherheits-Header + Caching
  manifest.webmanifest  Als App auf dem Homescreen installierbar
functions/api/config.js Pages Function für /api/config
worker/index.js         Alternative: als Cloudflare Worker
worker/config.js        Liest die Firebase-Werte aus den Variablen
wrangler.jsonc          Cloudflare-Konfiguration
firestore.rules         Firestore-Sicherheitsregeln
.dev.vars.example       Vorlage für lokale Tests
```

Es stehen **keine Firebase-Werte im Code**. Sie werden in Cloudflare als Umgebungsvariablen gespeichert.

## Einrichtung

### 1. Firebase
1. Projekt in der [Firebase Console](https://console.firebase.google.com) öffnen.
2. **Authentication → Sign-in method → Telefon** aktivieren.
3. **Authentication → Settings → Authorized domains**: `locational.pages.dev` (und später deine eigene Domain) hinzufügen.
4. **Firestore Database** erstellen, dann unter **Regeln** den Inhalt von `firestore.rules` einfügen und **Veröffentlichen**.
5. **Projekteinstellungen → Deine Apps → Web-App** → die Werte `apiKey`, `authDomain`, `projectId`, `appId`, `messagingSenderId` notieren.

### 2. Karte
Nichts zu tun: Die Karte nutzt **OpenStreetMap** über Leaflet – kostenlos und ohne Schlüssel.

### 3. Cloudflare Pages mit GitHub verbinden
1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages → Erstellen → Pages → Mit Git verbinden** → **Locational** wählen.
2. Build-Einstellungen: **Framework:** Keins · **Build-Befehl:** leer · **Ausgabeverzeichnis:** `public` · **Stammverzeichnis:** leer bzw. `/`.
3. **Einstellungen → Variablen und Geheimnisse** (Production und Preview) anlegen:

| Name | Wert |
|---|---|
| `FIREBASE_API_KEY` | aus Firebase |
| `FIREBASE_AUTH_DOMAIN` | `dein-projekt.firebaseapp.com` |
| `FIREBASE_PROJECT_ID` | `dein-projekt` |
| `FIREBASE_APP_ID` | aus Firebase |
| `FIREBASE_MESSAGING_SENDER_ID` | aus Firebase |

4. **Deployments → Neu deployen.**
5. Testen: `https://locational.pages.dev/api/config` muss JSON anzeigen.

*Alternative:* Als Worker mit `npx wrangler deploy` geht es auch (`wrangler.jsonc` + `worker/index.js` sind dafür da).

Jeder `git push` auf `main` veröffentlicht die Seite automatisch neu.

### Lokal testen (optional)
```bash
cp .dev.vars.example .dev.vars   # Werte eintragen
npx wrangler dev
```
Für lokale Tests `localhost` in Firebase unter Authorized domains erlauben.

## Fehlersuche
- **„Konfiguration fehlt“** → Variablen in Cloudflare fehlen oder es wurde nicht neu deployt.
- **Karte bleibt leer** → Browser-Konsole prüfen; unpkg.com oder tile.openstreetmap.org wird evtl. blockiert (z. B. Adblocker).
- **SMS kommt nicht / `auth/unauthorized-domain`** → Domain in Firebase unter Authorized domains eintragen.
- **Etwas wird blockiert** → Browser-Konsole öffnen (F12). Steht dort „Content Security Policy“, die Domain in `public/_headers` ergänzen.
