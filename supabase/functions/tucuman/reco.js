// ===== Recomendar la mejor línea para ir de "o" a "d" =====
// Usa el recorrido de todas las líneas (índice guardado) y las posiciones en vivo.
// Con "caminarMas" busca paradas más lejos (hasta 2,5 km) y castiga menos la caminata.
const VEL_KMH = 15, PASO = 60, ESPERA_MAX = 4500;
const NORMAL = { radio: 800, max: 1200, pena: 1.6, extra: 15 };
const LEJOS = { radio: 1500, max: 2500, pena: 1.0, extra: 30 };
const rutas = new Map();
let lineasCache = null, indiceUsado = null;

function metros(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * R;
}
function rumbo(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * rad), y = b.lat - a.lat;
  return (Math.atan2(x, y) / rad + 360) % 360;
}
const mod = (x, m) => ((x % m) + m) % m;
const difAng = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const limpiar = (s) => String(s || "").replace(/\s+/g, " ").replace(/^[\s\-–*]+|[\s\-–*]+$/g, "")
  .replace(/(\d)(?=[A-Za-zÁÉÍÓÚáéíóú])/g, "$1 ").replace(/([a-záéíóú])y(?=[A-ZÁÉÍÓÚ])/g, "$1 y ").replace(/\by(?=[A-ZÁÉÍÓÚ])/g, "y ")
  .replace(/\bAv\.?\s*/gi, "Avenida ").trim();
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const norm = (s) => sinTildes(limpiar(s)).replace(/\b(avenida|calle|esquina|esq)\b/g, "").replace(/[^a-z0-9]/g, "");
const conNombre = (s) => /[a-záéíóú]{3}/i.test(s || "");
// Nombre que se entienda: si la parada no tiene nombre, la parada con nombre más cercana.
function nombreParada(r, s) {
  if (conNombre(s.nombre)) return { nombre: s.nombre, aprox: false };
  let mejor = null;
  for (const x of r.P) {
    if (!conNombre(x.nombre)) continue;
    const d = metros(s, x);
    if (d < 350 && (!mejor || d < mejor.d)) mejor = { d, nombre: x.nombre };
  }
  return mejor ? { nombre: mejor.nombre, aprox: true } : { nombre: "", aprox: true };
}
function lineas(INDICE) {
  if (lineasCache && indiceUsado === INDICE) return lineasCache;
  indiceUsado = INDICE; rutas.clear();
  lineasCache = INDICE.map((x) => ({ cod: x.c, desc: x.d, grupo: x.g }));
  for (const x of INDICE) {
    const N = x.p.map(([lat, lon, a, nombre]) => ({ lat, lon, a, nombre: limpiar(nombre) }));
    rutas.set(x.c, { N, A: N.map((n) => n.a), largo: x.L, P: N.map((n, i) => ({ ...n, i, k: norm(n.nombre) })) });
  }
  return lineasCache;
}
const ruta = (cod) => rutas.get(cod) || { N: [], A: [], largo: 0, P: [] };
async function enTandas(items, n, fn) {
  const res = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) { const i = k++; try { res[i] = await fn(items[i]); } catch (_e) { res[i] = null; } } }));
  return res;
}
function cerca(r, p, lim) {
  const c = r.P.map((s) => ({ s, d: metros(p, s) })).filter((x) => x.d <= lim.max).sort((a, b) => a.d - b.d);
  const dentro = c.filter((x) => x.d <= lim.radio);
  return (dentro.length >= 2 ? dentro : c.slice(0, 3)).slice(0, 14);
}
function mejorTramo(r, o, d, lim) {
  let mejor = null;
  for (const a of cerca(r, o, lim)) for (const b of cerca(r, d, lim)) {
    const viaje = mod(r.A[b.s.i] - r.A[a.s.i], r.largo);
    if (viaje < 300) continue;
    const costo = a.d / PASO * lim.pena + viaje / (VEL_KMH * 1000 / 60) + b.d / PASO;
    if (!mejor || costo < mejor.costo) mejor = { sube: a.s, baja: b.s, caminaM: a.d, bajaM: b.d, viajeM: viaje, costo };
  }
  return mejor;
}
function ubicar(r, b) {
  const p = { lat: +b.latitud, lon: +b.longitud }, ori = +b.orientacion || 0, rad = Math.PI / 180;
  const prox = norm(b.proximaParada || ""), igual = (k) => k && prox && (k === prox || (k.length >= 6 && prox.length >= 6 && (k.includes(prox) || prox.includes(k))));
  let mejor = null;
  for (let i = 0; i < r.N.length; i++) {
    const a = r.N[i], c = r.N[(i + 1) % r.N.length], seg = metros(a, c);
    let t = 0;
    if (seg > 0) {
      const k = Math.cos(a.lat * rad), bx = (c.lon - a.lon) * k, by = c.lat - a.lat, px = (p.lon - a.lon) * k, py = p.lat - a.lat;
      t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by)));
    }
    const dist = metros(p, { lat: a.lat + (c.lat - a.lat) * t, lon: a.lon + (c.lon - a.lon) * t });
    if (dist > 300) continue;
    let pts = dist + (ori && difAng(ori, rumbo(a, c)) > 70 ? 120 : 0);
    if (prox) for (let j = 1; j <= 3; j++) if (igual(r.P[(i + j) % r.P.length].k)) { pts -= 60; break; }
    const tramoM = i + 1 < r.N.length ? r.A[i + 1] - r.A[i] : r.largo - r.A[i];
    if (!mejor || pts < mejor.pts) mejor = { s: r.A[i] + tramoM * t, pts };
  }
  return mejor;
}

async function recomendar(o, d, pedir, INDICE, caminarMas) {
  const lim = caminarMas ? LEJOS : NORMAL;
  const directo = metros(o, d);
  const apie = Math.round(directo * 1.3 / PASO);
  if (directo < 600) return { apie, cerca: true, opciones: [] };
  const tramos = lineas(INDICE).map((l) => {
    const r = ruta(l.cod), t = r.N.length ? mejorTramo(r, o, d, lim) : null;
    return t ? { l, r, t } : null;
  });
  const top = tramos.filter(Boolean).filter((x) => x.t.costo < apie + lim.extra).sort((a, b) => a.t.costo - b.t.costo).slice(0, 10);
  const conTope = (p) => Promise.race([pedir(p), new Promise((_ok, mal) => setTimeout(() => mal(new Error("lento")), ESPERA_MAX))]);
  const opciones = await enTandas(top, 10, async ({ l, r, t }) => {
    let espera = null, enVivo = 0; const esperas = [];
    try {
      const pos = JSON.parse(await conTope("posicionesBuses/" + l.cod)).posiciones || [];
      const caminar = t.caminaM / PASO, sParada = r.A[t.sube.i];
      for (const b of pos) {
        if (b.vehiculoNoVisibles) continue;
        const u = ubicar(r, b); if (!u) continue;
        enVivo++;
        const falta = mod(sParada - u.s, r.largo);
        if (r.largo - falta < 200) continue;
        const e = falta / 1000 / VEL_KMH * 60;
        if (e + 0.5 < caminar) continue;
        esperas.push(e);
      }
      esperas.sort((x, y) => x - y); espera = esperas.length ? esperas[0] : null;
    } catch (_e) { /* sin datos en vivo */ }
    const caminar = t.caminaM / PASO, viajeMin = t.viajeM / 1000 / VEL_KMH * 60, bajar = t.bajaM / PASO;
    const total = Math.max(caminar, espera ?? caminar + 25) + viajeMin + bajar;
    return {
      cod: l.cod, desc: l.desc, grupo: l.grupo,
      sube: { ...nombreParada(r, t.sube), lat: t.sube.lat, lon: t.sube.lon }, baja: { ...nombreParada(r, t.baja), lat: t.baja.lat, lon: t.baja.lon },
      caminaM: Math.round(t.caminaM), bajaM: Math.round(t.bajaM), viajeM: Math.round(t.viajeM),
      esperaMin: espera == null ? null : Math.round(espera), siguienteMin: esperas.length > 1 ? Math.round(esperas[1]) : null, totalMin: Math.round(total), enVivo,
      puntos: total,
    };
  });
  const codigoDe = (x) => ((x.desc.match(/^L[ií]nea\s*(\d+[A-Z]?)/i) || x.desc.match(/^(\d[A-Z]?|C\d(?:-C\d)?)\b/) || [])[1]) || x.desc;
  const vistos = new Set();
  const orden = opciones.filter(Boolean)
    .sort((a, b) => a.totalMin - b.totalMin || (b.enVivo ? 1 : 0) - (a.enVivo ? 1 : 0) || a.caminaM - b.caminaM || a.puntos - b.puntos)
    .filter((x) => { const c = codigoDe(x); if (vistos.has(c)) return false; vistos.add(c); return true; });
  const lista = orden.filter((x) => x.totalMin <= orden[0].totalMin * 1.6 + 10).slice(0, 5).map(({ puntos, ...x }) => x);
  if (lista.length) {
    const primero = Math.min(...lista.map((x) => x.esperaMin ?? 999)), menos = Math.min(...lista.map((x) => x.caminaM));
    lista.forEach((x, k) => {
      x.motivo = k === 0 ? "mejor" : x.esperaMin != null && x.esperaMin === primero && primero < (lista[0].esperaMin ?? 999) ? "primero"
        : x.caminaM === menos && menos < lista[0].caminaM - 100 ? "camina" : "";
      x.dif = x.totalMin - lista[0].totalMin;
    });
  }
  return { apie, cerca: false, caminarMas: !!caminarMas, enVivo: lista.some((x) => x.enVivo > 0), opciones: lista };
}
export { recomendar };

// Arma el índice (paradas de cada línea, con los metros recorridos) desde la API de MiRedBus.
async function armarIndice(pedir) {
  const g = JSON.parse(await pedir("gruposLineas")).grupos, ls = [];
  (function rec(n, camino) {
    const nom = n.codGrupo || "";
    if (nom && nom !== "Grupos de Lineas") camino = camino ? camino + " · " + nom : nom;
    for (const l of n.lineas || []) ls.push({ c: String(l.codLinea), d: String(l.descripcion || "").trim(), g: camino });
    for (const s of n.subGrupos || []) rec(s, camino);
  })(g, "");
  const res = await enTandas(ls, 8, async (l) => {
    const N = (JSON.parse(await pedir("rutaLinea/" + l.c)).nodos || [])
      .map((n) => ({ lat: +n.latitud, lon: +n.longitud, parada: !!n.parada, nombre: String(n.descripcionParada || "").trim() }))
      .filter((n) => Number.isFinite(n.lat) && Number.isFinite(n.lon) && Math.abs(n.lat) > 1);
    if (!N.length) return null;
    let acum = 0; const p = [];
    N.forEach((n, i) => { if (i) acum += metros(N[i - 1], n); if (n.parada) p.push([+n.lat.toFixed(5), +n.lon.toFixed(5), Math.round(acum), n.nombre]); });
    return p.length ? { ...l, L: Math.round(acum + metros(N[N.length - 1], N[0])), p } : null;
  });
  return res.filter(Boolean);
}
export { armarIndice };
