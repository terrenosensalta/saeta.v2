{
"use strict";
// ================= Constantes =================
const API = "https://fotttmvhpxtvzgykwvly.supabase.co/functions/v1/saeta?p=";
const API_RECO = "https://fotttmvhpxtvzgykwvly.supabase.co/functions/v1/saeta-v2?p=";   // recomendación (con opción de caminar más)
const REFRESCO_MS = 8000;
const VEL_BUS_KMH = 15;
const PASO_M_MIN = 60;               // caminata tranquila
const PARADAS_CERCA = 3;
const MAX_DIST_RUTA_M = 250;
const RADIO_PARADAS_M = 900;
const CENTRO = { lat: -24.7890, lon: -65.4104, nombre: "El centro" };
const MAX_FAVS = 3;
const AVISO_ANTES_MIN = 3;           // avisar para salir con este margen (además de lo que se tarda caminando)

const $ = (id) => document.getElementById(id);
const estado = {
  linea: null, nombreLinea: "", codigo: "", favs: [],
  casa: null, destino: null,          // lugares guardados
  desde: { tipo: "gps" }, hacia: null, haciaManual: false,
  yo: null, gpsError: false, gpsPrecision: null,
  nodos: [], acum: [], largo: 0, paradas: [],
  unidades: {}, velLinea: VEL_BUS_KMH, fijada: null, seguir: true, marcas: {},
  avisados: new Set(), reco: null,
  viaje: null, lista: [], ultimoNivel: null, mapa: null, capas: null, timer: null, ultimaOk: 0,
  aviso: true,
  silencio: false,
  combinacion: null,                  // viaje con trasbordo: { segunda: {cod, desc, sube, caminaM}, destino } mientras se hace el primer tramo                    // avisos sin voz: solo vibran y se ven en pantalla
  caminarMas: false,                  // buscar líneas aunque haya que caminar más (hasta unos 2,5 km)
};

// ================= Utilidades =================
async function api(path, base = API) {
  const r = await fetch(base + path, { cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const d = await r.json();
  if (d.error && d.error !== 0) throw new Error(String(d.error));
  return d;
}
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
const difAng = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const limpiar = (s) => (s || "").replace(/\s+/g, " ").replace(/^[\s\-–*]+|[\s\-–*]+$/g, "")
  .replace(/(\d)(?=[A-Za-zÁÉÍÓÚáéíóú])/g, "$1 ").replace(/([a-záéíóú])y(?=[A-ZÁÉÍÓÚ])/g, "$1 y ").replace(/\by(?=[A-ZÁÉÍÓÚ])/g, "y ")
  .replace(/\bAv\.?\s*/gi, "Avenida ").trim();
const sinTildes = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hora = (ms) => new Date(ms).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
const mod = (x, m) => ((x % m) + m) % m;
function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function leerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function leerJson(k) { try { return JSON.parse(leerLocal(k) || "null"); } catch (e) { return null; } }
const redondear = (p, dec) => ({ lat: +p.lat.toFixed(dec), lon: +p.lon.toFixed(dec) });
const txtMetros = (m) => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
const svgUso = (id, t, color = "currentColor") => `<svg width="${t}" height="${t}" style="color:${color}"><use href="#${id}"/></svg>`;
function el(tag, clase, texto) { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; }
function icono(clase, tam, html = "") { return L.divIcon({ className: clase, html, iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] }); }

function mostrar(vista) {
  for (const v of ["vistaCargando", "vistaPrincipal", "vistaLineas"]) $(v).classList.toggle("oculto", v !== vista);
  window.scrollTo(0, 0);
}
const esperarLeaflet = () => window.L ? Promise.resolve() : new Promise((ok) => {
  const t = setInterval(() => { if (window.L) { clearInterval(t); ok(); } }, 30);
});

// ================= Barrios (datos abiertos de la Municipalidad de Salta) =================
// barrios.json: nombre, tipo, un punto adentro, el borde simplificado y las líneas con parada a menos de 250 m.
let barrios = null, barriosPidiendo = null;
function cargarBarrios() {
  if (barrios) return Promise.resolve(barrios);
  if (!barriosPidiendo) barriosPidiendo = fetch("barrios.json").then((r) => r.json()).then((d) => {
    barrios = d.barrios.map((b) => ({ ...b, k: sinTildes(b.n) }));
    barrios.lineas = d.lineas;
    return barrios;
  }).catch(() => { barriosPidiendo = null; return null; });
  return barriosPidiendo;
}
function adentro(p, anillo) {             // anillo: [[lon, lat], ...]
  let ok = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > p.lat) !== (yj > p.lat) && p.lon < (xj - xi) * (p.lat - yi) / (yj - yi) + xi) ok = !ok;
  }
  return ok;
}
function barrioEn(p) {
  if (!barrios || !p) return null;
  for (const b of barrios) {
    if (p.lat < b.b[0] || p.lat > b.b[2] || p.lon < b.b[1] || p.lon > b.b[3]) continue;
    if (b.g.some((a) => adentro(p, a))) return b;
  }
  return null;
}
function buscarBarrios(q, max = 5) {
  if (!barrios) return [];
  const ws = sinTildes(q).replace(/\b(barrio|b°|bo|villa)\b\.?/g, " ").split(/\s+/).filter(Boolean);
  if (!ws.length) return [];
  return barrios.filter((b) => ws.every((w) => b.k.includes(w)))
    .sort((a, b) => (a.k.startsWith(ws[0]) ? 0 : 1) - (b.k.startsWith(ws[0]) ? 0 : 1) || a.k.length - b.k.length).slice(0, max);
}
const TIPO_BARRIO = { barrio: "Barrio", villa: "Villa", loteo: "Loteo", asentamiento: "Asentamiento", "barrio privado": "Barrio privado", informal: "Barrio" };
const nombreBarrio = (b) => (b.t === "villa" && !/^villa/i.test(b.n) ? "Villa " : b.t === "barrio" || b.t === "informal" ? "Bº " : "") + b.n;
const detalleBarrio = (b) => `${TIPO_BARRIO[b.t] || "Barrio"}${b.z ? " " + b.z : ""} · ` + (b.l.length ? `${b.l.length === 1 ? "pasa 1 línea" : `pasan ${b.l.length} líneas`}` : "sin paradas cerca");
const lugarBarrio = (b) => ({ lat: b.c[0], lon: b.c[1], nombre: nombreBarrio(b), barrio: b.n, detalle: detalleBarrio(b) });
cargarBarrios();

// ================= Líneas: códigos y nombres =================
function infoLinea(desc, grupo) {
  desc = (desc || "").trim();
  let m = desc.match(/^(\d[A-Z]?)\b\s*(.*)$/);
  if (m) return { codigo: m[1], nombre: m[2] || "Línea " + m[1] };
  m = desc.match(/^(C\d(?:-C\d)?)\s+(.*)$/);
  if (m) return { codigo: m[1], nombre: m[2] };
  m = (grupo || "").match(/\bC(\d)\b/) || (grupo || "").match(/Corredor (\d)/);
  if (m) return { codigo: (grupo.includes("METRO") ? "C" : "") + m[1], nombre: desc };
  const ini = desc.split(/[\s-]+/).filter((w) => /^[A-ZÁÉÍÓÚ]/i.test(w) && w.length > 2).map((w) => w[0].toUpperCase()).join("").slice(0, 3);
  return { codigo: ini || "•", nombre: desc };
}
function familia(grupo) {
  const m = grupo.match(/Corredor (\d)/);
  if (m && grupo.startsWith("URBANO")) return "Corredor " + m[1];
  if (grupo.startsWith("TRONCALES")) return "Troncales";
  if (grupo.startsWith("METROPOLITANO")) return "Metropolitanas";
  return "Otras";
}

// ================= Enlace y guardado =================
function enlace() {
  const q = new URLSearchParams({ l: estado.linea, n: estado.nombreLinea });
  if (estado.casa) q.set("h", `${estado.casa.lat},${estado.casa.lon}`);
  if (estado.destino) { q.set("d", `${estado.destino.lat},${estado.destino.lon}`); q.set("dn", estado.destino.nombre || ""); }
  if (estado.favs.length > 1) q.set("f", estado.favs.map((f) => `${f.l}~${f.n}`).join("|"));
  return location.origin + location.pathname + "#" + q.toString();
}
function guardar() {
  guardarLocal("saeta-v2", JSON.stringify({ l: estado.linea, n: estado.nombreLinea, favs: estado.favs, casa: estado.casa, destino: estado.destino }));
  if (estado.linea) history.replaceState(null, "", enlace());
}
const leerPunto = (s) => { const [a, b] = (s || "").split(",").map(Number); return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lon: b } : null; };
function agregarFav(l, n) {
  estado.favs = [{ l, n }, ...estado.favs.filter((f) => f.l !== l)].slice(0, MAX_FAVS);
}

// ================= Recorrido (con memoria local para abrir al instante) =================
function procesarRuta(nodos) {
  const acum = [0];
  for (let i = 1; i < nodos.length; i++) acum.push(acum[i - 1] + metros(nodos[i - 1], nodos[i]));
  estado.nodos = nodos; estado.acum = acum;
  estado.largo = acum[acum.length - 1] + (nodos.length ? metros(nodos[nodos.length - 1], nodos[0]) : 0);
  estado.paradas = nodos.map((n, i) => ({ ...n, i })).filter((n) => n.parada);
}
async function cargarRuta(cod) {
  const clave = "ruta:" + cod, guardada = leerJson(clave);
  if (guardada && Date.now() - guardada.t < 3 * 864e5) {
    procesarRuta(guardada.n.map(([lat, lon, p, nombre]) => ({ lat, lon, parada: !!p, nombre: nombre || "" })));
    return;
  }
  const d = await api("rutaLinea/" + encodeURIComponent(cod));
  const nodos = (d.nodos || []).map((n) => ({ lat: +n.latitud, lon: +n.longitud, parada: !!n.parada, nombre: n.parada ? limpiar(n.descripcionParada) : "" }));
  procesarRuta(nodos);
  // Guardamos solo las últimas rutas usadas para no llenar la memoria
  try {
    const usadas = (leerJson("rutas") || []).filter((c) => c !== cod);
    usadas.unshift(cod);
    for (const viejo of usadas.slice(4)) localStorage.removeItem("ruta:" + viejo);
    guardarLocal("rutas", JSON.stringify(usadas.slice(0, 4)));
    guardarLocal(clave, JSON.stringify({ t: Date.now(), n: nodos.map((x) => [+x.lat.toFixed(6), +x.lon.toFixed(6), x.parada ? 1 : 0, x.nombre]) }));
  } catch (e) {}
}

function paradasCerca(p) {
  const conDist = estado.paradas.map((s) => ({ s, d: metros(p, s) })).sort((a, b) => a.d - b.d);
  const radio = estado.caminarMas ? 1600 : RADIO_PARADAS_M, tope = estado.caminarMas ? 3000 : 2000;
  const dentro = conDist.filter((x) => x.d <= radio);
  // Más allá del tope a pie no es una opción: mejor avisar que la línea no pasa cerca.
  return (dentro.length >= 2 ? dentro : conDist.slice(0, 4).filter((x) => x.d <= tope)).slice(0, 16);
}

// ================= Origen y destino =================
const puntoDe = (x) => !x ? null : x.tipo === "gps" ? estado.yo : x;
function nombreDe(x) {
  if (!x) return "—";
  if (x.tipo === "gps") { const b = barrioEn(estado.yo); return estado.yo ? "Mi ubicación" + (b ? ` · ${nombreBarrio(b)}` : "") : estado.gpsError ? "Mi ubicación (sin permiso)" : "Mi ubicación (buscando…)"; }
  return x.nombre || "Lugar elegido";
}
function haciaPorDefecto() {
  // Si estoy lejos de casa, seguramente quiero volver; si no, voy al destino habitual.
  const yo = puntoDe(estado.desde);
  if (estado.casa && yo && metros(yo, estado.casa) > 600) return { ...estado.casa, nombre: "Mi casa", esCasa: true };
  const d = estado.destino || CENTRO;
  return { lat: d.lat, lon: d.lon, nombre: d.nombre || "Mi destino", barrio: d.barrio };
}
function origenEfectivo() {
  const p = puntoDe(estado.desde);
  if (p) return { p, aprox: false };
  if (estado.desde.tipo === "gps" && estado.casa) return { p: estado.casa, aprox: true };
  return { p: null };
}

// ================= Geometría sobre el recorrido =================
// "s" = metros recorridos desde el inicio del recorrido (es un circuito cerrado: ida y vuelta).
function idxEn(s) {
  const A = estado.acum; let lo = 0, hi = A.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (A[m] <= s) lo = m; else hi = m - 1; }
  return lo;
}
function puntoEn(s) {
  const N = estado.nodos, A = estado.acum; s = mod(s, estado.largo);
  const i = idxEn(s), a = N[i], b = N[(i + 1) % N.length];
  const seg = (i + 1 < N.length ? A[i + 1] : estado.largo) - A[i], t = seg > 0 ? (s - A[i]) / seg : 0;
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, rumbo: rumbo(a, b) };
}
// Puntos del recorrido entre s1 y s2, siempre en el sentido en que anda el colectivo.
function tramo(s1, s2) {
  const L_ = estado.largo, N = estado.nodos, largoT = mod(s2 - s1, L_), p1 = puntoEn(s1), out = [[p1.lat, p1.lon]];
  let i = idxEn(mod(s1, L_)), sPrev = mod(s1, L_), rec = 0;
  for (let k = 0; k < N.length; k++) {
    i = (i + 1) % N.length;
    rec += mod(estado.acum[i] - sPrev, L_); sPrev = estado.acum[i];
    if (rec >= largoT) break;
    out.push([N[i].lat, N[i].lon]);
  }
  const p2 = puntoEn(s2); out.push([p2.lat, p2.lon]);
  return out;
}
const normNombre = (s) => sinTildes(limpiar(s)).replace(/\b(avenida|calle|esquina|esq)\b/g, "").replace(/[^a-z0-9]/g, "");
const mismoNombre = (a, b) => !!a && !!b && (a === b || (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))));
function paradasAdelante(s, n) {           // las n paradas siguientes a la posición s
  const P = estado.paradas, A = estado.acum, out = [];
  let j = P.findIndex((p) => A[p.i] > s); if (j < 0) j = 0;
  for (let k = 0; k < n && k < P.length; k++) out.push(P[(j + k) % P.length]);
  return out;
}

// ================= Elegir la mejor opción =================
// Para cada parada cercana a donde estoy, la mejor bajada cerca del destino,
// siempre en el sentido en que circula el colectivo.
function candidatos(desde, hasta) {
  if (!desde || !hasta || !estado.paradas.length) return [];
  const L_ = estado.largo, A = estado.acum, porSubida = new Map();
  for (const a of paradasCerca(desde)) {
    for (const b of paradasCerca(hasta)) {
      const viajeM = mod(A[b.s.i] - A[a.s.i], L_);
      if (viajeM < 300) continue;
      const costo = a.d / PASO_M_MIN + viajeM / (VEL_BUS_KMH * 1000 / 60) + b.d / PASO_M_MIN;
      const prev = porSubida.get(a.s.i);
      if (!prev || costo < prev.costo) porSubida.set(a.s.i, { sube: a.s.i, baja: b.s.i, caminaM: a.d, bajaM: b.d, viajeM, costo });
    }
  }
  return [...porSubida.values()].sort((x, y) => x.costo - y.costo).slice(0, 6);
}
const unidades = () => Object.values(estado.unidades);
const detenido = (u) => u.quieto > 240;
function kmhDe(u) {
  const base = estado.velLinea;
  return u.vel != null ? Math.max(8, Math.min(30, u.vel * 0.6 + base * 0.4)) : base;
}
// Posición estimada ahora: entre una lectura y otra, el colectivo sigue avanzando.
function sAhora(u, sTope) {
  if (u.quieto > 45) return u.s;
  let av = Math.min(kmhDe(u) / 3.6 * (Date.now() - u.t) / 1000, 300);
  if (sTope != null) { const falta = mod(sTope - u.s, estado.largo); if (falta < av + 25) av = Math.max(0, falta - 25); }
  return u.s + av;
}
function frecuenciaMin() {
  const n = unidades().filter((u) => !detenido(u)).length;
  return n ? Math.min(40, estado.largo / n / 1000 / estado.velLinea * 60) : 30;
}
// Minutos hasta llegar al destino con esta opción, usando los colectivos reales.
function evaluar(c) {
  const caminar = c.caminaM / PASO_M_MIN, sParada = estado.acum[c.sube];
  let mejor = null;
  for (const u of unidades()) {
    const espera = mod(sParada - sAhora(u, sParada), estado.largo) / 1000 / kmhDe(u) * 60 + (detenido(u) ? 4 : 0);
    if (espera + 0.5 < caminar) continue;                 // ese no lo alcanzo
    if (!mejor || espera < mejor.espera) mejor = { espera, u };
  }
  const espera = mejor ? mejor.espera : caminar + frecuenciaMin();
  return { total: Math.max(caminar, espera) + c.viajeM / 1000 / estado.velLinea * 60 + c.bajaM / PASO_M_MIN, espera };
}

function recalcularViaje(forzar) {
  if (!estado.haciaManual) estado.hacia = haciaPorDefecto();
  $("txtDesde").textContent = nombreDe(estado.desde);
  $("icDesde").setAttribute("href", estado.desde.tipo === "gps" ? "#i-gps" : estado.desde.esCasa ? "#i-casa" : "#i-lugar");
  $("txtHacia").textContent = nombreDe(estado.hacia);
  $("etiqueta").textContent = `Línea ${estado.codigo} · hacia ${estado.hacia.esCasa ? "tu casa" : (estado.hacia.nombre || "tu destino").replace(/^El /, "el ")}`;
  $("txtHaciaL").textContent = nombreDe(estado.hacia);
  pedirReco();
  const cands = candidatos(origenEfectivo().p, puntoDe(estado.hacia));
  if (!cands.length) { if (estado.viaje) { estado.viaje = null; dibujarFijos(); } return; }
  const conDatos = unidades().length > 0;
  // Gana la parada con la que llegás antes; a igual tiempo, la más cercana.
  for (const c of cands) { c.eval = conDatos ? evaluar(c) : { total: c.costo, espera: null }; c.puntos = c.eval.total + 0.01 * c.caminaM / PASO_M_MIN; }
  cands.sort((x, y) => x.puntos - y.puntos);
  const v = estado.viaje;
  let nuevo = cands[0];
  const fijada = estado.fijada && cands.find((c) => c.sube === estado.fijada);
  const actual = v && cands.find((c) => c.sube === v.sube && c.baja === v.baja);
  if (fijada) nuevo = fijada;
  else if (!forzar && actual && actual.puntos - nuevo.puntos < 1.5) nuevo = actual;   // no saltar por poco
  // Si hay una parada más cerca (aunque convenga menos), la ofrecemos como alternativa.
  nuevo.otra = cands.filter((c) => c !== nuevo && c.caminaM < nuevo.caminaM - 80 && c.eval.total - nuevo.eval.total < 25)
    .sort((x, y) => x.caminaM - y.caminaM)[0] || null;
  if (!nuevo.otra && fijada && cands[0] !== fijada) nuevo.otra = cands[0];
  const cambio = !v || v.sube !== nuevo.sube || v.baja !== nuevo.baja;
  estado.viaje = nuevo;
  if (cambio) { estado.ultimoNivel = null; estado.avisados.clear(); estado.seguir = true; dibujarFijos(); }
}

// ================= Seguir cada colectivo =================
// Ubica la lectura GPS de un colectivo sobre el recorrido. Como ida y vuelta suelen
// ir por calles cercanas, usa el rumbo real (por cómo se movió), el rumbo que informa
// SAETA, su próxima parada y que no pueda "saltar" hacia atrás.
function ubicar(p, b, prev, ahora) {
  const N = estado.nodos, A = estado.acum, L_ = estado.largo, cands = [], rad = Math.PI / 180;
  for (let i = 0; i < N.length; i++) {
    const a = N[i], c = N[(i + 1) % N.length], seg = metros(a, c);
    let t = 0;
    if (seg > 0) {
      const k = Math.cos(a.lat * rad), bx = (c.lon - a.lon) * k, by = c.lat - a.lat;
      const px = (p.lon - a.lon) * k, py = p.lat - a.lat;
      t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by)));
    }
    const d = metros(p, { lat: a.lat + (c.lat - a.lat) * t, lon: a.lon + (c.lon - a.lon) * t });
    if (d <= MAX_DIST_RUTA_M) cands.push({ s: A[i] + seg * t, d, rumbo: rumbo(a, c) });
  }
  if (!cands.length) return null;
  const movRumbo = prev && metros(prev.p, p) > 25 ? rumbo(prev.p, p) : null;
  const ori = +b.orientacion || 0, prox = normNombre(b.proximaParada || "");
  for (const c of cands) {
    let pts = c.d;
    if (movRumbo != null) pts += difAng(movRumbo, c.rumbo) > 70 ? 180 : 0;
    else if (ori) pts += difAng(ori, c.rumbo) > 70 ? 120 : 0;
    if (prox && paradasAdelante(c.s, 3).some((s) => mismoNombre(normNombre(s.nombre), prox))) pts -= 40;
    if (prev) {
      const av = mod(c.s - prev.s, L_), maxAv = 25 * (ahora - prev.t) / 1000 + 300;   // ~90 km/h como máximo
      if (av > maxAv && L_ - av > 150) pts += 250;
    }
    c.pts = pts;
  }
  return cands.sort((x, y) => x.pts - y.pts)[0];
}

function actualizarUnidades(posiciones) {
  const ahora = Date.now(), L_ = estado.largo, vistos = new Set(), velocidades = [];
  for (const b of posiciones) {
    if (b.vehiculoNoVisibles) continue;
    const p = { lat: +b.latitud, lon: +b.longitud }, id = String(b.interno);
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const prev = estado.unidades[id];
    const u = ubicar(p, b, prev, ahora);
    if (!u) continue;                                    // fuera del recorrido (garaje, desvío)
    vistos.add(id);
    // Velocidad real: lo que avanzó por el recorrido en los últimos ~4 minutos
    const hist = prev ? prev.hist.filter((h) => ahora - h.t < 240000) : [];
    hist.push({ t: ahora, s: u.s });
    let avance = 0;
    for (let k = 1; k < hist.length; k++) { const av = mod(hist[k].s - hist[k - 1].s, L_); avance += av < 3000 ? av : 0; }
    const ventana = (hist[hist.length - 1].t - hist[0].t) / 1000;
    const vel = ventana >= 25 ? avance / ventana * 3.6 : (prev ? prev.vel : null);
    let ultMov = prev ? prev.ultMov : { t: ahora, p };
    if (metros(ultMov.p, p) > 30) ultMov = { t: ahora, p };
    const quieto = (ahora - ultMov.t) / 1000;
    if (vel != null && vel > 4 && quieto < 60) velocidades.push(vel);
    estado.unidades[id] = { id, s: u.s, t: ahora, p, vel, hist, ultMov, quieto, rampa: !!b.vehiculoRampa };
  }
  for (const id in estado.unidades) if (!vistos.has(id)) delete estado.unidades[id];
  if (velocidades.length) {
    velocidades.sort((a, b) => a - b);
    const med = velocidades[velocidades.length >> 1];
    estado.velLinea = Math.max(9, Math.min(28, estado.velLinea * 0.7 + med * 0.3));
  }
}

// Lista de colectivos que vienen hacia mi parada, del más próximo al más lejano.
function listaHacia(sParada) {
  const L_ = estado.largo, res = [];
  for (const u of unidades()) {
    const s = sAhora(u, sParada), falta = mod(sParada - s, L_);
    let faltan = 0, pasada = null;
    for (const st of estado.paradas) {
      const del = mod(estado.acum[st.i] - s, L_);
      if (del > 0 && del <= falta) faltan++;
      if (/[a-záéíóú]{3}/i.test(st.nombre) && (!pasada || L_ - del < pasada.det)) pasada = { nombre: st.nombre, det: L_ - del };
    }
    const exacto = falta / 1000 / kmhDe(u) * 60 + (detenido(u) ? 4 : 0);
    const pos = puntoEn(s);
    res.push({ u, id: u.id, s, lat: pos.lat, lon: pos.lon, rumbo: pos.rumbo, falta, faltan, exacto, min: Math.max(1, Math.round(exacto)),
      detenido: detenido(u), rampa: u.rampa, por: pasada ? pasada.nombre : "", recien: L_ - falta < 250 });
  }
  return res.filter((b) => !b.recien).sort((a, b) => a.exacto - b.exacto);
}
const llegando = (b) => b.faltan <= 1 && b.falta < 450 && !b.detenido;
const minutos = (n) => n === 1 ? "1 minuto" : `${n} minutos`;
const txtParadas = (n) => n === 0 ? "en tu parada" : n === 1 ? "1 parada" : `${n} paradas`;
const caminaMin = () => Math.max(1, Math.round(estado.viaje.caminaM / PASO_M_MIN));

// ================= Mapa =================
function iniciarMapa() {
  if (estado.mapa) { estado.mapa.remove(); estado.mapa = null; }
  const m = L.map("mapa", { zoomControl: false, attributionControl: true });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  L.polyline(estado.nodos.map((n) => [n.lat, n.lon]), { color: "#8a8f98", weight: 4, opacity: .35 }).addTo(m);
  estado.capas = { viene: L.layerGroup().addTo(m), fijos: L.layerGroup().addTo(m), buses: L.layerGroup().addTo(m) };
  estado.marcas = {};
  estado.mapa = m;
  m.setView([CENTRO.lat, CENTRO.lon], 13);
  m.on("dragstart", () => { estado.seguir = false; $("btnSeguir").classList.remove("oculto"); });
  dibujarFijos();
}
const flecha = (r) => `<div class="flecha" style="transform:rotate(${Math.round(r)}deg)"><svg width="14" height="14" viewBox="0 0 24 24"><path fill="currentColor" d="M12 3l8 14h-5v4H9v-4H4z"/></svg></div>`;
function dibujarFijos() {
  if (!estado.mapa) return;
  const c = estado.capas.fijos; c.clearLayers(); estado.capas.viene.clearLayers();
  const { p } = origenEfectivo();
  if (p) L.marker([p.lat, p.lon], { icon: icono("m-yo", 20), zIndexOffset: 700 }).addTo(c);
  const dest = estado.combinacion ? estado.combinacion.destino : estado.hacia;
  const bd = dest && dest.barrio && barrios && barrios.find((b) => b.n === dest.barrio && metros(dest, { lat: b.c[0], lon: b.c[1] }) < 50);
  if (bd) L.polygon(bd.g.map((a) => a.map(([lon, lat]) => [lat, lon])), { color: "#003a88", weight: 2, dashArray: "6 6", fillOpacity: .06, interactive: false })
    .addTo(c).bindTooltip(nombreBarrio(bd), { direction: "center", className: "t-negro" });
  if (!estado.viaje) return;
  const v = estado.viaje, A = estado.acum, sube = estado.nodos[v.sube], baja = estado.nodos[v.baja];
  // Mi viaje: de la parada donde subo hasta donde bajo, con flechas del sentido
  const viaje = tramo(A[v.sube], A[v.baja]);
  L.polyline(viaje, { color: "#12306b", weight: 6, opacity: .85 }).addTo(c);
  const paso = Math.max(250, v.viajeM / 10);
  for (let d = paso / 2; d < v.viajeM; d += paso) {
    const q = puntoEn(A[v.sube] + d);
    L.marker([q.lat, q.lon], { icon: L.divIcon({ className: "", html: flecha(q.rumbo), iconSize: [14, 14], iconAnchor: [7, 7] }), interactive: false }).addTo(c);
  }
  if (p) L.polyline([[p.lat, p.lon], [sube.lat, sube.lon]], { color: "#2563eb", weight: 3, dashArray: "4 7" }).addTo(c);
  L.marker([sube.lat, sube.lon], { icon: icono("m-parada", 36, svgUso("i-parada", 18)), zIndexOffset: 800 }).addTo(c)
    .bindTooltip("Subí acá", { permanent: true, direction: "bottom", offset: [0, 20], className: "t-negro" });
  L.marker([baja.lat, baja.lon], { icon: icono("m-dest", 30, svgUso("i-bandera", 16)) }).addTo(c)
    .bindTooltip("Bajá acá", { direction: "bottom", offset: [0, 16], className: "t-negro" });
  if (v.otra) {
    const o = estado.nodos[v.otra.sube];
    L.circleMarker([o.lat, o.lon], { radius: 7, color: "#12306b", weight: 2, fillColor: "#fff", fillOpacity: 1 }).addTo(c)
      .bindTooltip("Otra parada", { direction: "top", className: "t-negro" });
  }
  if (!estado.lista.length) estado.mapa.setView([sube.lat, sube.lon], 16);
}
// Marcadores de colectivos: se crean una vez y se mueven cada segundo.
function moverBuses(lista) {
  if (!estado.mapa) return;
  const visibles = lista.slice(0, 3), ids = new Set(visibles.map((b) => b.id));
  for (const id in estado.marcas) if (!ids.has(id)) { estado.marcas[id].remove(); delete estado.marcas[id]; }
  visibles.forEach((b, k) => {
    const principal = k === 0, clase = "m-bus" + (principal ? "" : " otro") + (b.detenido ? " quieto" : "");
    const html = `<div class="${clase}"><i class="rumbo" style="transform:rotate(${Math.round(b.rumbo)}deg)"></i>${svgUso("i-bus", principal ? 22 : 16, "#141518")}</div>`;
    const texto = b.detenido ? "Detenido" : llegando(b) ? "¡Llega!" : `${b.min} min`;
    let m = estado.marcas[b.id];
    if (!m || m.principal !== principal) {
      if (m) m.remove();
      const t = principal ? 42 : 32;
      m = L.marker([b.lat, b.lon], { icon: L.divIcon({ className: "", html, iconSize: [t, t], iconAnchor: [t / 2, t / 2] }), zIndexOffset: principal ? 900 : 100 })
        .addTo(estado.capas.buses).bindTooltip(texto, { permanent: principal, direction: "top", offset: [0, -24], className: "t-negro" });
      m.principal = principal; estado.marcas[b.id] = m;
    } else {
      m.setLatLng([b.lat, b.lon]);
      const r = m.getElement() && m.getElement().querySelector(".rumbo"); if (r) r.style.transform = `rotate(${Math.round(b.rumbo)}deg)`;
      const q = m.getElement() && m.getElement().querySelector(".m-bus"); if (q) q.className = clase;
      m.setTooltipContent(texto);
    }
  });
}
// Por dónde viene: el tramo que le falta recorrer al colectivo hasta mi parada.
function dibujarViene(lista) {
  if (!estado.mapa) return;
  estado.capas.viene.clearLayers();
  if (!estado.viaje) return;
  const b = alcanzable(lista) || lista[0];
  if (!b || b.falta > 15000) return;
  L.polyline(tramo(b.s, estado.acum[estado.viaje.sube]), { color: "#2563eb", weight: 6, opacity: .7 }).addTo(estado.capas.viene);
}
function encuadrar(lista) {
  if (!estado.mapa || !estado.viaje || !estado.seguir) return;
  const sube = estado.nodos[estado.viaje.sube], { p } = origenEfectivo(), puntos = [[sube.lat, sube.lon]];
  if (lista[0] && lista[0].falta < 8000) puntos.push([lista[0].lat, lista[0].lon]);
  if (p) puntos.push([p.lat, p.lon]);
  if (puntos.length === 1) estado.mapa.setView(puntos[0], 16);
  else estado.mapa.fitBounds(L.latLngBounds(puntos), { padding: [48, 48], maxZoom: 17 });
}

// ================= Tarjeta =================
function pintarPista(n) {
  const SLOTS = 6, pos = Math.max(0, SLOTS - 1 - Math.min(n, SLOTS - 1));  // 0 = lejos, 5 = en tu parada
  const puntos = [];
  for (let k = 0; k < SLOTS; k++) puntos.push(`<span class="p${k > pos ? " resta" : ""}"></span>`);
  $("puntos").innerHTML = puntos.join("");
  const pct = pos / (SLOTS - 1);
  $("busPista").style.left = `calc(.35rem + .3rem + (100% - 2.75rem - .55rem) * ${pct})`;
  $("relleno").style.width = `calc((100% - 2.75rem - .55rem) * ${pct})`;
}

function alcanzable(lista) { const c = caminaMin(); return lista.find((x) => x.exacto >= c - 0.5 && !x.detenido) || lista.find((x) => x.exacto >= c - 0.5); }
function consejoSalida(lista) {
  if (!estado.viaje) return { titulo: "—", sub: "" };
  const c = caminaMin();
  if (!lista.length) return { titulo: "Sin datos por ahora", sub: "Vuelvo a buscar en unos segundos" };
  const b = alcanzable(lista);
  if (!b) return { titulo: "Este no lo alcanzás", sub: `Tardás ${c} min caminando. Esperá al próximo.` };
  const margen = Math.round(b.exacto - c);
  if (margen <= 1) return { titulo: "Salí ahora", sub: `Tardás ${c} min caminando y llega en ${b.min} min`, voz: "Salí ahora para alcanzarlo." };
  const t = hora(Date.now() + margen * 60000);
  return { titulo: `Salí a las ${t}`, sub: `En ${margen} min${b !== lista[0] ? " (para el siguiente)" : ""} · ${c} min caminando a la parada`, voz: `Salí a las ${t}.` };
}

function frase(lista) {
  if (!estado.viaje) return "Todavía no sé dónde estás. Tocá Estoy en y escribí tu dirección.";
  const sube = estado.nodos[estado.viaje.sube].nombre, baja = estado.nodos[estado.viaje.baja].nombre;
  if (!lista.length) return `Ahora no encuentro ningún colectivo ${estado.nombreLinea} en el recorrido. Probá de nuevo en un ratito.`;
  const b = lista[0];
  if (llegando(b)) return `¡Atención! El ${estado.nombreLinea} ya está llegando a la parada ${sube}. Preparate.`;
  let t = `El ${estado.nombreLinea} llega en unos ${minutos(b.min)} a la parada ${sube}. Está a ${txtParadas(b.faltan)}.`;
  if (b.por) t += ` Ahora pasa por ${b.por}.`;
  const s = consejoSalida(lista);
  if (s.voz) t += " " + s.voz;
  return t + ` Bajate en ${baja}.`;
}

function tarjetaProblema(pastilla, titulo, texto, conBoton) {
  $("heroe").classList.add("problema"); $("pastilla").className = "pastilla mal"; $("pastillaTxt").textContent = pastilla;
  $("numero").textContent = titulo; $("numero").classList.add("texto"); $("unidad").textContent = "";
  $("sub1").textContent = texto; $("sub2").textContent = ""; $("siguiente").textContent = "";
  $("btnEscribir").classList.toggle("oculto", !conBoton);
}

function pintarOtra() {
  const v = estado.viaje, o = v && v.otra, caja = $("cajaOtra");
  caja.classList.toggle("oculto", !o);
  if (!o) return;
  const lista = listaHacia(estado.acum[o.sube]), b = lista.find((x) => x.exacto >= o.caminaM / PASO_M_MIN - 0.5);
  const dif = Math.round(o.eval.total - v.eval.total);
  $("otraNombre").textContent = estado.nodos[o.sube].nombre;
  $("otraDetalle").textContent = `A ${txtMetros(o.caminaM)}` + (b ? ` · pasa en ${b.min} min` : "") +
    (estado.fijada ? "" : dif > 0 ? ` · llegás ${dif} min más tarde` : "");
  $("otraTitulo").textContent = estado.fijada ? "La que más conviene" : "Parada más cerca";
  $("btnOtra").textContent = estado.fijada ? "Volver a esta parada" : "Prefiero esta, queda más cerca";
}

function mostrarEstado() {
  const lista = estado.lista, v = estado.viaje, pas = $("pastilla");
  $("btnEscribir").classList.add("oculto");
  $("cajaSalir").classList.toggle("oculto", !v); $("cajaBajar").classList.toggle("oculto", !v);
  $("btnCaminar").classList.toggle("oculto", !v || !origenEfectivo().p || origenEfectivo().aprox);
  if (v) $("txtCaminar").textContent = v.caminaM < 40 ? "Estás en la parada" : `Llevame a la parada · ${txtMetros(v.caminaM)}`;
  pintarOtra(); pintarCombinacion();
  if (!v) {
    const sinGps = estado.desde.tipo === "gps" && !estado.yo;
    if (sinGps && !estado.gpsError) tarjetaProblema("Ubicando", "Buscando…", "Estoy averiguando dónde estás. Si tarda, escribí tu dirección.", true);
    else if (sinGps) tarjetaProblema("Sin ubicación", "¿Dónde estás?", "No tengo permiso para ver tu ubicación. Escribí tu dirección o una esquina.", true);
    else tarjetaProblema("Sin recorrido", "Muy lejos", estado.caminarMas ? "Esta línea no pasa cerca de ese lugar. Mirá abajo qué línea te conviene." : "Esta línea no pasa cerca. Mirá abajo otra línea, o en Ajustes activá “caminar más”.", true);
    $("salirTitulo").textContent = "—"; $("salirSub").textContent = ""; $("nomBajar").textContent = "—";
    return;
  }
  $("heroe").classList.remove("problema"); pas.className = "pastilla";
  $("antes").classList.remove("oculto");
  const parada = estado.nodos[v.sube].nombre;
  $("nomBajar").textContent = estado.nodos[v.baja].nombre + (estado.combinacion ? ` y cambiá al ${infoLinea(estado.combinacion.segunda.desc, estado.combinacion.segunda.grupo).codigo}` : "");
  const s = consejoSalida(lista);
  $("salirTitulo").textContent = s.titulo; $("salirSub").textContent = s.sub;
  const aprox = origenEfectivo().aprox;
  const caminar = `Caminá ${txtMetros(v.caminaM)} (${caminaMin()} min)${aprox ? " desde tu casa" : ""}`;
  if (!lista.length) {
    tarjetaProblema("Sin colectivos", "Ninguno a la vista", `No veo colectivos ${estado.codigo} circulando ahora. Sigo buscando cada pocos segundos.`);
    $("sub2").textContent = `Tu parada: ${parada}`;
    return;
  }
  const b = alcanzable(lista) || lista[0];
  const nivel = llegando(b) ? "llega" : b.faltan <= PARADAS_CERCA ? "cerca" : "lejos";
  if (nivel === "llega") {
    pas.classList.add("llega"); $("pastillaTxt").textContent = "¡Llegando!";
    $("numero").textContent = "¡Ya llega!"; $("numero").classList.add("texto"); $("unidad").textContent = "";
    $("antes").classList.add("oculto");
  } else {
    if (nivel === "cerca") pas.classList.add("cerca");
    $("pastillaTxt").textContent = b.detenido ? "Detenido" : nivel === "cerca" ? "Cerca" : "En camino";
    const largo = b.min >= 60;
    $("numero").classList.toggle("texto", largo); $("numero").textContent = largo ? "más de 1 hora" : `${b.min} min`; $("unidad").textContent = "";
  }
  $("sub1").innerHTML = ""; $("sub1").append(`Llega ${hora(Date.now() + b.exacto * 60000)} a `, el("b", "", parada));
  $("sub2").textContent = caminar + (b.detenido ? " · el colectivo está detenido, puede demorar" : b.por ? ` · ahora pasa por ${b.por}` : "") + (b.rampa ? " · con rampa ♿" : "");
  $("faltanTxt").textContent = b.faltan === 0 ? "Llegando" : `A ${txtParadas(b.faltan)}`;
  pintarPista(b.faltan);
  const sig = lista.filter((x) => x !== b).slice(0, 2).map((x) => x.min);
  $("siguiente").textContent = sig.length ? `Después: en ${sig.join(" y ")} min` : "";

  if (estado.aviso) revisarAvisos(b, parada, lista);
  estado.ultimoNivel = nivel;
}

// Avisos: uno para salir a tiempo (contando lo que tardás caminando) y otro cuando ya llega.
// Cada colectivo avisa una sola vez de cada cosa.
function revisarAvisos(b, parada, lista) {
  if (!b || b.detenido) return;
  const c = caminaMin(), cod = estado.codigo;
  const k1 = b.id + ":salir", k2 = b.id + ":llega";
  if (!estado.avisados.has(k1) && b.exacto - c <= AVISO_ANTES_MIN && b.exacto >= c - 0.5) {
    estado.avisados.add(k1);
    const enParada = c <= 1;
    notificar(enParada ? `El ${cod} llega en ${b.min} min` : `¡Salí ahora! El ${cod} llega en ${b.min} min`,
      enParada ? `Preparate en ${parada}.` : `Tardás ${c} min caminando hasta ${parada}.`,
      enParada ? `El ${estado.nombreLinea} llega en ${minutos(b.min)} a ${parada}. Preparate.` : `Salí ahora. El ${estado.nombreLinea} llega en ${minutos(b.min)} a ${parada}, y tardás ${c} minutos caminando.`, false);
  }
  if (!estado.avisados.has(k2) && llegando(b)) {
    estado.avisados.add(k2); estado.avisados.add(k1);
    notificar(`¡El ${cod} ya llega!`, `Está llegando a ${parada}. Hacele señas.`, `¡Atención! El ${estado.nombreLinea} ya está llegando a ${parada}.`, true);
  }
}
const puedeNotificar = () => "Notification" in window && Notification.permission === "granted";
const faltaPermiso = () => "Notification" in window && Notification.permission === "default";
async function pedirPermiso() { try { if (faltaPermiso()) await Notification.requestPermission(); } catch (e) {} }
async function notificar(titulo, texto, voz, fuerte) {
  avisar(titulo, texto);
  if (navigator.vibrate) navigator.vibrate(fuerte ? [500, 200, 500, 200, 500] : [400, 150, 400]);
  hablar(voz, true);
  // Notificación del celular: se ve y vibra aunque la pantalla esté en otra app
  if (puedeNotificar() && document.visibilityState === "hidden") {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(titulo, { body: texto, icon: "icon-192.png", badge: "icon-192.png", tag: "saeta-v2", renotify: true,
        requireInteraction: fuerte, vibrate: fuerte ? [500, 200, 500, 200, 500] : [400, 150, 400] });
    } catch (e) { try { new Notification(titulo, { body: texto, icon: "icon-192.png" }); } catch (e2) {} }
  }
}

let timerAviso = null;
function avisar(titulo, texto) {
  $("avisoTitulo").textContent = titulo; $("avisoTexto").textContent = texto;
  $("aviso").classList.add("ver");
  clearTimeout(timerAviso); timerAviso = setTimeout(() => $("aviso").classList.remove("ver"), 9000);
}
$("aviso").onclick = () => $("aviso").classList.remove("ver");
$("btnCallar").onclick = (e) => { e.stopPropagation(); ponerSilencio(!estado.silencio, true); };
function ponerSilencio(on, mostrarAviso) {
  estado.silencio = on; guardarLocal("silencio", on ? "1" : "0");
  if (on && "speechSynthesis" in window) speechSynthesis.cancel();
  $("btnCallar").querySelector("use").setAttribute("href", on ? "#i-voz" : "#i-silencio");
  $("btnCallar").querySelector("span").textContent = on ? "Con voz" : "Silenciar";
  $("btnCallar").setAttribute("aria-label", on ? "Volver a avisar con voz" : "Silenciar la voz de los avisos");
  ponerAviso(estado.aviso, false);
  if (mostrarAviso) avisar(on ? "Avisos en silencio" : "Avisos con voz", on ? "Te aviso solo con vibración y en la pantalla." : "Vuelvo a avisarte en voz alta.");
}

// ================= Refresco =================
let posicionesCrudas = null, pidiendo = false;
async function refrescar() {
  if (!estado.linea || pidiendo || (document.visibilityState === "hidden" && !estado.aviso)) return;
  pidiendo = true;
  const linea = estado.linea;
  try {
    const d = await api("posicionesBuses/" + encodeURIComponent(linea));
    if (linea !== estado.linea) return;
    posicionesCrudas = d.posiciones || [];
    estado.ultimaOk = Date.now();
    actualizarPantalla(true);
  } catch (e) {
    if (Date.now() - estado.ultimaOk > 45000) tarjetaProblema("Sin conexión", "Sin internet", "Revisá que el celular tenga internet. Sigo intentando…");
  } finally { pidiendo = false; }
}
// nuevos = llegaron posiciones nuevas de SAETA; si no, solo avanza la estimación (cada segundo).
function actualizarPantalla(nuevos) {
  if (!estado.nodos.length) return;
  if (nuevos && posicionesCrudas) { actualizarUnidades(posicionesCrudas); posicionesCrudas = null; recalcularViaje(false); }
  estado.lista = estado.viaje ? listaHacia(estado.acum[estado.viaje.sube]) : [];
  mostrarEstado();
  moverBuses(estado.lista);
  if (nuevos) { dibujarViene(estado.lista); encuadrar(estado.lista); }
}
setInterval(() => {
  if (estado.ultimaOk) {
    const s = Math.round((Date.now() - estado.ultimaOk) / 1000);
    $("actualizado").textContent = s < 15 ? "● En vivo" : `Hace ${s} s`;
  }
  if (!$("vistaPrincipal").classList.contains("oculto") && estado.viaje && (document.visibilityState !== "hidden" || estado.aviso)) actualizarPantalla(false);
  if (estado.reco && document.visibilityState !== "hidden") {
    if (Date.now() - estado.reco.t > 30000) pedirReco();
    else if (Date.now() % 15000 < 1000) pintarReco(estado.reco.r);      // los minutos bajan solos
  }
}, 1000);

// ================= GPS =================
let vigilancia = null, timerGps = null;
function alUbicar(pos) {
  const nuevo = { lat: pos.coords.latitude, lon: pos.coords.longitude }, antes = estado.yo;
  estado.yo = nuevo; estado.gpsError = false; estado.gpsPrecision = pos.coords.accuracy;
  clearTimeout(timerGps);
  if (!antes || metros(antes, nuevo) > 40) {
    recalcularViaje(!antes); dibujarFijos(); actualizarPantalla();
  }
}
function iniciarGps() {
  if (!navigator.geolocation) { estado.gpsError = true; recalcularViaje(true); actualizarPantalla(); return; }
  if (vigilancia != null) return;
  const error = () => { estado.gpsError = true; if (!estado.yo) { recalcularViaje(true); actualizarPantalla(); } };
  // Primero una ubicación rápida (aunque sea aproximada), después la precisa.
  navigator.geolocation.getCurrentPosition(alUbicar, () => {}, { enableHighAccuracy: false, maximumAge: 300000, timeout: 6000 });
  vigilancia = navigator.geolocation.watchPosition(alUbicar, error, { enableHighAccuracy: true, maximumAge: 15000, timeout: 25000 });
  timerGps = setTimeout(() => { if (!estado.yo) { estado.gpsError = true; recalcularViaje(true); actualizarPantalla(); } }, 12000);
}

// ================= Voz =================
// auto = lo dice la app sola (avisos, guía); si está en silencio, no habla.
// Lo que la persona pide con un botón ("Decímelo") se dice siempre.
function hablar(texto, auto) {
  if (auto && estado.silencio) return;
  if (!("speechSynthesis" in window)) { avisar("Aviso", texto); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = "es-AR"; u.rate = 0.9;
  const voces = speechSynthesis.getVoices();
  const v = voces.find((x) => x.lang === "es-AR") || voces.find((x) => x.lang && x.lang.startsWith("es"));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
$("btnHablar").onclick = () => hablar(frase(estado.lista));
// "¿Por dónde viene?": pide la posición en el momento, muestra el colectivo en el mapa y lo dice en voz alta.
async function porDondeViene() {
  const boton = $("btnPorDonde");
  if (boton.getAttribute("aria-busy") === "true") return;
  boton.setAttribute("aria-busy", "true"); $("txtPorDonde").textContent = "Buscando…";
  try {
    for (let i = 0; i < 25 && pidiendo; i++) await new Promise((ok) => setTimeout(ok, 200));
    await refrescar();
  } finally { boton.removeAttribute("aria-busy"); $("txtPorDonde").textContent = "¿Por dónde viene?"; }
  const lista = estado.lista, v = estado.viaje;
  if (!v) { avisar("Todavía no sé dónde estás", "Tocá “Estoy en” y escribí tu dirección."); hablar(frase(lista)); return; }
  if (!lista.length) { avisar(`No veo ningún ${estado.codigo} ahora`, "Vuelvo a buscar en unos segundos."); hablar(frase(lista)); return; }
  const b = alcanzable(lista) || lista[0], parada = estado.nodos[v.sube].nombre;
  avisar(llegando(b) ? `¡El ${estado.codigo} ya llega!` : b.por ? `Viene por ${b.por}` : `El ${estado.codigo} está a ${txtParadas(b.faltan)}`,
    llegando(b) ? `Está llegando a ${parada}.` : `Llega en ${b.min} min a ${parada} · a ${txtParadas(b.faltan)}`);
  estado.seguir = true; $("btnSeguir").classList.add("oculto"); dibujarViene(lista);
  // Aunque esté lejos, el mapa muestra el colectivo y tu parada.
  const sube = estado.nodos[v.sube];
  if (estado.mapa) estado.mapa.fitBounds(L.latLngBounds([[sube.lat, sube.lon], [b.lat, b.lon]]), { padding: [48, 48], maxZoom: 16 });
  $("mapaCaja").scrollIntoView({ behavior: "smooth", block: "center" });
  hablar(frase(lista));
}
$("btnPorDonde").onclick = porDondeViene;
function ponerAviso(on, decir) {
  estado.aviso = on; guardarLocal("aviso", on ? "1" : "0");
  const listo = on && !faltaPermiso();
  $("btnAviso").classList.toggle("activa", listo && !estado.silencio);
  $("btnAviso").classList.toggle("sinvoz", listo && estado.silencio);
  $("txtAviso").textContent = !listo ? "Activar aviso" : estado.silencio ? "Aviso sin voz" : "Aviso activado";
  $("btnAviso").querySelector("use").setAttribute("href", listo && estado.silencio ? "#i-silencio" : "#i-campana");
  if (on) { estado.avisados.clear(); if (decir) { if (estado.silencio) avisar("Aviso activado", "Te aviso con vibración, sin voz."); else hablar(`Listo. Te aviso unos minutos antes, con tiempo para caminar hasta la parada.`); } }
}
$("btnAviso").onclick = async () => {
  if (!estado.aviso || faltaPermiso()) { await pedirPermiso(); ponerAviso(true, true); }
  else ponerAviso(false, false);
};
function ponerLetra(g) {
  document.documentElement.classList.toggle("grande", g); guardarLocal("letra", g ? "1" : "0");
  if (estado.mapa) setTimeout(() => estado.mapa.invalidateSize(), 60);
}
$("btnMapa").onclick = () => {
  const ab = $("mapaCaja").classList.toggle("abierto");
  $("btnMapa").textContent = ab ? "Achicar mapa" : "Agrandar mapa";
  setTimeout(() => { estado.mapa.invalidateSize(); estado.seguir = true; $("btnSeguir").classList.add("oculto"); encuadrar(estado.lista); }, 60);
  if (ab) $("mapaCaja").scrollIntoView({ behavior: "smooth", block: "start" });
};
async function mantenerPantalla() { try { if ("wakeLock" in navigator) await navigator.wakeLock.request("screen"); } catch (e) {} }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !$("vistaPrincipal").classList.contains("oculto")) { mantenerPantalla(); refrescar(); }
});

// ================= Llevame a la parada (a pie) =================
// Flecha hacia la parada (con la brújula del celular si tiene), metros que faltan,
// aviso con voz cada tanto y al llegar. Para ir calle por calle, abre el mapa del celular.
const PUNTOS = ["el norte", "el noreste", "el este", "el sureste", "el sur", "el suroeste", "el oeste", "el noroeste"];
const haciaDonde = (g) => PUNTOS[Math.round(g / 45) % 8];
const guia = { abierta: false, rumbo: null, ultimoDicho: null, llego: false, timer: null };
function alOrientar(e) {
  let r = null;
  if (typeof e.webkitCompassHeading === "number") r = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === "number") r = 360 - e.alpha;
  if (r != null) guia.rumbo = (r + (screen.orientation && screen.orientation.angle || 0) + 360) % 360;
}
async function encenderBrujula() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") await DeviceOrientationEvent.requestPermission();
  } catch (e) {}
  window.addEventListener("deviceorientationabsolute", alOrientar);
  window.addEventListener("deviceorientation", alOrientar);
}
function apagarBrujula() {
  window.removeEventListener("deviceorientationabsolute", alOrientar);
  window.removeEventListener("deviceorientation", alOrientar);
}
function datosGuia() {
  const v = estado.viaje, yo = estado.yo;
  if (!v || !yo) return null;
  const parada = estado.nodos[v.sube], d = metros(yo, parada), g = rumbo(yo, parada);
  return { parada, nombre: parada.nombre || "tu parada", d, g, min: Math.max(1, Math.round(d / PASO_M_MIN)) };
}
function consejoGiro(g) {
  if (guia.rumbo == null) return `Caminá hacia ${haciaDonde(g)}`;
  const giro = ((g - guia.rumbo) + 540) % 360 - 180;     // -180..180, + = a la derecha
  if (Math.abs(giro) <= 25) return "Seguí derecho";
  if (Math.abs(giro) >= 150) return "Date vuelta";
  return giro > 0 ? (giro < 70 ? "Doblá un poco a la derecha" : "Doblá a la derecha") : (giro > -70 ? "Doblá un poco a la izquierda" : "Doblá a la izquierda");
}
function fraseGuia(x) {
  if (x.d < 30) return `Llegaste a la parada ${x.nombre}. Esperá el ${estado.codigo} acá.`;
  return `Tu parada, ${x.nombre}, está a ${txtMetros(x.d).replace("km", "kilómetros").replace(" m", " metros")}, hacia ${haciaDonde(x.g)}. Son unos ${x.min} minutos caminando.`;
}
function pintarGuia() {
  if (!guia.abierta) return;
  const x = datosGuia(), c = $("hojaCuerpo");
  if (!x) { $("guiaDist").textContent = "—"; $("guiaGiro").textContent = "Buscando tu ubicación…"; return; }
  const giro = guia.rumbo == null ? x.g : x.g - guia.rumbo;
  $("guiaFlecha").style.transform = `rotate(${Math.round(giro)}deg)`;
  $("guiaNorte").classList.toggle("oculto", guia.rumbo != null);
  if (x.d < 30) {
    $("guiaDist").textContent = "¡Llegaste!"; $("guiaMin").textContent = "";
    $("guiaGiro").textContent = `Esperá el ${estado.codigo} en ${x.nombre}`;
    c.querySelector(".brujula").classList.add("llego");
    if (!guia.llego) { guia.llego = true; hablar(fraseGuia(x), true); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
    return;
  }
  c.querySelector(".brujula").classList.remove("llego"); guia.llego = false;
  $("guiaDist").textContent = txtMetros(x.d); $("guiaMin").textContent = `unos ${x.min} min caminando`;
  $("guiaGiro").textContent = consejoGiro(x.g);
  // Con voz cada 100 m menos (o 50 m cuando falta poco).
  const paso = x.d < 200 ? 50 : 100;
  if (guia.ultimoDicho == null || guia.ultimoDicho - x.d >= paso) { if (guia.ultimoDicho != null) hablar(fraseGuia(x), true); guia.ultimoDicho = x.d; }
}
function abrirGuia() {
  const x = datosGuia();
  if (!x) { avisar("Todavía no sé dónde estás", "Activá la ubicación del celular para que te lleve a la parada."); return; }
  abrirHoja("Llevame a la parada", (c) => {
    c.innerHTML = `<div class="guia">
      <div class="brujula"><span class="norte" id="guiaNorte">N</span><div class="aguja" id="guiaFlecha">${svgUso("i-flecha", 64)}</div></div>
      <div class="guia-dist" id="guiaDist"></div><div class="guia-min" id="guiaMin"></div>
      <div class="guia-giro" id="guiaGiro"></div>
      <p class="chico">Vas a <b>${x.nombre.replace(/[<>&]/g, "")}</b>. La flecha apunta a la parada${"ondeviceorientationabsolute" in window || "ondeviceorientation" in window ? ": sostené el celular acostado, con la pantalla hacia arriba." : "."}</p>
    </div>`;
    const voz = el("button", "boton amarillo"); voz.innerHTML = svgUso("i-voz", 20); voz.append(el("span", "", "Decímelo en voz"));
    voz.onclick = () => { const y = datosGuia(); if (y) hablar(fraseGuia(y) + (y.d >= 30 ? " " + consejoGiro(y.g) + "." : "")); };
    const mapa = el("a", "boton blanco"); mapa.innerHTML = svgUso("i-lugar", 20); mapa.append(el("span", "", "Indicaciones calle por calle"));
    mapa.href = `https://www.google.com/maps/dir/?api=1&destination=${x.parada.lat.toFixed(6)},${x.parada.lon.toFixed(6)}&travelmode=walking`;
    mapa.target = "_blank"; mapa.rel = "noopener";
    const dos = el("div", "dos"); dos.append(voz, mapa); c.append(dos);
    // Street View: para reconocer la esquina antes de llegar (abre Google Maps, no gasta nada).
    const calle = el("a", "boton blanco"); calle.innerHTML = svgUso("i-parada", 20); calle.append(el("span", "", "Ver la parada en Street View"));
    calle.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${x.parada.lat.toFixed(6)},${x.parada.lon.toFixed(6)}`;
    calle.target = "_blank"; calle.rel = "noopener"; calle.style.marginTop = ".5rem"; c.append(calle);
  });
  guia.abierta = true; guia.ultimoDicho = null; guia.llego = false;
  encenderBrujula();
  pintarGuia();
  hablar(fraseGuia(x) + (x.d >= 30 ? " Te aviso a medida que te acercás." : ""), true);
  clearInterval(guia.timer); guia.timer = setInterval(() => { if ($("velo").classList.contains("oculto")) cerrarGuia(); else pintarGuia(); }, 500);
}
function cerrarGuia() { guia.abierta = false; clearInterval(guia.timer); apagarBrujula(); }
$("btnCaminar").onclick = abrirGuia;

// ================= Recomendar la mejor línea =================
// El servidor revisa todas las líneas: cuáles te dejan cerca de tu destino, en el sentido correcto,
// y cuándo llega el próximo colectivo de cada una.
let timerReco = null, recoPidiendo = null, zonaContada = "";
function pedirReco() {
  clearTimeout(timerReco);
  timerReco = setTimeout(async () => {
    const o = origenEfectivo().p, d = puntoDe(estado.hacia);
    if (!o || !d) { pintarReco(null); return; }
    const clave = [o.lat, o.lon, d.lat, d.lon].map((x) => x.toFixed(3)).join(",") + (estado.caminarMas ? ",c" : "");
    if (estado.reco && estado.reco.clave === clave && Date.now() - estado.reco.t < 30000) { pintarReco(estado.reco.r); return; }
    if (recoPidiendo === clave) return;
    recoPidiendo = clave;
    if (!estado.reco || estado.reco.clave !== clave) pintarReco("cargando");
    // Se cuenta una búsqueda (anónima) solo si cambió la zona de salida o de destino, no al caminar unos metros.
    const zona = [o.lat, o.lon, d.lat, d.lon].map((x) => Math.round(x / 0.005)).join(","), contar = zona !== zonaContada;
    try {
      const r = await api(`recomendar&o=${o.lat.toFixed(5)},${o.lon.toFixed(5)}&d=${d.lat.toFixed(5)},${d.lon.toFixed(5)}${estado.caminarMas ? "&c=1" : ""}${contar ? "&n=1" : ""}`, API_RECO);
      if (contar) zonaContada = zona;
      estado.reco = { clave, t: Date.now(), r };
      pintarReco(r);
    } catch (e) { if (!estado.reco || estado.reco.clave !== clave) pintarReco("error"); }
    finally { recoPidiendo = null; }
  }, 400);
}
// Minutos de espera "ahora": la recomendación se pidió hace un rato, el colectivo siguió andando.
function esperaAhora(x) {
  if (x.esperaMin == null) return null;
  const pasaron = estado.reco ? (Date.now() - estado.reco.t) / 60000 : 0;
  return Math.max(0, Math.round(x.esperaMin - pasaron));
}
const TAGS = { mejor: ["Te conviene", ""], primero: ["Pasa primero", "gris"], camina: ["Caminás menos", "gris"], directo: ["Sin cambiar de colectivo", "gris"] };
const esActual = (x) => x.cod === estado.linea && !x.trasbordo && !estado.combinacion;
// Nombre completo de la línea, como en el cartel del colectivo ("2B Floresta", "C8 Transversal").
const cartel = (x) => { const { codigo, nombre } = infoLinea(x.desc, x.grupo); return nombre && !nombre.startsWith("Línea ") ? `${codigo} ${nombre}` : `Línea ${codigo}`; };
function filaReco(x) {
  const { codigo } = infoLinea(x.desc, x.grupo), actual = esActual(x), tr = x.trasbordo;
  const b = el("button", "opc" + (x.motivo === "mejor" ? " mejor" : "") + (actual ? " actual" : ""));
  if (tr) {
    const c2 = infoLinea(tr.desc, tr.grupo).codigo, cods = el("span", "codigos");
    cods.append(el("span", "codigo" + (codigo.length > 3 ? " largo" : ""), codigo), el("span", "mas", "+"), el("span", "codigo" + (c2.length > 3 ? " largo" : ""), c2));
    b.append(cods);
  } else b.append(el("span", "codigo" + (codigo.length > 3 ? " largo" : ""), codigo));
  const t = el("span", "txt");
  const tag = actual ? ["La que estás viendo", "gris"] : TAGS[x.motivo];
  if (tag) t.append(el("span", "tag " + tag[1], tag[0]));
  t.append(el("small", "nombreLinea", tr ? `${cartel(x)} y después ${cartel(tr)}` : cartel(x)));
  const e = esperaAhora(x), sig = x.siguienteMin != null ? Math.max(e + 1, Math.round(x.siguienteMin - (x.esperaMin - e))) : null;
  t.append(el("span", "llega", e == null ? "Sin horario en vivo" : e <= 1 ? "Llega ya a tu parada" : `Llega en ${e} min a tu parada`));
  const m = txtMetros(x.caminaM).replace(" ", "\u00a0");
  const donde = !x.sube.nombre ? `Subís en una parada a ${m}` : `Subís ${x.sube.aprox ? "cerca de" : "en"} ${x.sube.nombre} · caminás ${m}`;
  t.append(el("small", "", donde));
  if (tr) {
    const c2 = infoLinea(tr.desc, tr.grupo).codigo, dondeCambio = tr.sube.nombre ? `${tr.sube.aprox ? "cerca de " : ""}${tr.sube.nombre}` : "una parada cercana";
    const bajas = x.baja.nombre || "la parada del cambio";
    t.append(el("small", "cambio", tr.caminaM >= 40 ? `Bajás en ${bajas}, caminás ${txtMetros(tr.caminaM)} y tomás el ${c2} en ${dondeCambio}` : `Cambiás al ${c2} en ${bajas}`));
  }
  let fin = x.dif >= 2 ? `Llegás a destino ${x.dif} min más tarde` : `Llegás a destino en unos ${x.totalMin} min`;
  if (sig != null && e != null && sig - e <= 30) fin += ` · otro en ${sig} min`;
  t.append(el("small", "", fin));
  b.append(t);
  b.onclick = () => {
    if (tr) return empezarCombinacion(x);
    if (!actual) { estado.combinacion = null; cambiarLinea(x.cod, x.desc); }
    else if (!$("vistaLineas").classList.contains("oculto")) mostrar("vistaPrincipal");
  };
  return b;
}
// Viaje con trasbordo: primero se sigue el colectivo 1 hasta la parada del cambio;
// al bajar, un botón pasa al colectivo 2 con el destino final.
function empezarCombinacion(x) {
  const tr = x.trasbordo, destino = { ...puntoDe(estado.hacia), nombre: estado.hacia.nombre, esCasa: estado.hacia.esCasa };
  estado.combinacion = { segunda: tr, destino };
  const c2 = infoLinea(tr.desc, tr.grupo).codigo;
  estado.hacia = { lat: x.baja.lat, lon: x.baja.lon, nombre: `Cambio al ${c2}` + (x.baja.nombre ? ` · ${x.baja.nombre}` : "") };
  estado.haciaManual = true;
  cambiarLinea(x.cod, x.desc, true);
  hablar(`Tomá el ${infoLinea(x.desc, x.grupo).codigo}. Bajate en ${x.baja.nombre || "la parada que te marco"} y ahí tomá el ${c2}.`, true);
}
function seguirCombinacion() {
  const c = estado.combinacion; if (!c) return;
  estado.combinacion = null;
  estado.desde = { tipo: "gps" };
  estado.hacia = c.destino; estado.haciaManual = true;
  cambiarLinea(c.segunda.cod, c.segunda.desc);
}
function pintarCombinacion() {
  const c = estado.combinacion, caja = $("cajaCombina");
  caja.classList.toggle("oculto", !c);
  if (!c) return;
  const c2 = infoLinea(c.segunda.desc, c.segunda.grupo).codigo;
  $("combinaNombre").textContent = `Después tomá el ${c2}`;
  $("combinaDetalle").textContent = (c.segunda.sube.nombre ? `En ${c.segunda.sube.nombre}` : "En la parada de al lado") +
    (c.segunda.caminaM >= 40 ? ` · caminás ${txtMetros(c.segunda.caminaM)}` : "") + ` · hasta ${c.destino.nombre || "tu destino"}`;
  $("btnCombina").textContent = `Ya bajé: seguir con el ${c2}`;
}
function chipReco(x) {
  const { codigo } = infoLinea(x.desc, x.grupo), e = esperaAhora(x), tr = x.trasbordo;
  const txt = tr ? `${codigo}+${infoLinea(tr.desc, tr.grupo).codigo}` : codigo;
  const b = el("button", "chip");
  b.append(el("span", "insignia", txt), el("span", "", e == null ? "sin horario" : e <= 1 ? "llega ya" : `en ${e} min`));
  b.setAttribute("aria-label", `${tr ? "Línea " + codigo + " y después " + infoLinea(tr.desc, tr.grupo).codigo : "Línea " + codigo}, ${e == null ? "sin horario en vivo" : "llega en " + e + " minutos"}`);
  b.onclick = () => tr ? empezarCombinacion(x) : (estado.combinacion = null, cambiarLinea(x.cod, x.desc));
  return b;
}
// Opción "caminar más": muestra también líneas con la parada más lejos (hasta unos 2 km).
function ponerCaminarMas(on) {
  estado.caminarMas = on; guardarLocal("caminarMas", on ? "1" : "0");
  estado.reco = null; estado.fijada = null;
  if (estado.nodos.length) { recalcularViaje(true); dibujarFijos(); actualizarPantalla(); } else pedirReco();
}
function botonCaminarMas() {
  const b = el("button", "boton blanco caminarMas");
  b.innerHTML = svgUso("i-caminar", 20);
  b.append(el("span", "", estado.caminarMas ? "Mostrar solo paradas cerca" : "Ver más líneas, aunque tenga que caminar más"));
  b.onclick = () => { ponerCaminarMas(!estado.caminarMas); hablar(estado.caminarMas ? "Busco líneas aunque tengas que caminar un poco más. Después te guío hasta la parada." : "Muestro solo las paradas que quedan cerca.", true); };
  return b;
}
let ultimoConsejo = "";
function pintarReco(r) {
  const nota = (c, txt) => c.append(el("div", "nota", txt));
  const sinVivo = r && r.opciones && r.opciones.length && !r.enVivo;
  // Pantalla de líneas: la lista completa
  const L = $("recoListaL"); L.innerHTML = "";
  if (r === "cargando") nota(L, "Buscando las líneas que te sirven…");
  else if (r === "error") nota(L, "No pude buscar líneas ahora. Revisá internet.");
  else if (!r) nota(L, estado.gpsError && !estado.casa ? "No sé dónde estás: activá la ubicación o tocá “Estoy en”." : "Buscando dónde estás…");
  else if (r.cerca) nota(L, `Está muy cerca: caminando tardás unos ${r.apie} min.`);
  else if (!r.opciones.length) nota(L, estado.caminarMas ? "Ninguna línea te deja cerca de ese destino, ni caminando hasta 2 km. Probá con otra dirección." : "Ninguna línea te deja cerca de ese destino.");
  else {
    r.opciones.slice(0, 4).forEach((x) => L.append(filaReco(x)));
    if (sinVivo) nota(L, "SAETA no está mostrando los colectivos en este momento. Te ordené las líneas por recorrido; el tiempo de espera aparece cuando vuelva.");
  }
  if (r && r !== "cargando" && r !== "error" && !r.cerca) L.append(botonCaminarMas());
  // Pantalla principal: según convenga, la lista entera o solo un atajo
  const caja = $("cajaReco"), lista = $("recoLista"), opc = r && r.opciones ? r.opciones : [];
  lista.innerHTML = "";
  const mejor = opc[0], actual = opc.find(esActual), otras = opc.filter((x) => !esActual(x));
  if (!estado.linea || estado.combinacion || !otras.length || r === "cargando" || r === "error" || !r) { caja.classList.add("oculto"); return; }
  const conviene = !estado.viaje || !actual || (!esActual(mejor) && mejor.totalMin < actual.totalMin);
  caja.classList.remove("oculto"); caja.classList.toggle("compacta", !conviene);
  if (conviene) {
    $("recoTitulo").textContent = !estado.viaje || !actual ? "Líneas que te sirven para este viaje" : "Te conviene otra línea";
    opc.filter((x) => !esActual(x) || conviene && actual).slice(0, 3).forEach((x) => lista.append(filaReco(x)));
    // Aviso suave, una sola vez por cada línea que pase a convenir
    if (actual && !esActual(mejor) && mejor.esperaMin != null && actual.totalMin - mejor.totalMin >= 5 && ultimoConsejo !== mejor.cod + estado.linea && !$("vistaPrincipal").classList.contains("oculto")) {
      ultimoConsejo = mejor.cod + estado.linea;
      const { codigo } = infoLinea(mejor.desc, mejor.grupo), e = esperaAhora(mejor);
      avisar(`Te conviene el ${mejor.trasbordo ? codigo + " + " + infoLinea(mejor.trasbordo.desc, mejor.trasbordo.grupo).codigo : codigo}`, `Llegás ${actual.totalMin - mejor.totalMin} min antes${e != null ? ` · pasa en ${Math.max(1, e)} min` : ""}. Tocá la línea abajo para cambiar.`);
    }
  } else {
    $("recoTitulo").textContent = "También te sirven";
    const fila = el("div", "chips"); otras.slice(0, 4).forEach((x) => fila.append(chipReco(x)));
    lista.append(fila);
  }
}

// ================= Pantalla principal =================
function pintarFavs() {
  const c = $("favs"); c.innerHTML = "";
  for (const f of estado.favs) {
    const { codigo, nombre } = infoLinea(f.n, "");
    const b = el("button", "fav" + (f.l === estado.linea ? " activa" : ""));
    b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(f.l === estado.linea));
    b.append(el("span", "insignia", codigo));
    if (!nombre.startsWith("Línea ")) b.append(el("span", "", nombre.split(" ").slice(0, 2).join(" ")));
    else b.style.paddingRight = ".4rem";
    b.onclick = () => { if (f.l !== estado.linea) cambiarLinea(f.l, f.n); };
    c.appendChild(b);
  }
  const mas = el("button", "fav mas", estado.favs.length < MAX_FAVS ? "+ Línea" : "Cambiar");
  mas.onclick = () => abrirLineas(true); c.appendChild(mas);
}

async function cambiarLinea(cod, desc, enCombinacion) {
  if (!enCombinacion) estado.combinacion = null;
  estado.linea = cod; estado.nombreLinea = desc; estado.codigo = infoLinea(desc, "").codigo;
  agregarFav(cod, desc); guardar();
  estado.viaje = null; estado.lista = []; posicionesCrudas = null; estado.unidades = {}; estado.fijada = null; estado.seguir = true; estado.ultimoNivel = null; estado.avisados.clear();
  estado.nodos = []; estado.velLinea = VEL_BUS_KMH; $("btnSeguir").classList.add("oculto");
  mostrar("vistaPrincipal"); pintarFavs();
  $("numero").textContent = "…"; $("numero").classList.remove("texto"); $("unidad").textContent = ""; $("sub1").textContent = ""; $("sub2").textContent = "";
  $("heroe").classList.remove("problema"); $("pastilla").className = "pastilla"; $("pastillaTxt").textContent = "Buscando";
  const pedidoPos = refrescarSinViaje(cod);
  try {
    await cargarRuta(cod);
    if (cod !== estado.linea) return;
    await esperarLeaflet();
    iniciarMapa();
    recalcularViaje(true);
    await pedidoPos;
    if (cod !== estado.linea) return;
    actualizarPantalla(true);
    iniciarGps();
    clearInterval(estado.timer); estado.timer = setInterval(refrescar, REFRESCO_MS);
    mantenerPantalla();
  } catch (e) {
    console.error(e);
    tarjetaProblema("Error", "No cargó", "No pude cargar el recorrido. Revisá internet y volvé a tocar la línea.");
  }
}
// Pide las posiciones al mismo tiempo que el recorrido, para ganar tiempo.
async function refrescarSinViaje(cod) {
  try { const d = await api("posicionesBuses/" + encodeURIComponent(cod)); if (cod === estado.linea) { posicionesCrudas = d.posiciones || []; estado.ultimaOk = Date.now(); } } catch (e) {}
}

$("btnInvertir").onclick = () => {
  const d = estado.desde;
  let h = estado.hacia;
  if (h && h.esCasa) h = { tipo: "lugar", lat: h.lat, lon: h.lon, nombre: "Mi casa", esCasa: true };
  estado.desde = h ? { ...h, tipo: "lugar" } : { tipo: "gps" };
  if (d.tipo === "gps") {
    const yo = estado.yo || estado.casa;
    estado.hacia = yo ? { lat: yo.lat, lon: yo.lon, nombre: estado.yo ? "Donde estoy ahora" : "Mi casa", esCasa: !estado.yo } : haciaPorDefecto();
  } else estado.hacia = { ...d };
  estado.haciaManual = true; estado.fijada = null;
  recalcularViaje(true); dibujarFijos(); actualizarPantalla();
};

// ================= Hoja: elegir lugar =================
let timerBusca = null, buscaId = 0;
function abrirHoja(titulo, armar) {
  $("hojaTitulo").textContent = titulo;
  const c = $("hojaCuerpo"); c.innerHTML = "";
  armar(c);
  $("velo").classList.remove("oculto");
  document.body.style.overflow = "hidden";
}
function cerrarHoja() { $("velo").classList.add("oculto"); document.body.style.overflow = ""; clearTimeout(timerBusca); if (guia.abierta) cerrarGuia(); }
$("btnCerrarHoja").onclick = cerrarHoja;
$("velo").onclick = (e) => { if (e.target === $("velo")) cerrarHoja(); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarHoja(); });

function opcion(ic, claseIc, titulo, detalle, alTocar, elegida) {
  const b = el("button", "opcion" + (elegida ? " elegida" : ""));
  const i = el("span", "ic " + claseIc); i.innerHTML = svgUso(ic, 20);
  const t = el("span"); t.append(el("b", "", titulo)); if (detalle) t.append(el("small", "", detalle));
  b.append(i, t); b.onclick = alTocar;
  return b;
}

// Lugares elegidos hace poco (solo en este celular).
function leerRecientes() { return leerJson("recientes") || []; }
function guardarReciente(l) {
  const r = { lat: +l.lat.toFixed(5), lon: +l.lon.toFixed(5), nombre: l.nombre, detalle: l.detalle || "", barrio: l.barrio };
  guardarLocal("recientes", JSON.stringify([r, ...leerRecientes().filter((x) => x.nombre !== r.nombre)].slice(0, 5)));
}
// Lista de barrios para elegir (los más cercanos primero, después de la A a la Z).
async function elegirBarrio(titulo, alElegir) {
  abrirHoja(titulo, (c) => {
    const caja = el("label", "buscador"); caja.innerHTML = svgUso("i-buscar", 20, "var(--ink-3)");
    const input = el("input"); input.type = "search"; input.autocomplete = "off"; input.placeholder = "Nombre del barrio"; input.setAttribute("aria-label", "Nombre del barrio");
    caja.append(input); const lista = el("div", "lista"); c.append(caja, lista);
    const pintar = () => {
      lista.innerHTML = "";
      if (!barrios) { lista.append(el("div", "vacio", "Cargando barrios…")); return; }
      const q = input.value.trim(), yo = puntoDe(estado.desde);
      let res;
      if (q) res = buscarBarrios(q, 40);
      else {
        res = [...barrios].sort((a, b) => a.k.localeCompare(b.k));
        if (yo) {
          const cerca = [...barrios].sort((a, b) => metros(yo, { lat: a.c[0], lon: a.c[1] }) - metros(yo, { lat: b.c[0], lon: b.c[1] })).slice(0, 4);
          lista.append(el("div", "seccion", "Cerca tuyo"));
          for (const b of cerca) lista.append(opcion("i-casa", "", nombreBarrio(b), detalleBarrio(b), () => alElegir(lugarBarrio(b))));
          lista.append(el("div", "seccion", "Todos los barrios"));
        }
        res = res.slice(0, 80);
      }
      for (const b of res) lista.append(opcion("i-casa", "", nombreBarrio(b), detalleBarrio(b), () => alElegir(lugarBarrio(b))));
      if (!res.length) lista.append(el("div", "vacio", "No encontré ese barrio. Probá con otra parte del nombre."));
      else if (!q && barrios.length > 80) lista.append(el("div", "vacio chico", "Escribí el nombre para ver los demás."));
    };
    input.oninput = pintar; pintar();
    if (!barrios) cargarBarrios().then(pintar);
    lista.after(el("p", "chico", "Barrios: datos abiertos de la Municipalidad de Salta (IDEMSA)."));
  });
}
// Elegir un punto moviendo el mapa debajo de un alfiler fijo en el centro.
function elegirEnMapa(titulo, alElegir) {
  abrirHoja(titulo, (c) => {
    c.append(el("p", "chico", "Mové el mapa hasta que el alfiler quede sobre el lugar. Podés acercar con dos dedos."));
    const caja = el("div", "mapa-elegir"), div = el("div"); div.id = "mapaElegir"; caja.append(div);
    const alfiler = el("div", "alfiler"); alfiler.innerHTML = svgUso("i-lugar", 40); caja.append(alfiler);
    const cerca = el("div", "chico"); cerca.style.textAlign = "center";
    const usar = el("button", "boton negro", "Usar este lugar");
    c.append(caja, cerca, usar);
    const ini = puntoDe(estado.desde) || estado.casa || CENTRO;
    setTimeout(() => {
      const m = L.map(div, { zoomControl: true, attributionControl: true }).setView([ini.lat, ini.lon], 16);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
      const nombrar = () => {
        const p = m.getCenter(), q = { lat: p.lat, lon: p.lng };
        let mejor = null;
        for (const s of estado.paradas) { if (!/[a-záéíóú]{3}/i.test(s.nombre)) continue; const d = metros(q, s); if (d < 300 && (!mejor || d < mejor.d)) mejor = { d, s }; }
        const nombre = mejor ? `Cerca de ${mejor.s.nombre}` : "Punto en el mapa";
        cerca.textContent = nombre; return { ...q, nombre };
      };
      m.on("moveend", nombrar); nombrar();
      usar.onclick = () => { const x = nombrar(); m.remove(); alElegir(x); };
    }, 80);
  });
}

// cual: "desde" | "hacia" | "casa"
function abrirLugar(cual) {
  const titulos = { desde: "¿Dónde estás?", hacia: "¿A dónde vas?", casa: "¿Dónde queda tu casa?" };
  abrirHoja(titulos[cual], (c) => {
    const caja = el("label", "buscador");
    caja.innerHTML = svgUso("i-buscar", 20, "var(--ink-3)");
    const input = el("input"); input.type = "search"; input.autocomplete = "off";
    input.placeholder = "Escribí una calle, esquina o barrio"; input.setAttribute("aria-label", "Dirección");
    caja.append(input); c.append(caja);
    const resultados = el("div", "lista"); const fijas = el("div", "lista");
    c.append(resultados, fijas);

    const elegir = (lugar) => {
      if (lugar.tipo !== "gps" && !lugar.esCasa && lugar.nombre) guardarReciente(lugar);
      if (cual === "casa") {
        estado.casa = { ...redondear(lugar, 3) };           // ~100 m de margen, por privacidad
        guardar(); cerrarHoja(); recalcularViaje(true); dibujarFijos(); actualizarPantalla();
        avisar("Casa guardada", "Ya sé cómo llevarte de vuelta a casa.");
        return;
      }
      if (cual === "desde") estado.desde = lugar.tipo === "gps" ? { tipo: "gps" } : { tipo: "lugar", lat: lugar.lat, lon: lugar.lon, nombre: lugar.nombre, esCasa: lugar.esCasa, barrio: lugar.barrio };
      else {
        estado.hacia = lugar.tipo === "gps" ? { tipo: "gps" } : { lat: lugar.lat, lon: lugar.lon, nombre: lugar.nombre, esCasa: lugar.esCasa, barrio: lugar.barrio };
        estado.haciaManual = true;
        if (lugar.tipo !== "gps" && !lugar.esCasa) { estado.destino = { ...redondear(lugar, 4), nombre: lugar.nombre, barrio: lugar.barrio }; guardar(); }
      }
      estado.fijada = null; estado.combinacion = null;
      cerrarHoja(); recalcularViaje(true); dibujarFijos(); actualizarPantalla();
      if (estado.desde.tipo === "gps") iniciarGps();
    };

    // Opciones rápidas
    if (cual !== "hacia" || estado.desde.tipo !== "gps")
      fijas.append(opcion("i-gps", "azul", "Mi ubicación", "Usar el GPS del celular", () => {
        if (cual === "casa") {
          if (estado.yo) return elegir({ ...estado.yo });       // ya la tenemos: al instante
          if (!navigator.geolocation) return;
          navigator.geolocation.getCurrentPosition((p) => elegir({ lat: p.coords.latitude, lon: p.coords.longitude }),
            () => avisar("Sin permiso", "Escribí la dirección de tu casa."), { enableHighAccuracy: true, timeout: 15000 });
        } else elegir({ tipo: "gps" });
      }, cual === "desde" && estado.desde.tipo === "gps"));
    if (cual !== "casa") {
      if (estado.casa) fijas.append(opcion("i-casa", "amarillo", "Mi casa", "Guardada en este celular", () => elegir({ ...estado.casa, nombre: "Mi casa", esCasa: true })));
      else fijas.append(opcion("i-casa", "", "Guardar mi casa", "Así te sugiere solo cómo volver", () => abrirLugar("casa")));
      fijas.append(opcion("i-lugar", "", "El centro", "Plaza 9 de Julio", () => elegir({ lat: CENTRO.lat, lon: CENTRO.lon, nombre: "El centro" })));
      if (estado.destino && estado.destino.nombre !== "El centro")
        fijas.append(opcion("i-bandera", "", estado.destino.nombre, "Tu último destino", () => elegir({ ...estado.destino })));
    }
    fijas.append(opcion("i-casa", "azul", "Elegir un barrio", "Los 434 barrios de la ciudad", () => elegirBarrio(titulos[cual], elegir)));
    fijas.append(opcion("i-lugar", "azul", "Elegir en el mapa", "Para lugares que no aparecen buscando", () => elegirEnMapa(titulos[cual], elegir)));
    const recientes = leerRecientes().filter((r) => r.nombre !== "El centro" && !(estado.destino && r.nombre === estado.destino.nombre));
    if (recientes.length) {
      fijas.append(el("div", "seccion", "Buscaste hace poco"));
      for (const r of recientes) fijas.append(opcion("i-reloj", "", r.nombre, r.detalle || "", () => elegir({ lat: r.lat, lon: r.lon, nombre: r.nombre, barrio: r.barrio })));
    }

    // Búsqueda: primero las paradas de la línea (al instante), después direcciones
    const buscar = () => {
      const q = input.value.trim(), id = ++buscaId;
      resultados.innerHTML = ""; fijas.classList.toggle("oculto", q.length >= 2);
      clearTimeout(timerBusca);
      if (q.length < 2) return;
      const palabras = sinTildes(q).split(/\s+/).filter(Boolean), vistas = new Set();
      const paradas = estado.paradas.filter((s) => {
        const n = sinTildes(s.nombre);
        if (!/[a-z]{3}/.test(n) || vistas.has(n) || !palabras.every((w) => n.includes(w))) return false;
        vistas.add(n); return true;
      }).slice(0, 4);
      for (const s of paradas) resultados.append(opcion("i-parada", "amarillo", s.nombre, `Parada de la línea ${estado.codigo}`, () => elegir({ lat: s.lat, lon: s.lon, nombre: s.nombre })));
      const bs = q.length >= 3 ? buscarBarrios(q, 3) : [];
      for (const b of bs) resultados.append(opcion("i-casa", "", nombreBarrio(b), detalleBarrio(b), () => elegir(lugarBarrio(b))));
      const cargando = el("div", "vacio", q.length >= 3 ? "Buscando direcciones…" : "");
      resultados.append(cargando);
      if (q.length < 3) return;
      timerBusca = setTimeout(async () => {
        try {
          // Buscador nuevo (paradas + Google Maps + ArcGIS + OpenStreetMap); si no responde, el de antes.
          const cerca = estado.yo ? `&c=${estado.yo.lat.toFixed(2)},${estado.yo.lon.toFixed(2)}` : "";   // ~1 km: solo para ordenar
          let d;
          try { d = await api("buscar&q=" + encodeURIComponent(q) + cerca, API_RECO); }
          catch (e) { d = await api("buscar&q=" + encodeURIComponent(q)); }
          if (id !== buscaId) return;
          cargando.remove();
          if (d.corregido) resultados.append(el("div", "vacio chico", `Buscando “${d.corregido}”`));
          const textoTipo = { parada: "Parada de colectivo", lugar: "Lugar", barrio: "Barrio", calle: "Calle", esquina: "Esquina", direccion: "Dirección" };
          const yaBarrios = new Set(bs.map((b) => b.k));
          for (const r of d.resultados || []) {
            if (r.tipo === "barrio" && yaBarrios.has(sinTildes(r.nombre.replace(/^(barrio|b[°º]|villa)\s+/i, "")))) continue;   // ya está el de la Municipalidad
            const nombre = r.nombre.replace(/ & /g, " y ").replace(/^(Calle|Avenida) /, (m) => m === "Calle " ? "" : m);
            const detalle = r.detalle || textoTipo[r.tipo] || "Dirección";
            const ic = r.tipo === "parada" ? ["i-parada", "amarillo"] : r.tipo === "barrio" ? ["i-casa", ""] : ["i-lugar", ""];
            resultados.append(opcion(ic[0], ic[1], nombre, detalle, () => elegir({ lat: r.lat, lon: r.lon, nombre: nombre.replace(/…$/, ""), detalle })));
          }
          if (!resultados.children.length) resultados.append(el("div", "vacio", "No encontré ese lugar. Probá con una esquina (“Belgrano y Sarmiento”) o elegilo en el mapa."));
          // Siempre a mano: si no está en la lista, marcarlo en el mapa.
          resultados.append(opcion("i-lugar", "azul", "¿No está? Elegilo en el mapa", "Mové el mapa hasta el lugar", () => elegirEnMapa(titulos[cual], elegir)));
        } catch (e) { if (id === buscaId) cargando.textContent = "No pude buscar. Revisá internet."; }
      }, 450);
    };
    input.oninput = buscar;
    input.onkeydown = (e) => { if (e.key === "Enter") { clearTimeout(timerBusca); buscar(); } };
    if (cual !== "hacia" || estado.desde.tipo !== "gps") setTimeout(() => input.focus(), 250);
  });
}
$("campoDesde").onclick = () => abrirLugar("desde");
$("btnCombina").onclick = seguirCombinacion;
$("btnOtra").onclick = () => {
  const v = estado.viaje; if (!v) return;
  estado.fijada = estado.fijada ? null : v.otra && v.otra.sube;
  recalcularViaje(true); dibujarFijos(); actualizarPantalla();
};
$("btnSeguir").onclick = () => { estado.seguir = true; $("btnSeguir").classList.add("oculto"); encuadrar(estado.lista); };
$("etiqueta").onclick = () => abrirLineas(true);
$("campoHacia").onclick = () => abrirLugar("hacia");
$("campoHaciaL").onclick = () => abrirLugar("hacia");
$("btnEscribir").onclick = () => abrirLugar("desde");

// ================= Hoja: ajustes =================
function abrirAjustes() {
  abrirHoja("Ajustes", (c) => {
    c.append(el("div", "seccion", "Colectivo"));
    c.append(opcion("i-bus", "amarillo", "Elegir otra línea", `Ahora: línea ${estado.codigo}`, () => { cerrarHoja(); abrirLineas(true); }));
    c.append(el("div", "seccion", "Caminar"));
    const filaC = el("label", "ajuste"), iC = el("input"); iC.type = "checkbox"; iC.setAttribute("role", "switch"); iC.checked = estado.caminarMas;
    iC.onchange = () => ponerCaminarMas(iC.checked);
    filaC.append(el("span", "", "Recomendarme líneas aunque tenga que caminar más (hasta 2 km)"), iC); c.append(filaC);
    c.append(el("div", "seccion", "Lugares"));
    c.append(opcion("i-casa", "amarillo", "Mi casa", estado.casa ? "Guardada · tocá para cambiarla" : "Sin guardar · tocá para elegirla", () => abrirLugar("casa")));
    c.append(el("div", "seccion", "Para ver mejor"));
    const fila = (texto, activo, alCambiar) => {
      const l = el("label", "ajuste"); const i = el("input"); i.type = "checkbox"; i.setAttribute("role", "switch"); i.checked = activo;
      i.onchange = () => alCambiar(i.checked); l.append(el("span", "", texto), i); return l;
    };
    c.append(fila("Letra grande", document.documentElement.classList.contains("grande"), ponerLetra));
    c.append(fila("Avisarme cuando se acerque", estado.aviso, (v) => ponerAviso(v, v)));
    c.append(fila("Silenciar la voz (avisa solo vibrando y en pantalla)", estado.silencio, (v) => ponerSilencio(v, false)));
    c.append(el("div", "seccion", "Compartir"));
    c.append(el("p", "chico", "Mandale el enlace a quien lo vaya a usar: abre directo en su colectivo. Incluye la zona de la casa (con unos 100 m de margen)."));
    const dos = el("div", "dos");
    const wa = el("a", "boton amarillo", "WhatsApp"); wa.target = "_blank"; wa.rel = "noopener";
    wa.href = "https://wa.me/?text=" + encodeURIComponent(`Con este enlace ves por dónde viene el ${estado.nombreLinea}: ${enlace()}`);
    const cp = el("button", "boton blanco", "Copiar enlace");
    cp.onclick = async () => { try { await navigator.clipboard.writeText(enlace()); cp.textContent = "¡Copiado!"; } catch (e) { cp.textContent = "No se pudo"; } };
    dos.append(wa, cp); c.append(dos);
    c.append(el("p", "chico", "Para tenerla como app: menú ⋮ del navegador → “Agregar a pantalla principal”."));
    c.append(el("div", "seccion", "Datos"));
    c.append(el("p", "chico", "Colectivos en vivo: SAETA. Barrios: datos abiertos de la Municipalidad de Salta (IDEMSA). Mapa: © OpenStreetMap."));
    c.append(el("div", "seccion", "Privacidad"));
    c.append(el("p", "chico", "Para mejorar el servicio contamos las búsquedas de forma anónima: solo la zona aproximada (unos 500 m) de salida y destino, la hora y la línea sugerida. No guardamos tu nombre, tu teléfono ni tu ubicación exacta."));
  });
}
$("btnAjustes").onclick = abrirAjustes;
$("btnCompartir").onclick = abrirAjustes;

// ================= Pantalla de líneas =================
let todasLineas = [], filtroFamilia = "Todas";
async function cargarLineas() {
  const g = leerJson("lineas");
  if (g && Date.now() - g.t < 7 * 864e5) { todasLineas = g.l; return; }
  const d = await api("gruposLineas"), out = [];
  (function rec(n, camino) {
    const nom = n.codGrupo || "";
    if (nom && nom !== "Grupos de Lineas") camino = camino ? camino + " · " + nom : nom;
    for (const l of n.lineas || []) {
      const desc = (l.descripcion || "").trim();
      out.push({ cod: l.codLinea, desc, grupo: camino, fam: familia(camino), ...infoLinea(desc, camino) });
    }
    for (const s of n.subGrupos || []) rec(s, camino);
  })(d.grupos, "");
  todasLineas = out;
  guardarLocal("lineas", JSON.stringify({ t: Date.now(), l: out }));
}
async function abrirLineas(conVolver) {
  iniciarGps(); recalcularViaje(false);
  $("btnCerrarLineas").classList.toggle("oculto", !conVolver || !estado.linea);
  $("lineasAyuda").textContent = estado.favs.length >= MAX_FAVS
    ? "Tocá la línea nueva. Se guardan las últimas 3: la que usaste hace más tiempo deja de aparecer arriba."
    : "Tocá tu línea y listo. Se guardan las últimas 3 para cambiar rápido.";
  $("buscarLinea").value = "";
  mostrar("vistaLineas");
  pintarMias();
  if (!todasLineas.length) {
    try { await cargarLineas(); } catch (e) { $("listaLineas").innerHTML = '<div class="vacio">No pude cargar las líneas. Revisá internet y recargá.</div>'; return; }
  }
  const orden = (f) => f.startsWith("Corredor") ? +f.slice(9) : { Troncales: 20, Metropolitanas: 21 }[f] || 30;
  const fams = ["Todas", ...[...new Set(todasLineas.map((l) => l.fam))].sort((x, y) => orden(x) - orden(y))];
  const f = $("filtros"); f.innerHTML = "";
  for (const nombre of fams) {
    const b = el("button", "filtro" + (nombre === filtroFamilia ? " activo" : ""), nombre);
    b.onclick = () => { filtroFamilia = nombre; [...f.children].forEach((x) => x.classList.toggle("activo", x === b)); pintarLineas(); };
    f.appendChild(b);
  }
  pintarLineas();
}
$("btnCerrarLineas").onclick = () => { mostrar("vistaPrincipal"); setTimeout(() => estado.mapa && estado.mapa.invalidateSize(), 60); };
function pintarMias() {
  $("mias").classList.toggle("oculto", !estado.favs.length);
  $("miasN").textContent = estado.favs.length;
  const fila = $("miasFila"); fila.innerHTML = "";
  for (const f of estado.favs) {
    const { codigo, nombre } = infoLinea(f.n, "");
    const chip = el("span", "mia");
    const ir = el("button"); ir.style.cssText = "display:inline-flex;gap:.45rem;align-items:center;color:#fff;font-weight:700";
    ir.append(el("span", "insignia", codigo), el("span", "", nombre)); ir.onclick = () => cambiarLinea(f.l, f.n);
    const x = el("button", "x"); x.innerHTML = svgUso("i-x", 14); x.setAttribute("aria-label", "Quitar " + f.n);
    x.onclick = () => { estado.favs = estado.favs.filter((y) => y.l !== f.l); guardar(); pintarMias(); pintarLineas(); };
    chip.append(ir, x); fila.appendChild(chip);
  }
}
function pintarLineas() {
  const q = sinTildes($("buscarLinea").value.trim()), cont = $("listaLineas");
  cont.innerHTML = "";
  const favCods = new Set(estado.favs.map((f) => f.l));
  // También por barrio: "tres cerritos" muestra las líneas que pasan por ahí.
  const bs = q.length >= 4 ? buscarBarrios(q, 3).filter((b) => b.l.length) : [];
  const porBarrio = new Set(bs.flatMap((b) => b.l));
  const lista = todasLineas.filter((l) => (filtroFamilia === "Todas" || l.fam === filtroFamilia) &&
    (!q || sinTildes(`${l.codigo} ${l.desc} ${l.grupo}`).includes(q) || porBarrio.has(l.cod)));
  if (bs.length) cont.append(el("div", "vacio chico", `Incluye las líneas que pasan por ${bs.map(nombreBarrio).join(", ")}`));
  for (const l of lista.slice(0, 120)) {
    const b = el("button", "linea" + (l.cod === estado.linea ? " elegida" : ""));
    b.append(el("span", "codigo" + (l.codigo.length > 3 ? " largo" : ""), l.codigo));
    const t = el("span", "txt"); t.append(el("b", "", l.nombre), el("small", "", l.grupo.replace(/^URBANO · /, "")));
    b.append(t);
    if (favCods.has(l.cod)) { const s = el("span", "estrella"); s.innerHTML = svgUso("i-estrella", 20); b.append(s); }
    b.onclick = () => cambiarLinea(l.cod, l.desc);
    cont.appendChild(b);
  }
  if (!lista.length) cont.innerHTML = '<div class="vacio">No encontré esa línea ni ese barrio.</div>';
}
$("buscarLinea").oninput = pintarLineas;
cargarBarrios().then(() => { if (!$("vistaLineas").classList.contains("oculto") && $("buscarLinea").value) pintarLineas(); if (estado.nodos.length) { recalcularViaje(false); dibujarFijos(); } });

if (/[?&]debug/.test(location.search)) window.__ya = { estado, revisarAvisos, notificar };   // solo para pruebas
// ================= Arranque =================
ponerLetra(leerLocal("letra") === "1");
estado.silencio = leerLocal("silencio") === "1";
ponerAviso(leerLocal("aviso") !== "0", false);
ponerSilencio(estado.silencio, false);
estado.caminarMas = leerLocal("caminarMas") === "1";
(async function arrancar() {
  const q = new URLSearchParams(location.hash.slice(1));
  let cfg = leerJson("saeta-v2");
  if (!cfg) {
    const vieja = leerJson("colectivo2");        // versión anterior de la app
    if (vieja && vieja.l) cfg = { l: vieja.l, n: vieja.n, casa: vieja.casa, destino: vieja.destino, favs: [] };
  }
  if (q.get("l")) {
    const favs = (q.get("f") || "").split("|").filter(Boolean).map((x) => { const [l, n] = x.split("~"); return { l, n: n || l }; });
    cfg = { ...(cfg || {}), l: q.get("l"), n: q.get("n") || q.get("l"), favs: favs.length ? favs : (cfg && cfg.favs) || [] };
    const h = leerPunto(q.get("h")), d = leerPunto(q.get("d"));
    if (h) cfg.casa = h;
    if (d) cfg.destino = { ...d, nombre: q.get("dn") || "Mi destino" };
    if (!h && q.get("i") != null) {
      // Enlaces muy viejos: traían el número de parada; la usamos como casa.
      try { await cargarRuta(cfg.l); const n = estado.nodos[Number(q.get("i"))]; if (n) cfg.casa = redondear(n, 3); } catch (e) {}
    }
  }
  if (cfg) {
    estado.favs = cfg.favs || []; estado.casa = cfg.casa || null; estado.destino = cfg.destino || null;
    if (estado.destino && /centro/i.test(estado.destino.nombre || "") && metros(estado.destino, CENTRO) < 300) estado.destino = null;
  }
  if (!cfg || !cfg.l) { cargarLineas().catch(() => {}); return abrirLineas(false); }
  cambiarLinea(cfg.l, cfg.n || cfg.l);
})();
if ("speechSynthesis" in window) {
  speechSynthesis.getVoices();
  // Los navegadores solo dejan hablar después de un toque: lo destrabamos con el primero.
  document.addEventListener("pointerdown", () => speechSynthesis.speak(new SpeechSynthesisUtterance(" ")), { once: true });
}
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
