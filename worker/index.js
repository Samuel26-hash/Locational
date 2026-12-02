// Cloudflare Worker: liefert die Seite aus /public und beantwortet /api/config.
import { onRequestGet } from "./config.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/config") {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
      }
      return onRequestGet({ env });
    }

    // Alles andere: statische Dateien (index.html, css, js …)
    return env.ASSETS.fetch(request);
  }
};
