// GET /api/config – wird von worker/index.js aufgerufen
// Liefert die öffentliche Web-Konfiguration aus Umgebungsvariablen,
// damit keine Schlüssel im GitHub-Repo stehen.
// Hinweis: Firebase-Web-Werte sind nie ganz geheim – geschützt wird die App
// durch die Firestore-Regeln (firestore.rules).

const REQUIRED = [
  "FIREBASE_API_KEY",
  "FIREBASE_AUTH_DOMAIN",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_APP_ID"
];

export function onRequestGet({ env }) {
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length) {
    return Response.json(
      { error: "Fehlende Umgebungsvariablen", missing },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  return Response.json(
    {
      firebase: {
        apiKey: env.FIREBASE_API_KEY,
        authDomain: env.FIREBASE_AUTH_DOMAIN,
        projectId: env.FIREBASE_PROJECT_ID,
        appId: env.FIREBASE_APP_ID,
        messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID || undefined
      }
    },
    { headers: { "Cache-Control": "public, max-age=300" } }
  );
}
