// Map, address and timezone lookups. These run in the browser so the installed app needs no server.
import { plusCode } from "./pluscode.js";

// The Google key stays in this device's storage and is sent only to Google.
export const mapsKey = () => localStorage.getItem("googleMapsKey") || "";
export const setMapsKey = (k) => (k ? localStorage.setItem("googleMapsKey", k) : localStorage.removeItem("googleMapsKey"));

const G = "https://maps.googleapis.com/maps/api";

// Measured from the sample: the thumbnail covers 100x100 map px at zoom 16, upscaled.
// Asking Google for the same small size makes its logo come out at the sample's size too.
const MAP_SIZE = 100, MAP_ZOOM = 16;

const get = (url, opts = {}) => fetch(url, { signal: AbortSignal.timeout(12000), ...opts });

async function googleJson(path, params) {
  const r = await get(`${G}/${path}/json?${new URLSearchParams({ ...params, key: mapsKey() })}`);
  const j = await r.json();
  if (j.status !== "OK") throw new Error(`Google ${path}: ${j.error_message || j.errorMessage || j.status}`);
  return j;
}

// "Ff92+3h9, Iqbal Nagar, Punjab , Pakistan" – the sample leaves a gap where the postcode would go.
const addressLine = (first, city, state, zip, country) =>
  [first, city, (state || zip) && `${state} ${zip}`, country].filter(Boolean).join(", ");
const titleCase = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

async function googlePlace(lat, lng) {
  const { results, plus_code } = await googleJson("geocode", { latlng: `${lat},${lng}`, language: "en" });
  const find = (...types) => {
    for (const t of types) for (const r of results) {
      const c = r.address_components.find((c) => c.types.includes(t));
      if (c) return c;
    }
  };
  const name = (...t) => find(...t)?.long_name || "";
  const city = name("locality", "postal_town", "sublocality", "administrative_area_level_3", "administrative_area_level_2");
  const state = name("administrative_area_level_1"), country = name("country"), zip = name("postal_code");
  // Like the sample, describe Google's nearest address; its plus code can differ from the exact point's.
  const parts = results[0].formatted_address.split(", ");
  const code = /^\w{2,8}\+\w{2,3}/.exec(parts[0])?.[0];
  const cut = parts.findIndex((p) => p === city || (state && p.startsWith(state)) || p === country);
  const first = code ? titleCase(code) : cut > 0 ? parts.slice(0, cut).join(", ")
    : titleCase(plus_code?.compound_code?.split(" ")[0] || plusCode(lat, lng));
  return {
    title: [city, state, country].filter(Boolean).join(", "),
    address: addressLine(first, city, state, zip, country),
    countryCode: find("country")?.short_name || "",
  };
}

async function osmPlace(lat, lng) {
  const q = new URLSearchParams({ format: "jsonv2", lat, lon: lng, zoom: 16, "accept-language": "en" });
  const r = await get(`https://nominatim.openstreetmap.org/reverse?${q}`);
  const { address: a = {} } = await r.json();
  const city = a.city || a.town || a.village || a.suburb || a.county || a.subdistrict || a.district || "";
  const state = a.state || "", country = a.country || "";
  return {
    title: [city, state, country].filter(Boolean).join(", "),
    address: addressLine(titleCase(plusCode(lat, lng)), city, state, a.postcode || "", country),
    countryCode: (a.country_code || "").toUpperCase(),
  };
}

export async function lookup(lat, lng) {
  const out = { title: "", address: "", countryCode: "", offsetMinutes: null, source: "google", warnings: [] };
  if (mapsKey()) {
    const [place, tz] = await Promise.allSettled([
      googlePlace(lat, lng),
      googleJson("timezone", { location: `${lat},${lng}`, timestamp: Math.floor(Date.now() / 1000) }),
    ]);
    if (tz.status === "fulfilled") out.offsetMinutes = (tz.value.rawOffset + tz.value.dstOffset) / 60;
    else out.warnings.push(tz.reason.message);
    if (place.status === "fulfilled") return { ...out, ...place.value };
    out.warnings.push(place.reason.message);
  }
  out.source = "osm";
  try { Object.assign(out, await osmPlace(lat, lng)); }
  catch (e) { out.warnings.push(`Address lookup failed: ${e.message}`); }
  return out;
}

export async function mapImage(lat, lng) {
  let warning = "";
  if (mapsKey()) {
    const q = new URLSearchParams({ center: `${lat},${lng}`, zoom: MAP_ZOOM, size: `${MAP_SIZE}x${MAP_SIZE}`, scale: 2, maptype: "satellite", key: mapsKey() });
    const r = await get(`${G}/staticmap?${q}`);
    if (r.ok) return { source: "google", bitmap: await createImageBitmap(await r.blob()) };
    warning = `Google staticmap: ${(await r.text()).slice(0, 200)}`;
  }
  // No key (or Google refused): same ground area from Esri World Imagery.
  const R = 6378137, half = (MAP_SIZE / 2) * ((2 * Math.PI * R) / (256 * 2 ** MAP_ZOOM));
  const x = (R * lng * Math.PI) / 180, y = R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const q = new URLSearchParams({ bbox: [x - half, y - half, x + half, y + half].join(), bboxSR: 3857, imageSR: 3857, size: "200,200", format: "jpg", f: "image" });
  const r = await get(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?${q}`);
  if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) throw new Error(`Esri imagery: HTTP ${r.status}`);
  return { source: "esri", warning, bitmap: await createImageBitmap(await r.blob()) };
}

// Noto's waved flags, the same artwork as in the sample.
export async function flagImage(cc) {
  const hex = "u" + [...cc].map((c) => (0x1f1a5 + c.charCodeAt(0)).toString(16)).join("_");
  const r = await get(`https://raw.githubusercontent.com/googlefonts/noto-emoji/main/third_party/region-flags/waved-svg/emoji_${hex}.svg`);
  if (!r.ok) throw new Error("No such flag");
  // Give the SVG a pixel size; Firefox won't draw it to a canvas otherwise.
  const svg = (await r.text()).replace("<svg ", '<svg width="1000" height="1000" ');
  const img = new Image(1000, 1000);
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await img.decode();
  return img;
}
