import { drawStamp } from "./overlay.js";
import { readExif } from "./exif.js";
import { lookup as findPlace, mapImage, flagImage, mapsKey, setMapsKey } from "./lookup.js";

const $ = (id) => document.getElementById(id);
const canvas = $("canvas"), ctx = canvas.getContext("2d");
const MAX_SIDE = 4096; // iOS Safari refuses very large canvases
const state = { photo: null, name: "photo", map: null, mapSource: "", flag: null };
let request = 0, timer;

const pad = (n) => String(n).padStart(2, "0");
const offsetText = (min) => `${min < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`;
// Wall-clock "now" at a given offset, in datetime-local format.
const nowAt = (min) => new Date(Date.now() + min * 60000).toISOString().slice(0, 16);
const deviceOffset = -new Date().getTimezoneOffset();
let hasExifTime = false, timeEdited = false, coordsFromPhoto = false;

function status(msg, bad = false) { $("status").textContent = msg; $("status").classList.toggle("bad", bad); }

function coords() {
  const num = (s) => (/^\s*[+-]?\d+(\.\d+)?\s*°?\s*$/.test(s) ? parseFloat(s) : NaN);
  const lat = num($("lat").value), lng = num($("lng").value);
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function dateLine() {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec($("when").value);
  if (!m) return "";
  const [, y, mo, d, h, mi] = m;
  const day = new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return `${day}, ${d}/${mo}/${y} ${pad(h % 12 || 12)}:${mi} ${h < 12 ? "AM" : "PM"} GMT ${$("offset").value.trim()}`;
}

function render() {
  if (!state.photo) return;
  const { width: w, height: h } = state.photo, k = Math.min(1, MAX_SIDE / Math.max(w, h));
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  ctx.drawImage(state.photo, 0, 0, canvas.width, canvas.height);
  const c = coords();
  if (c) {
    const note = $("note").value.trim();
    drawStamp(ctx, canvas.width, canvas.height, {
      title: $("title").value.trim(), flag: state.flag,
      lines: [$("address").value.trim(), `Lat ${c.lat.toFixed(6)}° Long ${c.lng.toFixed(6)}°`, dateLine(), note && `Note : ${note}`],
      map: state.map, mapSource: state.mapSource, heading: $("heading").value === "" ? NaN : Number($("heading").value),
    });
  }
  $("save").disabled = !c; $("share").disabled = !c;
}

async function loadFlag() {
  const cc = $("cc").value.trim().toUpperCase();
  state.flag = null;
  if (/^[A-Z]{2}$/.test(cc)) {
    const img = await flagImage(cc).catch(() => null);
    if ($("cc").value.trim().toUpperCase() !== cc) return; // changed while loading
    state.flag = img;
  }
  render();
}

async function lookup() {
  const c = coords(), id = ++request;
  state.map = state.flag = null;
  for (const f of ["title", "cc", "address"]) $(f).value = "";
  render();
  if (!c) return status($("lat").value && $("lng").value ? "Those coordinates aren't valid. Use decimal degrees, like 30.466913 and 72.450748." : "Enter a latitude and longitude. You can paste both at once.", !!($("lat").value && $("lng").value));
  const offline = "No connection. Coordinates and time are stamped; the map and address will load when you're back online.";
  if (!navigator.onLine) return status(offline);
  status("Looking up this location…");
  const [place, map] = await Promise.allSettled([findPlace(c.lat, c.lng), mapImage(c.lat, c.lng)]);
  if (id !== request) return; // a newer lookup has started
  const problems = [];
  let google = true;
  if (place.status === "fulfilled") {
    const p = place.value;
    $("title").value = p.title; $("cc").value = p.countryCode; $("address").value = p.address;
    if (p.offsetMinutes !== null) {
      $("offset").value = offsetText(p.offsetMinutes);
      if (!hasExifTime && !timeEdited) $("when").value = nowAt(p.offsetMinutes);
    }
    google &&= p.source === "google"; problems.push(...p.warnings);
  } else problems.push(place.reason.message);
  if (map.status === "fulfilled") {
    state.map = map.value.bitmap; state.mapSource = map.value.source;
    google &&= map.value.source === "google";
    if (map.value.warning) problems.push(map.value.warning);
  } else problems.push(map.reason.message);
  await loadFlag();
  if (id !== request) return;
  // fetch() rejects with a TypeError when it can't reach the network at all.
  if (map.status === "rejected" && map.reason instanceof TypeError && !$("title").value) status(offline);
  else if (problems.length) status(problems.join(" "), true);
  else status(google ? "Map and address from Google Maps." : "Using Esri imagery and OpenStreetMap. Add a Google Maps key below to use Google. Check the GMT offset.");
}
const lookupSoon = () => { clearTimeout(timer); timer = setTimeout(lookup, 600); };

function setCoords(lat, lng) { $("lat").value = lat.toFixed(6); $("lng").value = lng.toFixed(6); lookup(); }

async function openPhoto(file) {
  if (!file) return;
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { return status("This browser can't open that file. Try a JPEG or PNG.", true); }
  state.photo = bitmap; state.name = file.name.replace(/\.[^.]+$/, "") || "photo";
  canvas.hidden = false; $("empty").hidden = true;
  const exif = await readExif(file);
  hasExifTime = !!exif.taken; timeEdited = false;
  $("when").value = exif.taken || nowAt(deviceOffset);
  if (exif.offset) $("offset").value = exif.offset;
  if (exif.heading !== undefined) $("heading").value = exif.heading;
  // Coordinates the user entered win; ones read from a previous photo never carry over.
  if (exif.lat !== undefined && (coordsFromPhoto || !coords())) { setCoords(exif.lat, exif.lng); coordsFromPhoto = true; }
  else if (coordsFromPhoto) { $("lat").value = $("lng").value = ""; coordsFromPhoto = false; lookup(); }
  else render();
}

$("photo").addEventListener("change", (e) => openPhoto(e.target.files[0]));
for (const ev of ["dragover", "dragleave", "drop"]) $("drop").addEventListener(ev, (e) => {
  e.preventDefault(); $("drop").classList.toggle("over", ev === "dragover");
  if (ev === "drop") openPhoto(e.dataTransfer.files[0]);
});
for (const id of ["lat", "lng"]) $(id).addEventListener("input", () => {
  const both = /^\s*([+-]?\d+\.?\d*)°?\s*[,\s]\s*([+-]?\d+\.?\d*)°?\s*$/.exec($(id).value);
  if (both) { $("lat").value = both[1]; $("lng").value = both[2]; }
  coordsFromPhoto = false;
  lookupSoon();
});
for (const id of ["title", "cc", "address", "when", "offset", "note", "heading"]) $(id).addEventListener("input", () => {
  if (id === "when") timeEdited = true;
  if (id === "cc") loadFlag(); else render();
});
$("form").addEventListener("submit", (e) => e.preventDefault());

$("locate").addEventListener("click", () => {
  if (!window.isSecureContext) return status("Location needs the https address shown when the server starts.", true);
  status("Getting your location…");
  navigator.geolocation.getCurrentPosition(
    (p) => { coordsFromPhoto = false; setCoords(p.coords.latitude, p.coords.longitude); },
    (e) => status(`Couldn't get your location: ${e.message}`, true),
    { enableHighAccuracy: true, timeout: 15000 });
});

const output = () => new Promise((r) => canvas.toBlob((b) => r(new File([b], `${state.name}-stamped.jpg`, { type: "image/jpeg" })), "image/jpeg", 0.93));
async function share() {
  try { await navigator.share({ files: [await output()] }); } catch (e) { if (e.name !== "AbortError") status(e.message, true); }
}
const canShare = !!navigator.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] });
const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// On iOS only the share sheet can put an image in Photos, so Save opens it there.
const saveViaShare = iOS && canShare;
$("share").hidden = !canShare || saveViaShare;
$("share").addEventListener("click", share);
$("save").addEventListener("click", async () => {
  if (saveViaShare) return share();
  const f = await output(), a = document.createElement("a");
  a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});

// Google key, kept on this device.
$("key").value = mapsKey();
$("key").addEventListener("change", () => { setMapsKey($("key").value.trim()); if (coords()) lookup(); });

// Install and offline support.
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
let installPrompt;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; $("install").hidden = false; });
addEventListener("appinstalled", () => { $("install").hidden = true; });
$("install").addEventListener("click", async () => {
  installPrompt.prompt();
  await installPrompt.userChoice;
  $("install").hidden = true; // a prompt can only be used once
});
$("ios-install").hidden = !iOS || !!installed;
// Retry a lookup that failed offline, unless the user has filled the text in by hand.
const retry = () => { if (navigator.onLine && coords() && !state.map && !$("title").value && !$("address").value) lookup(); };
addEventListener("online", retry);
document.addEventListener("visibilitychange", () => { if (!document.hidden) retry(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Offline support unavailable:", e.message));

$("offset").value = offsetText(deviceOffset); $("when").value = nowAt(deviceOffset);
document.fonts.load("320 20px InterVar").then(render);
