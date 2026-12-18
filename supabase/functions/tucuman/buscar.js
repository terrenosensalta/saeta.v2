// ===== Buscador de lugares del Gran San Miguel de Tucumán =====
// Junta varias fuentes a la vez y se queda con lo mejor de cada una:
//  · Paradas de todas las líneas (índice propio: al instante).
//  · Google Maps (Places API, si hay clave GOOGLE_MAPS_KEY): comercios, hospitales, escuelas, barrios…
//  · ArcGIS: direcciones con altura ("Belgrano 1200") y esquinas ("Belgrano & Sarmiento").
//  · OpenStreetMap (Photon): lugares y barrios cargados por vecinos.
// Corrige errores de tipeo con los nombres de calles que ya conocemos y ordena por confianza:
// cuantas más fuentes coinciden en el mismo punto, más arriba sale.

const CAJA = { oeste: -66.3, sur: -28.1, este: -64.4, norte: -26.0 };   // provincia de Tucumán
const CENTRO = { lat: -26.8303, lon: -65.2038 };
const ESPERA = 4500;                                    // ms por fuente: lo que no llega a tiempo, no se espera

function metros(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * R;
}
const dentro = (p) => p && p.lat > CAJA.sur && p.lat < CAJA.norte && p.lon > CAJA.oeste && p.lon < CAJA.este;
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const RELLENO = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "calle", "avenida", "av", "pasaje", "barrio", "esquina", "salta", "tucuman", "capital", "argentina", "n", "nro"]);

// Lo que la gente escribe → lo que entienden los buscadores.
function normalizar(q) {
  return String(q || "").replace(/[\u0000-\u001f]/g, " ")
    .replace(/\bav(da)?\.?\s+/gi, "Avenida ").replace(/\bgral\.?\s+/gi, "General ").replace(/\bpje\.?\s+/gi, "Pasaje ")
    .replace(/\bdr\.?\s+/gi, "Doctor ").replace(/\bsta\.?\s+/gi, "Santa ").replace(/\bsto\.?\s+/gi, "Santo ")
    .replace(/\bb[°º]\s*|\bbo\.?\s+|\bbarrio\s+/gi, "Barrio ").replace(/\besq(\.|uina)?\s+/gi, " y ")
    .replace(/\s*&\s*/g, " y ").replace(/\s+/g, " ").trim().replace(/^y\s+/i, "").slice(0, 80);
}
const palabras = (s) => sinTildes(s).replace(/[^a-z0-9ñ ]/g, " ").split(/\s+/).filter((w) => w && !RELLENO.has(w));

function lev(a, b, tope) {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let min = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < min) min = cur[j];
    }
    if (min > tope) return tope + 1;
    prev = cur;
  }
  return prev[b.length];
}
// ¿La palabra buscada aparece en el nombre? (completa, como comienzo o con un error de tipeo)
function parecida(w, ws) {
  for (const x of ws) {
    if (x === w) return 1;
    if (w.length >= 3 && x.startsWith(w)) return 0.9;
    if (x.length >= 4 && w.startsWith(x)) return 0.8;                 // nombre cortado: "Belgr" de "Belgrano"
    if (w.length >= 5 && lev(w, x, w.length >= 8 ? 2 : 1) <= (w.length >= 8 ? 2 : 1)) return 0.75;
  }
  return 0;
}
function coincidencia(qw, nombre) {
  if (!qw.length) return 0;
  const ws = palabras(nombre);
  return qw.reduce((s, w) => s + (/^\d+$/.test(w) ? (ws.includes(w) ? 1 : 0) : parecida(w, ws)), 0) / qw.length;
}

const codigoLinea = (d) => ((String(d).match(/^L[ií]nea\s*(\d+[A-Z]?)/i) || String(d).match(/^(\d[A-Z]?|C\d(?:-C\d)?)\b/) || [])[1]) || String(d).split(" - ")[0].trim();
// ---- Vocabulario de calles y paradas (sale del índice de paradas) ----
let vocabDe = null, vocab = null, paradasTodas = [];
function prepararIndice(INDICE) {
  if (vocabDe === INDICE) return;
  vocabDe = INDICE; vocab = new Map(); paradasTodas = [];
  const vistas = new Map();
  for (const l of INDICE || []) for (const [lat, lon, , nombre] of l.p || []) {
    const n = limpiarParada(nombre);
    if (!/[a-záéíóúñ]{3}/i.test(n)) continue;
    for (const w of palabras(n)) if (w.length >= 4 && !/^\d+$/.test(w)) vocab.set(w, (vocab.get(w) || 0) + 1);
    const k = sinTildes(n);
    const lista = vistas.get(k) || [];
    // Mismo nombre en dos lugares lejanos (ida y vuelta en otra calle): se guardan los dos.
    if (!lista.some((p) => metros(p, { lat, lon }) < 250)) {
      const p = { lat, lon, nombre: n, lineas: new Set([codigoLinea(l.d)]) };
      lista.push(p); vistas.set(k, lista); paradasTodas.push(p);
    } else lista.find((p) => metros(p, { lat, lon }) < 250).lineas.add(codigoLinea(l.d));
  }
}
// Los nombres de paradas pueden venir cortados a 30 letras y con las letras con tilde rotas ("Espa�a", "G�emes").
const CONOCIDAS = ("güemes hipólito asunción concepción estación cabañas muñoz bahía españa dávalos dávila nicolás vilariño peña joaquín " +
  "millán viñuela viñuales náutico ibáñez ibañez viñal patrón túpac aérea lópez lopéz viña chañares castaños sueños víctor hernán paraná sábato " +
  "maría alarcón tucumán pequeño pradeño deán préstamo prófugos martín agustín fermín belén ramón garcía pérez gómez rodríguez fernández " +
  "sánchez díaz ríos río núñez ñandú caña año niño señor señora compañía montaña cañada").split(" ");
function arreglarLetra(w) {
  if (!w.includes("\uFFFD")) return w;
  const min = w.toLowerCase();
  for (const c of ["ñ", "í", "ó", "á", "é", "ú", "ü"]) {
    const prueba = min.replace(/\uFFFD/g, c);
    if (CONOCIDAS.some((k) => k === prueba || (prueba.length >= 4 && k.startsWith(prueba)))) return w.replace(/\uFFFD/g, c);
  }
  if (/^b\uFFFD$/i.test(w)) return w.charAt(0) + "°";
  return w.replace(/ci\uFFFDn/gi, "ción").replace(/er\uFFFDa/gi, "ería")
    .replace(/\uFFFD(?=[aeiou])/gi, "ñ").replace(/\uFFFD/g, "í");
}
function limpiarParada(s) {
  const crudo = String(s || "");
  let n = crudo.replace(/\S*\uFFFD\S*/g, arreglarLetra).replace(/\s+/g, " ").replace(/\bAv[-.]?\s*/gi, "Av. ").replace(/^[\s*\-–]+|[\s*\-–]+$/g, "").trim();
  if (crudo.length >= 30) n = n.replace(/\s+\S{1,2}$/, "") + "…";
  return n;
}
// "sarmineto" → "sarmiento" (solo si la palabra no existe y hay una sola muy parecida y conocida)
function corregir(q) {
  if (!vocab) return q;
  return q.replace(/[A-Za-zÁÉÍÓÚáéíóúÑñ]{5,}/g, (w) => {
    const s = sinTildes(w);
    if (RELLENO.has(s) || vocab.has(s)) return w;
    let mejor = null, empate = false;
    const tope = s.length >= 8 ? 2 : 1;
    for (const [v, n] of vocab) {
      const d = lev(s, v, tope);
      if (d > tope) continue;
      if (!mejor || d < mejor.d || (d === mejor.d && n > mejor.n)) { empate = mejor && d === mejor.d && n === mejor.n; mejor = { v, d, n }; }
    }
    if (!mejor || empate) return w;
    return mejor.v.charAt(0).toUpperCase() + mejor.v.slice(1);
  });
}

// ---- Fuentes ----
function desdeParadas(qw) {
  const out = [];
  for (const p of paradasTodas) {
    const c = coincidencia(qw, p.nombre);
    if (c >= 0.75) out.push({ lat: p.lat, lon: p.lon, nombre: p.nombre, detalle: (p.lineas.size > 1 ? "Parada · líneas " : "Parada · línea ") + [...p.lineas].slice(0, 3).join(", ") + (p.lineas.size > 3 ? "…" : ""), tipo: "parada", fuente: "saeta", base: 0.62 + 0.25 * c });
  }
  return out.sort((a, b) => b.base - a.base).slice(0, 5);
}

// ArcGIS devuelve el rubro en inglés: se traduce lo común y el resto no se muestra.
const TIPOS_A = { Hospital: "Hospital", School: "Escuela", College: "Universidad", University: "Universidad", Park: "Parque",
  "Shopping Center": "Shopping", Grocery: "Supermercado", Supermarket: "Supermercado", Church: "Iglesia", Museum: "Museo",
  Bank: "Banco", Pharmacy: "Farmacia", Restaurant: "Restaurante", Hotel: "Hotel", "Bus Station": "Terminal", "Police Station": "Policía",
  "Sports Center": "Club", Stadium: "Estadio", "Government Office": "Oficina pública", "Auto Maintenance": "Taller", Clinic: "Clínica",
  "Medical Clinic": "Clínica", Neighborhood: "Barrio", City: "Localidad", Cemetery: "Cementerio", Airport: "Aeropuerto" };
async function desdeArcgis(q) {
  const u = new URL("https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates");
  // ArcGIS entiende las esquinas con "&"
  const s = / y /i.test(q) && !/\d/.test(q) ? q.replace(/ y /i, " & ") : q;
  Object.entries({ f: "json", SingleLine: s + ", San Miguel de Tucumán", searchExtent: `${CAJA.oeste},${CAJA.sur},${CAJA.este},${CAJA.norte}`,
    location: `${CENTRO.lon},${CENTRO.lat}`, countryCode: "ARG", maxLocations: "8", langCode: "es", outFields: "Addr_type,PlaceName,Nbrhd,City,Type" })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { headers: { "User-Agent": "saeta-v2/1.0" }, signal: AbortSignal.timeout(ESPERA) });
  if (!r.ok) throw new Error("arcgis " + r.status);
  const d = await r.json();
  return (d.candidates || []).filter((c) => c.score >= 70).map((c) => {
    const a = c.attributes || {}, t = a.Addr_type || "";
    const nombre = String(c.address || "").replace(/, (San Miguel de |Provincia de )?Tucum[aá]n.*$/i, "").replace(/, \d{4}.*$/, "").replace(/, (Departamento )?Capital$/i, "").replace(/ & /g, " y ");
    const tipo = t === "POI" ? "lugar" : t === "StreetInt" ? "esquina" : /Point|Address|Addr/.test(t) ? "direccion" : t === "Locality" || t === "Neighborhood" ? "barrio" : "calle";
    return { lat: c.location.y, lon: c.location.x, nombre, detalle: [TIPOS_A[a.Type], a.Nbrhd].filter(Boolean).join(" · "), tipo, fuente: "arcgis",
      base: (c.score / 100) * (tipo === "calle" ? 0.7 : 0.88) };
  });
}

async function desdeOsm(q) {
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", q + " Tucumán"); u.searchParams.set("limit", "8");
  u.searchParams.set("bbox", `${CAJA.oeste},${CAJA.sur},${CAJA.este},${CAJA.norte}`);
  u.searchParams.set("lat", String(CENTRO.lat)); u.searchParams.set("lon", String(CENTRO.lon));
  const r = await fetch(u, { headers: { "User-Agent": "saeta-v2/1.0 (buscador de paradas de colectivo)" }, signal: AbortSignal.timeout(ESPERA) });
  if (!r.ok) throw new Error("osm " + r.status);
  const d = await r.json();
  return (d.features || []).map((f) => {
    const p = f.properties || {}, [lon, lat] = f.geometry.coordinates;
    const calle = p.street ? p.street + (p.housenumber ? " " + p.housenumber : "") : "";
    const nombre = p.name || calle;
    const tipo = p.osm_key === "place" ? "barrio" : p.osm_key === "highway" ? "calle" : p.housenumber && !p.name ? "direccion" : "lugar";
    const detalle = [p.name && calle ? calle : "", p.district || p.locality || (!/San Miguel de Tucum/i.test(p.city || "") ? p.city : "")].filter(Boolean).join(" · ");
    return { lat, lon, nombre, detalle, tipo, fuente: "osm", base: tipo === "calle" ? 0.6 : 0.78 };
  }).filter((x) => x.nombre);
}

const TIPOS_G = { hospital: "Hospital", school: "Escuela", university: "Universidad", shopping_mall: "Shopping", supermarket: "Supermercado",
  bus_station: "Terminal", transit_station: "Transporte", church: "Iglesia", park: "Parque", bank: "Banco", pharmacy: "Farmacia",
  restaurant: "Restaurante", stadium: "Estadio", police: "Policía", local_government_office: "Oficina pública", tourist_attraction: "Turismo",
  sublocality: "Barrio", neighborhood: "Barrio", route: "Calle", street_address: "Dirección", intersection: "Esquina" };
let usoGoogle = { dia: "", n: 0 };
const TOPE_GOOGLE_DIA = Number(Deno.env.get("GOOGLE_TOPE_DIA") || 800);   // freno de gasto, por si acaso

async function desdeGoogle(q, cerca) {
  const clave = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!clave) return [];
  const hoy = new Date().toISOString().slice(0, 10);
  if (usoGoogle.dia !== hoy) usoGoogle = { dia: hoy, n: 0 };
  if (++usoGoogle.n > TOPE_GOOGLE_DIA) return [];
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST", signal: AbortSignal.timeout(ESPERA),
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": clave,
      "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.types" },
    body: JSON.stringify({
      textQuery: q, languageCode: "es", regionCode: "AR", pageSize: 6,
      locationRestriction: { rectangle: { low: { latitude: CAJA.sur, longitude: CAJA.oeste }, high: { latitude: CAJA.norte, longitude: CAJA.este } } },
    }),
  });
  if (!r.ok) throw new Error("google " + r.status);
  const d = await r.json();
  return (d.places || []).map((p, i) => {
    const t = p.primaryType || (p.types || [])[0] || "";
    const tipo = /street_address|premise/.test(t) ? "direccion" : t === "route" ? "calle" : t === "intersection" ? "esquina" : /locality|neighborhood/.test(t) ? "barrio" : "lugar";
    const dir = String(p.shortFormattedAddress || p.formattedAddress || "").replace(/, (San Miguel de |Provincia de )?Tucum[aá]n.*$/i, "").replace(/, A?\d{4}\w*.*$/, "");
    const nombre = (p.displayName && p.displayName.text) || dir;
    return { lat: p.location.latitude, lon: p.location.longitude, nombre, detalle: [TIPOS_G[t], nombre !== dir ? dir : ""].filter(Boolean).join(" · "),
      tipo, fuente: "google", base: 0.95 - i * 0.03 };
  });
}

// ---- Juntar, puntuar y ordenar ----
const cacheBusca = new Map();
export async function buscarLugares(qCruda, INDICE, cerca) {
  const q = normalizar(qCruda);
  if (q.length < 3) return { resultados: [] };
  prepararIndice(INDICE);
  const qc = corregir(q);
  const clave = sinTildes(qc);
  const hit = cacheBusca.get(clave);
  if (hit && Date.now() - hit.t < 30 * 60e3) return hit.r;

  const qw = palabras(qc), conAltura = /\b\d{2,5}\b/.test(q);
  const fuentes = await Promise.allSettled([desdeGoogle(q, cerca), desdeArcgis(qc), desdeOsm(qc)]);
  const todos = [...desdeParadas(qw)];
  const fallas = [];
  fuentes.forEach((f, i) => f.status === "fulfilled" ? todos.push(...f.value) : fallas.push(["google", "arcgis", "osm"][i]));

  // Puntaje: confianza de la fuente × cuánto se parece el nombre a lo que escribiste.
  for (const x of todos) {
    const c = Math.max(coincidencia(qw, x.nombre), coincidencia(qw, x.nombre + " " + x.detalle) * 0.9);
    x.puntos = x.base * (0.45 + 0.55 * c);
    if (conAltura && x.tipo === "direccion") x.puntos += 0.08;          // pediste una altura y esto la tiene
    if (conAltura && x.tipo === "calle") x.puntos -= 0.1;
    if (cerca) x.puntos += Math.max(0, 0.06 - metros(cerca, x) / 100000);  // un poco más arriba lo que está cerca tuyo
  }
  // Mismo lugar desde varias fuentes: se juntan y suman confianza.
  const juntos = [];
  for (const x of todos.filter((x) => dentro(x) && x.nombre).sort((a, b) => b.puntos - a.puntos)) {
    const igual = juntos.find((y) => metros(x, y) < (x.tipo === "calle" || y.tipo === "calle" ? 250 : 90) &&
      (coincidencia(palabras(x.nombre), y.nombre) >= 0.5 || coincidencia(palabras(y.nombre), x.nombre) >= 0.5));
    if (igual) {
      if (!igual.fuentes.includes(x.fuente)) { igual.fuentes.push(x.fuente); igual.puntos += 0.07; }
      if (!igual.detalle && x.detalle) igual.detalle = x.detalle;
      continue;
    }
    juntos.push({ ...x, fuentes: [x.fuente] });
  }
  const resultados = juntos.sort((a, b) => b.puntos - a.puntos).filter((x, i, a) => x.puntos >= 0.42 || i < 2 && x.puntos >= a[0].puntos - 0.25)
    .slice(0, 7).map((x) => ({ lat: +x.lat.toFixed(6), lon: +x.lon.toFixed(6), nombre: x.nombre, detalle: x.detalle || "", tipo: x.tipo,
      fuentes: x.fuentes, confianza: Math.min(1, +x.puntos.toFixed(2)) }));
  const r = { resultados, corregido: qc !== q ? qc : undefined, fallas: fallas.length ? fallas : undefined };
  if (fallas.length < 2) {
    cacheBusca.set(clave, { t: Date.now(), r });
    if (cacheBusca.size > 500) cacheBusca.clear();
  }
  return r;
}
export { normalizar, corregir, prepararIndice, coincidencia, palabras };
