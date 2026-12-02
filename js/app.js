// Locational – Standort teilen nur mit ausdrücklicher Zustimmung.
// Die Firebase-Werte kommen NICHT aus dem Code, sondern von /api/config
// (Cloudflare Pages Function, liest Umgebungsvariablen). Karte: OpenStreetMap.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, RecaptchaVerifier, signInWithPhoneNumber, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, setDoc, addDoc, updateDoc, deleteDoc, query, where,
  onSnapshot, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const DEFAULT_CENTER = { lat: 47.5596, lng: 7.5886 }; // Basel
const $ = (id) => document.getElementById(id);

let auth, db, config;
let recaptcha = null, confirmation = null;
let map = null;
let watchId = null, lastWrite = 0;
const markers = new Map();        // key -> marker
const unsubs = [];                 // Listener, die beim Logout beendet werden
const viewerLocationUnsubs = new Map(); // ownerUid -> unsubscribe

// ---------- Hilfsfunktionen ----------

let toastTimer;
function toast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4500);
}

/** Wandelt "079 123 45 67" oder "0041..." in "+41791234567" um. */
function normalizePhone(raw) {
  let p = (raw || "").replace(/[\s\-().\/]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  else if (p.startsWith("0")) p = "+41" + p.slice(1); // Schweizer Nummer
  return /^\+[1-9]\d{6,14}$/.test(p) ? p : null;
}

function formatTime(ts) {
  if (!ts?.toDate) return "gerade eben";
  return ts.toDate().toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" });
}

function friendlyError(error) {
  const map = {
    "auth/invalid-phone-number": "Diese Telefonnummer ist ungültig.",
    "auth/too-many-requests": "Zu viele Versuche. Bitte später erneut probieren.",
    "auth/invalid-verification-code": "Der SMS-Code ist falsch.",
    "auth/code-expired": "Der SMS-Code ist abgelaufen. Bitte neu anfordern.",
    "auth/captcha-check-failed": "Sicherheitsprüfung fehlgeschlagen. Bitte erneut versuchen.",
    "auth/unauthorized-domain": "Diese Domain ist in Firebase nicht freigegeben (Authentication → Settings → Authorized domains).",
    "permission-denied": "Keine Berechtigung für diese Aktion.",
    "unavailable": "Keine Verbindung. Bitte Internet prüfen."
  };
  return map[error?.code] || "Etwas ist schiefgelaufen. Bitte erneut versuchen.";
}

function busy(button, isBusy) {
  if (!button) return;
  button.disabled = isBusy;
  if (isBusy) { button.dataset.label = button.textContent; button.textContent = "Bitte warten …"; }
  else if (button.dataset.label) button.textContent = button.dataset.label;
}

function li(whoText, metaText, actions = []) {
  const item = document.createElement("li");
  const who = document.createElement("span");
  who.className = "who";
  who.textContent = whoText;
  if (metaText) {
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = metaText;
    who.append(meta);
  }
  const box = document.createElement("span");
  box.className = "actions";
  for (const a of actions) box.append(a);
  item.append(who, box);
  return item;
}

function smallButton(label, onClick, variant = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `btn btn-sm ${variant}`.trim();
  b.textContent = label;
  b.addEventListener("click", async () => {
    busy(b, true);
    try { await onClick(); } catch (e) { console.error(e); toast(friendlyError(e), true); }
    finally { busy(b, false); }
  });
  return b;
}

// ---------- Konfiguration & Karte ----------

async function loadConfig() {
  const res = await fetch("/api/config", { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error("Konfiguration fehlt. Umgebungsvariablen in Cloudflare prüfen.");
  return res.json();
}

// Karte: OpenStreetMap über Leaflet – kostenlos, kein API-Schlüssel nötig.
const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/";

function loadLeaflet() {
  return new Promise((resolve, reject) => {
    if (window.L) return resolve();
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = LEAFLET + "leaflet.css";
    css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
    css.crossOrigin = "";
    document.head.append(css);
    const s = document.createElement("script");
    s.src = LEAFLET + "leaflet.js";
    s.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
    s.crossOrigin = "";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Karte konnte nicht geladen werden."));
    document.head.append(s);
  });
}

async function initMap() {
  try {
    await loadLeaflet();
    $("mapPlaceholder")?.remove();
    map = L.map("map", { zoomControl: true }).setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
  } catch (e) {
    console.error(e);
    $("mapPlaceholder").textContent = e.message;
  }
}

function pinIcon(color, label) {
  const el = document.createElement("div");
  el.className = "pin";
  el.style.background = color;
  el.textContent = label;
  return L.divIcon({ html: el, className: "", iconSize: null, iconAnchor: [0, 0] });
}

function setMarker(key, position, label, color) {
  if (!map) return;
  const latlng = [position.lat, position.lng];
  let m = markers.get(key);
  if (!m) {
    m = L.marker(latlng, { icon: pinIcon(color, label), title: label, keyboard: true }).addTo(map);
    markers.set(key, m);
  } else {
    m.setLatLng(latlng);
  }
}

function removeMarker(key) {
  const m = markers.get(key);
  if (m) { m.remove(); markers.delete(key); }
}

function focusOn(position) {
  if (!map) return;
  const latlng = position.lat !== undefined ? [position.lat, position.lng] : position;
  map.setView(latlng, Math.max(map.getZoom(), 16));
}

// ---------- Anmeldung ----------

function setupRecaptcha() {
  recaptcha?.clear();
  recaptcha = new RecaptchaVerifier(auth, "recaptcha-container", { size: "invisible" });
}

async function sendCode(event) {
  event.preventDefault();
  const phone = normalizePhone($("loginPhone").value);
  if (!phone) return toast("Bitte eine gültige Nummer eingeben, z. B. +41 79 123 45 67.", true);
  const btn = $("sendCodeBtn");
  busy(btn, true);
  try {
    if (!recaptcha) setupRecaptcha();
    confirmation = await signInWithPhoneNumber(auth, phone, recaptcha);
    $("phoneForm").hidden = true;
    $("codeForm").hidden = false;
    $("smsCode").focus();
    toast("SMS-Code wurde gesendet.");
  } catch (e) {
    console.error(e);
    toast(friendlyError(e), true);
    setupRecaptcha();
  } finally {
    busy(btn, false);
  }
}

async function confirmCode(event) {
  event.preventDefault();
  const code = $("smsCode").value.trim();
  if (!/^\d{6}$/.test(code)) return toast("Der Code hat 6 Ziffern.", true);
  if (!confirmation) return toast("Bitte zuerst einen SMS-Code anfordern.", true);
  const btn = event.submitter;
  busy(btn, true);
  try {
    await confirmation.confirm(code);
  } catch (e) {
    console.error(e);
    toast(friendlyError(e), true);
  } finally {
    busy(btn, false);
  }
}

function resetLoginForm() {
  confirmation = null;
  $("codeForm").hidden = true;
  $("phoneForm").hidden = false;
  $("smsCode").value = "";
}

// ---------- Eigener Standort ----------

function setSharingUI(on, text) {
  $("sharePill").textContent = on ? "An" : "Aus";
  $("sharePill").classList.toggle("on", on);
  $("shareBtn").hidden = on;
  $("stopBtn").hidden = !on;
  if (text) $("shareStatus").textContent = text;
}

function startSharing() {
  const user = auth.currentUser;
  if (!user) return;
  if (!("geolocation" in navigator)) return toast("Dein Gerät unterstützt keine Ortung.", true);
  if (watchId !== null) return;

  setSharingUI(true, "Standort wird ermittelt …");
  let first = true;
  watchId = navigator.geolocation.watchPosition(async (pos) => {
    const point = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    setMarker("me", point, "Ich", "#1769e0");
    if (first) { focusOn(point); first = false; }

    // Höchstens alle 10 Sekunden speichern (spart Akku und Firestore-Kosten)
    const now = Date.now();
    if (now - lastWrite < 10000) return;
    lastWrite = now;
    try {
      await setDoc(doc(db, "locations", user.uid), {
        lat: point.lat, lng: point.lng,
        accuracy: Math.round(pos.coords.accuracy),
        sharing: true, updatedAt: serverTimestamp()
      });
      setSharingUI(true, `Wird geteilt · Genauigkeit ca. ${Math.round(pos.coords.accuracy)} m`);
    } catch (e) {
      console.error(e);
      toast(friendlyError(e), true);
    }
  }, (err) => {
    const msg = err.code === 1
      ? "Ortung verweigert. Erlaube den Standortzugriff in den Browser-Einstellungen."
      : "Standort konnte nicht ermittelt werden.";
    toast(msg, true);
    stopSharing();
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

async function stopSharing() {
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  lastWrite = 0;
  removeMarker("me");
  setSharingUI(false, "Dein Standort wird nicht geteilt.");
  const user = auth.currentUser;
  if (!user) return;
  try {
    // Koordinaten werden entfernt – es bleibt nur "sharing: false".
    await setDoc(doc(db, "locations", user.uid), { sharing: false, updatedAt: serverTimestamp() });
  } catch (e) {
    console.error(e);
    toast(friendlyError(e), true);
  }
}

// ---------- Anfragen ----------

async function sendRequest(event) {
  event.preventDefault();
  const user = auth.currentUser;
  const target = normalizePhone($("targetPhone").value);
  if (!target) return toast("Bitte eine gültige Nummer eingeben.", true);
  if (target === user.phoneNumber) return toast("Das ist deine eigene Nummer.", true);
  const btn = event.submitter;
  busy(btn, true);
  try {
    await addDoc(collection(db, "locationRequests"), {
      requesterUid: user.uid,
      requesterPhone: user.phoneNumber,
      targetPhone: target,
      status: "pending",
      createdAt: serverTimestamp()
    });
    $("targetPhone").value = "";
    toast("Anfrage gesendet. Die Person muss sie in Locational annehmen.");
  } catch (e) {
    console.error(e);
    toast(friendlyError(e), true);
  } finally {
    busy(btn, false);
  }
}

async function acceptRequest(id, data) {
  const user = auth.currentUser;
  const batch = writeBatch(db);
  batch.update(doc(db, "locationRequests", id), {
    status: "accepted", targetUid: user.uid, respondedAt: serverTimestamp()
  });
  batch.set(doc(db, "shares", `${user.uid}_${data.requesterUid}`), {
    ownerUid: user.uid, viewerUid: data.requesterUid,
    ownerPhone: user.phoneNumber, viewerPhone: data.requesterPhone,
    createdAt: serverTimestamp()
  });
  await batch.commit();
  toast(`${data.requesterPhone} sieht jetzt deinen Standort, solange du ihn freigibst.`);
}

async function declineRequest(id) {
  const user = auth.currentUser;
  await updateDoc(doc(db, "locationRequests", id), {
    status: "declined", targetUid: user.uid, respondedAt: serverTimestamp()
  });
  toast("Anfrage abgelehnt.");
}

const STATUS_TEXT = { pending: "Wartet", accepted: "Angenommen", declined: "Abgelehnt" };

function listenRequests(user) {
  // Eingehend
  unsubs.push(onSnapshot(
    query(collection(db, "locationRequests"),
      where("targetPhone", "==", user.phoneNumber), where("status", "==", "pending")),
    (snap) => {
      const list = $("incomingList");
      list.replaceChildren();
      snap.forEach((d) => {
        const data = d.data();
        list.append(li(data.requesterPhone, `möchte deinen Standort sehen · ${formatTime(data.createdAt)}`, [
          smallButton("Annehmen", () => acceptRequest(d.id, data)),
          smallButton("Ablehnen", () => declineRequest(d.id), "btn-ghost")
        ]));
      });
      $("incomingEmpty").hidden = !snap.empty;
    },
    (e) => console.error(e)
  ));

  // Ausgehend
  unsubs.push(onSnapshot(
    query(collection(db, "locationRequests"), where("requesterUid", "==", user.uid)),
    (snap) => {
      const list = $("outgoingList");
      list.replaceChildren();
      snap.forEach((d) => {
        const data = d.data();
        const item = li(data.targetPhone, `${STATUS_TEXT[data.status] || data.status} · ${formatTime(data.createdAt)}`, [
          smallButton("Entfernen", () => deleteDoc(doc(db, "locationRequests", d.id)), "btn-ghost")
        ]);
        item.querySelector(".meta").classList.add(`status-${data.status}`);
        list.append(item);
      });
    },
    (e) => console.error(e)
  ));
}

// ---------- Freigaben ----------

function listenShares(user) {
  // Wer sieht mich?
  unsubs.push(onSnapshot(
    query(collection(db, "shares"), where("ownerUid", "==", user.uid)),
    (snap) => {
      const list = $("ownerSharesList");
      list.replaceChildren();
      snap.forEach((d) => {
        const data = d.data();
        list.append(li(data.viewerPhone, `seit ${formatTime(data.createdAt)}`, [
          smallButton("Entziehen", async () => {
            await deleteDoc(doc(db, "shares", d.id));
            toast("Freigabe entzogen.");
          }, "btn-danger")
        ]));
      });
      $("ownerSharesEmpty").hidden = !snap.empty;
    },
    (e) => console.error(e)
  ));

  // Wen sehe ich?
  unsubs.push(onSnapshot(
    query(collection(db, "shares"), where("viewerUid", "==", user.uid)),
    (snap) => {
      const list = $("viewerSharesList");
      list.replaceChildren();
      const active = new Set();
      snap.forEach((d) => {
        const data = d.data();
        active.add(data.ownerUid);
        const metaId = `meta-${data.ownerUid}`;
        const item = li(data.ownerPhone, "Warte auf Standort …", [
          smallButton("Zeigen", async () => {
            const m = markers.get(data.ownerUid);
            if (m) focusOn(m.getLatLng()); else toast("Diese Person teilt ihren Standort gerade nicht.");
          }),
          smallButton("Entfernen", () => deleteDoc(doc(db, "shares", d.id)), "btn-ghost")
        ]);
        item.querySelector(".meta").id = metaId;
        list.append(item);
        watchFriend(data.ownerUid, data.ownerPhone);
      });
      // Nicht mehr freigegebene Personen entfernen
      for (const [uid, unsub] of viewerLocationUnsubs) {
        if (!active.has(uid)) { unsub(); viewerLocationUnsubs.delete(uid); removeMarker(uid); }
      }
      $("viewerSharesEmpty").hidden = !snap.empty;
    },
    (e) => console.error(e)
  ));
}

function watchFriend(ownerUid, ownerPhone) {
  if (viewerLocationUnsubs.has(ownerUid)) return;
  const unsub = onSnapshot(doc(db, "locations", ownerUid), (snap) => {
    const meta = $(`meta-${ownerUid}`);
    const data = snap.data();
    if (data?.sharing && typeof data.lat === "number") {
      setMarker(ownerUid, { lat: data.lat, lng: data.lng }, ownerPhone, "#1f8a4c");
      if (meta) meta.textContent = `Zuletzt: ${formatTime(data.updatedAt)}`;
    } else {
      removeMarker(ownerUid);
      if (meta) meta.textContent = "Teilt gerade nicht";
    }
  }, () => {
    removeMarker(ownerUid);
    viewerLocationUnsubs.delete(ownerUid);
  });
  viewerLocationUnsubs.set(ownerUid, unsub);
}

// ---------- Sitzung ----------

function stopListeners() {
  while (unsubs.length) unsubs.pop()();
  for (const unsub of viewerLocationUnsubs.values()) unsub();
  viewerLocationUnsubs.clear();
  for (const key of [...markers.keys()]) removeMarker(key);
}

function onAuthChange(user) {
  stopListeners();
  const loggedIn = Boolean(user);
  $("loginCard").hidden = loggedIn;
  $("appArea").hidden = !loggedIn;
  $("userBox").hidden = !loggedIn;
  if (!loggedIn) { resetLoginForm(); setSharingUI(false, "Dein Standort wird nicht geteilt."); return; }
  $("userPhone").textContent = user.phoneNumber;
  listenRequests(user);
  listenShares(user);
}

async function logout() {
  await stopSharing();
  await signOut(auth);
  toast("Abgemeldet.");
}

// ---------- Start ----------

async function start() {
  try {
    config = await loadConfig();
  } catch (e) {
    console.error(e);
    toast(e.message, true);
    return;
  }

  const app = initializeApp(config.firebase);
  auth = getAuth(app);
  auth.languageCode = "de";
  db = getFirestore(app);

  $("phoneForm").addEventListener("submit", sendCode);
  $("codeForm").addEventListener("submit", confirmCode);
  $("changeNumberBtn").addEventListener("click", resetLoginForm);
  $("requestForm").addEventListener("submit", sendRequest);
  $("shareBtn").addEventListener("click", startSharing);
  $("stopBtn").addEventListener("click", stopSharing);
  $("logoutBtn").addEventListener("click", logout);

  onAuthStateChanged(auth, onAuthChange);
}

initMap();   // Karte lädt unabhängig von der Konfiguration
start();
