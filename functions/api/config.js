// Cloudflare Pages Function: GET /api/config
// Liefert die öffentliche Web-Konfiguration aus Umgebungsvariablen,
// damit keine Schlüssel im GitHub-Repo stehen.
// Hinweis: Browser-Schlüssel sind nie ganz geheim. Geschützt werden sie durch
// Einschränkungen in der Google Cloud Console (Website-Referrer + API-Liste).

const REQUIRED = [
  "FIREBASE_API_KEY",
  "FIREBASE_AUTH_DOMAIN",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_APP_ID",
  "GOOGLE_MAPS_API_KEY"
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
      },
      maps: {
        apiKey: env.GOOGLE_MAPS_API_KEY,
        mapId: env.GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID"
      }
    },
    { headers: { "Cache-Control": "public, max-age=300" } }
  );
}
