// Funciones puras (sin dependencias): tiempo <-> slot y lectura del datum.

// Configuración de slots de preprod
const ZERO_TIME = 1655683200000;
const ZERO_SLOT = 86400;
const SLOT_MS = 1000;

export const slotFloor = (ms) => ZERO_SLOT + Math.floor((ms - ZERO_TIME) / SLOT_MS);
export const slotCeil = (ms) => ZERO_SLOT + Math.ceil((ms - ZERO_TIME) / SLOT_MS);

// Lector mínimo de CBOR, suficiente para el datum de HILVANA:
// constructor 0 con [bytes, bytes, int, int, int]
function readCbor(hex) {
  const b = (hex.match(/../g) || []).map((h) => parseInt(h, 16));
  let p = 0;
  const uint = (info) => {
    if (info < 24) return info;
    const n = { 24: 1, 25: 2, 26: 4, 27: 8 }[info];
    if (!n) throw new Error('CBOR: largo no soportado');
    let x = 0;
    for (let i = 0; i < n; i++) x = x * 256 + b[p++];
    return x;
  };
  const item = () => {
    const ib = b[p++];
    const mt = ib >> 5;
    const info = ib & 31;
    if (mt === 0) return uint(info);
    if (mt === 2) {
      if (info === 31) {
        let out = '';
        while (b[p] !== 0xff) out += item();
        p++;
        return out;
      }
      const n = uint(info);
      const s = b.slice(p, p + n).map((x) => x.toString(16).padStart(2, '0')).join('');
      p += n;
      return s;
    }
    if (mt === 4) {
      const arr = [];
      if (info === 31) {
        while (b[p] !== 0xff) arr.push(item());
        p++;
      } else {
        const n = uint(info);
        for (let i = 0; i < n; i++) arr.push(item());
      }
      return arr;
    }
    if (mt === 6) {
      const tag = uint(info);
      return { tag, inner: item() };
    }
    throw new Error('CBOR: tipo no soportado ' + mt);
  };
  return item();
}

export function parseDatum(hex) {
  try {
    const t = readCbor(hex);
    if (!t || t.tag !== 121 || !Array.isArray(t.inner) || t.inner.length !== 5) return null;
    const [client, team, amount, reviewDeadline, finalDeadline] = t.inner;
    return { client, team, amount, reviewDeadline, finalDeadline };
  } catch {
    return null;
  }
}

// Qué acción está permitida y por qué no (para los botones)
export function availability(action, { role, now, datum, settled }) {
  if (settled) return { ok: false, why: 'El acuerdo ya terminó.' };
  const needRole = action === 'claim' ? 'equipo' : 'cliente';
  if (role !== needRole) return { ok: false, why: 'Lo firma el ' + needRole + '.' };
  const { reviewDeadline: r, finalDeadline: f } = datum;
  if (action === 'object' && now > r) return { ok: false, why: 'Solo hasta el plazo de revisión.' };
  if (action === 'claim' && now < r) return { ok: false, why: 'Recién después del plazo de revisión.' };
  if (action === 'claim' && now >= f) return { ok: false, why: 'Ya pasó el plazo final.' };
  if (action === 'recover' && now < f) return { ok: false, why: 'Recién después del plazo final.' };
  return { ok: true, why: 'Disponible ahora.' };
}
