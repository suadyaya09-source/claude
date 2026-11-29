// Sun position for Madinah (NOAA approximations), local time UTC+3.
const LAT = 24.4686, LON = 39.6142, TZ = 3;
const rad = Math.PI / 180, deg = 180 / Math.PI;

export function madinahToday() {
  const now = new Date(Date.now() + TZ * 3600e3);
  return { y: now.getUTCFullYear(), m: now.getUTCMonth(), d: now.getUTCDate() };
}

export function sunAt(day, minutes) {
  const ms = Date.UTC(day.y, day.m, day.d, 0, 0) + (minutes - TZ * 60) * 60e3;
  const jd = ms / 86400000 + 2440587.5;
  const jc = (jd - 2451545) / 36525;
  const L0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const M = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const C = Math.sin(M * rad) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * M * rad) * (0.019993 - 0.000101 * jc) + Math.sin(3 * M * rad) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * jc;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const meanObliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(obliq * rad) * Math.sin(appLong * rad));
  const y = Math.pow(Math.tan((obliq / 2) * rad), 2);
  const eqTime = 4 * deg * (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) +
    4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * y * y * Math.sin(4 * L0 * rad) -
    1.25 * e * e * Math.sin(2 * M * rad));
  const utcMin = minutes - TZ * 60;
  let tst = (utcMin + eqTime + 4 * LON) % 1440;
  if (tst < 0) tst += 1440;
  let ha = tst / 4 - 180;
  if (ha < -180) ha += 360;
  const lat = LAT * rad;
  const cosZ = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha * rad);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZ)));
  const azDen = Math.cos(lat) * Math.sin(zen);
  let az;
  if (Math.abs(azDen) < 1e-9) az = 180;
  else {
    const c = Math.max(-1, Math.min(1, (Math.sin(lat) * Math.cos(zen) - Math.sin(decl)) / azDen));
    az = ha > 0 ? (Math.acos(c) * deg + 180) % 360 : (540 - Math.acos(c) * deg) % 360;
  }
  const alt = 90 - zen * deg;
  // world: x east, z south, y up
  const a = az * rad, h = alt * rad;
  return {
    alt, az,
    dir: { x: Math.cos(h) * Math.sin(a), y: Math.sin(h), z: -Math.cos(h) * Math.cos(a) },
  };
}

export function sunsetMinutes(day) {
  let lo = 12 * 60, hi = 20 * 60;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (sunAt(day, mid).alt > -0.83) lo = mid; else hi = mid;
  }
  return lo;
}

export function arabicDigits(s) {
  return String(s).replace(/[0-9]/g, (c) => '٠١٢٣٤٥٦٧٨٩'[+c]);
}

export function clockLabel(minutes) {
  let h = Math.floor(minutes / 60), m = Math.floor(minutes % 60);
  h = ((h + 11) % 12) + 1;
  return arabicDigits(`${h}:${String(m).padStart(2, '0')}`);
}
