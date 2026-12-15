// Open Location Code, 11 digits, shortened by dropping the 4-digit area prefix ("FF92+3H9").
export function plusCode(lat, lng) {
  const A = "23456789CFGHJMPQRVWX";
  let y = Math.floor((lat + 90) * 8000 * 5 + 1e-6), x = Math.floor((lng + 180) * 8000 * 4 + 1e-6);
  let code = A[(y % 5) * 4 + (x % 4)];
  y = Math.floor(y / 5); x = Math.floor(x / 4);
  for (let i = 0; i < 5; i++) {
    code = A[y % 20] + A[x % 20] + code;
    y = Math.floor(y / 20); x = Math.floor(x / 20);
  }
  return `${code.slice(4, 8)}+${code.slice(8)}`;
}
