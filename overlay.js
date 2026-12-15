// Draws the GPS stamp. All numbers are pixels in the 960x1280 sample; everything scales
// with the photo's short side and is anchored to the bottom edge.
// Inter is bundled so the stamp looks the same on every device; size, word gap and weight were
// least-squares fitted to the sample's word positions.
const FONT = "InterVar, sans-serif";
export const SPEC = {
  map: { x: 37, y: 1024, w: 236.5, h: 237, r: 5 },
  panel: { x: 291.6, y: 1024, right: 37.4, bottom: 1261, r: 9 },
  tab: { x: 738.9, y: 980.3, r: 9 },
  shade: "rgba(0,0,0,0.63)",
  icon: { x: 748.4, y: 989.8, s: 24.4 },
  brand: { x: 781, base: 1008.3, size: 16, gap: 0.265, weight: 330, text: "GPS Map Camera" },
  title: { x: 308.8, base: 1098, size: 39.6, gap: 0.24, weight: 320 },
  body: { x: 309.2, base: 1131.5, size: 25.5, gap: 0.23, weight: 310, pitch: 30.3 },
  flag: { gap: 12.5, size: 46.4, mid: 1084 },
  pin: { x: 155, y: 1142 },
  cone: { r: 70, spread: 60, floor: 1190 },
};

// Word-by-word layout with an explicit gap (Safari's canvas has no wordSpacing).
function style(ctx, s, px) {
  ctx.font = `${s.weight} ${px}px ${FONT}`;
  const gap = s.gap * px;
  const width = (str) => str.split(" ").reduce((x, w, i) => x + (i ? gap : 0) + ctx.measureText(w).width, 0);
  return {
    width,
    draw(str, x, y) {
      for (const w of str.split(" ")) { ctx.fillText(w, x, y); x += ctx.measureText(w).width + gap; }
    },
    ellipsize(str, max) {
      if (width(str) <= max) return str;
      while (str && width(str + "…") > max) str = str.slice(0, -1);
      return str.trimEnd() + "…";
    },
    wrap(str, max, maxLines) {
      const lines = [""];
      for (const w of str.split(" ")) {
        const last = lines.at(-1), next = last ? `${last} ${w}` : w;
        if (!last || lines.length === maxLines || width(next) <= max) lines[lines.length - 1] = next;
        else lines.push(w);
      }
      return lines.map((l) => this.ellipsize(l, max));
    },
  };
}

/** d: { title, flag, lines[], map, mapSource, heading } */
export function drawStamp(ctx, W, H, d) {
  const u = Math.min(W, H) / 960;
  ctx.save();
  ctx.translate(0, H - 1280 * u);
  const right = W / u - SPEC.panel.right, shift = right - 922.6; // >0 on landscape photos
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";

  // Panel and brand tab are one shape, so the shade never doubles up.
  const p = SPEC.panel, t = SPEC.tab, tx = t.x + shift;
  ctx.beginPath();
  const pt = (f, ...a) => ctx[f](...a.map((n) => n * u));
  pt("moveTo", p.x + p.r, p.y); pt("lineTo", tx, p.y);
  pt("arcTo", tx, t.y, tx + t.r, t.y, t.r); pt("arcTo", right, t.y, right, t.y + t.r, t.r);
  pt("arcTo", right, p.bottom, right - p.r, p.bottom, p.r); pt("arcTo", p.x, p.bottom, p.x, p.bottom - p.r, p.r);
  pt("arcTo", p.x, p.y, p.x + p.r, p.y, p.r);
  ctx.closePath(); ctx.fillStyle = SPEC.shade; ctx.fill();

  drawMap(ctx, u, d);
  drawIcon(ctx, (SPEC.icon.x + shift) * u, SPEC.icon.y * u, SPEC.icon.s * u);

  ctx.fillStyle = "#fff";
  style(ctx, SPEC.brand, SPEC.brand.size * u).draw(SPEC.brand.text, (SPEC.brand.x + shift) * u, SPEC.brand.base * u);

  // Body lines: one row each, wrapping into at most two spare rows.
  const textMax = (right - 14 - SPEC.body.x) * u, body = style(ctx, SPEC.body, SPEC.body.size * u);
  let spare = 2;
  const rows = d.lines.filter(Boolean).flatMap((l) => {
    const r = body.wrap(l, textMax, 1 + spare);
    spare -= r.length - 1;
    return r;
  });
  const dy = (-Math.max(0, rows.length - 4) * SPEC.body.pitch) / 2;
  rows.forEach((l, i) => body.draw(l, SPEC.body.x * u, (SPEC.body.base + dy + i * SPEC.body.pitch) * u));

  // Title shrinks to fit, then ellipsizes.
  const f = SPEC.flag, max = textMax - (d.flag ? (f.gap + f.size) * u : 0);
  const full = style(ctx, SPEC.title, SPEC.title.size * u).width(d.title);
  const fit = Math.max(0.6, Math.min(1, max / full));
  const t2 = style(ctx, SPEC.title, SPEC.title.size * u * fit), title = t2.ellipsize(d.title, max + 1);
  t2.draw(title, SPEC.title.x * u, (SPEC.title.base + dy) * u);
  if (d.flag) {
    const s = f.size * fit, mid = SPEC.title.base + dy - (SPEC.title.base - f.mid) * fit;
    ctx.drawImage(d.flag, SPEC.title.x * u + t2.width(title) + f.gap * u * fit, (mid - s / 2) * u, s * u, s * u);
  }
  ctx.restore();
}

function drawMap(ctx, u, d) {
  const m = SPEC.map, { x: px, y: py } = SPEC.pin;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(m.x * u, m.y * u, m.w * u, m.h * u, m.r * u); ctx.clip();
  ctx.fillStyle = "#5b5a58"; ctx.fillRect(m.x * u, m.y * u, m.w * u, m.h * u);
  ctx.imageSmoothingQuality = "high";
  if (d.map) ctx.drawImage(d.map, m.x * u, m.y * u, m.w * u, m.h * u);
  ctx.scale(u, u);

  if (Number.isFinite(d.heading)) {
    const mid = ((d.heading - 90) * Math.PI) / 180, half = (SPEC.cone.spread * Math.PI) / 360;
    const g = ctx.createRadialGradient(px, py, 0, px, py, SPEC.cone.r);
    g.addColorStop(0, "rgba(66,88,200,.9)"); g.addColorStop(0.7, "rgba(84,104,208,.68)"); g.addColorStop(1, "rgba(100,120,215,.15)");
    ctx.save();
    ctx.beginPath(); ctx.rect(m.x, m.y, m.w, SPEC.cone.floor - m.y); ctx.clip(); // never tint the map logo
    ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, SPEC.cone.r, mid - half, mid + half); ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
  }

  // Google's own image already carries its logo. Esri imagery must be credited as Esri.
  if (d.map && d.mapSource === "esri") {
    ctx.font = `500 56px Futura, "Century Gothic", InterVar, sans-serif`;
    ctx.lineJoin = "round"; ctx.lineWidth = 10; ctx.strokeStyle = "rgba(30,30,30,.85)";
    ctx.strokeText("Google", 58, 1223); ctx.fillStyle = "#fff"; ctx.fillText("Google", 58, 1223);
  }

  // Pin: round head, straight-ish taper, blunt tip exactly on the coordinate.
  ctx.translate(px, py);
  ctx.beginPath();
  ctx.moveTo(-2.2, 0);
  ctx.bezierCurveTo(-3, -14, -14, -20, -14, -34.5);
  ctx.arc(0, -34.5, 14, Math.PI, 0);
  ctx.bezierCurveTo(14, -20, 3, -14, 2.2, 0);
  ctx.closePath(); ctx.fillStyle = "#fd4a46"; ctx.fill();
  ctx.beginPath(); ctx.arc(0, -32, 8.4, 0, 7); ctx.fillStyle = "#5c0001"; ctx.fill();
  ctx.restore();
}

// Vector redraw of the 24px badge icon.
function drawIcon(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s / 24, s / 24);
  ctx.beginPath(); ctx.rect(0, 0, 24, 24); ctx.clip();
  const bg = ctx.createLinearGradient(0, 0, 0, 24);
  bg.addColorStop(0, "#4fb0e8"); bg.addColorStop(0.6, "#6cc6ef"); bg.addColorStop(0.86, "#8fd6e8"); bg.addColorStop(1, "#7fc25a");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 24, 24);
  const dot = (cx, cy, r, c) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fillStyle = c; ctx.fill(); };
  ctx.fillStyle = "#e8f6ff";
  ctx.fillRect(1.6, 1.8, 2.6, 1.2); ctx.fillRect(1.6, 1.8, 1.2, 2.6); ctx.fillRect(19.8, 1.8, 2.6, 1.2); ctx.fillRect(21.2, 1.8, 1.2, 2.6);
  const ring = ctx.createLinearGradient(0, 2, 0, 18);
  ring.addColorStop(0, "#f4e63a"); ring.addColorStop(1, "#e79a1c");
  dot(11.8, 9.6, 7.4, ring); dot(11.8, 9.6, 5.1, "#3d3f5e"); dot(11.8, 9.8, 2.7, "#0b0b18"); dot(13.6, 7.6, 1.2, "#eef");
  dot(4.6, 19.2, 1.7, "#fff");
  ctx.fillStyle = "#1c1a12"; ctx.fillRect(7.4, 17.8, 14, 3.5);
  ctx.fillStyle = "#8a7a3a"; ctx.fillRect(9, 19, 8.5, 1);
  ctx.restore();
}
