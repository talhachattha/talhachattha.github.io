// Minimal JPEG EXIF reader: GPS position, compass direction and capture time.
export async function readExif(file) {
  const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  try {
    if (v.getUint16(0) !== 0xffd8) return {};
    let p = 2;
    while (p < v.byteLength - 4) {
      const marker = v.getUint16(p), len = v.getUint16(p + 2);
      if (marker === 0xffe1 && v.getUint32(p + 4) === 0x45786966) return parse(v, p + 10);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      p += 2 + len;
    }
  } catch { /* damaged EXIF: treat as missing */ }
  return {};
}

function parse(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (o) => v.getUint16(o, le), u32 = (o) => v.getUint32(o, le);
  const ifd = (off) => {
    const tags = {};
    for (let i = 0, n = u16(t + off); i < n; i++) {
      const e = t + off + 2 + i * 12, type = u16(e + 2), count = u32(e + 4);
      const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 }[type] * count;
      const at = size > 4 ? t + u32(e + 8) : e + 8;
      tags[u16(e)] =
        type === 2 ? Array.from({ length: count }, (_, k) => String.fromCharCode(v.getUint8(at + k))).join("").replace(/\0.*$/s, "")
        : type === 5 ? Array.from({ length: count }, (_, k) => u32(at + k * 8) / u32(at + k * 8 + 4))
        : type === 4 ? u32(at) : type === 3 ? u16(at) : null;
    }
    return tags;
  };
  const root = ifd(u32(t + 4)), out = {};
  const sub = root[0x8769] ? ifd(root[0x8769]) : {}, gps = root[0x8825] ? ifd(root[0x8825]) : {};
  const taken = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/.exec(sub[0x9003] || root[0x0132] || "");
  if (taken) out.taken = `${taken[1]}-${taken[2]}-${taken[3]}T${taken[4]}`;
  if (/^[+-]\d\d:\d\d$/.test(sub[0x9011] || "")) out.offset = sub[0x9011];
  const deg = (a, ref) => (a[0] + a[1] / 60 + a[2] / 3600) * (ref === "S" || ref === "W" ? -1 : 1);
  if (gps[2] && gps[4]) {
    const lat = deg(gps[2], gps[1]), lng = deg(gps[4], gps[3]);
    if (isFinite(lat) && isFinite(lng) && (lat || lng)) Object.assign(out, { lat, lng });
  }
  if (gps[17] && isFinite(gps[17][0])) out.heading = Math.round(gps[17][0]);
  return out;
}
