// Ya llega Tucumán: puente de solo lectura a la API pública de MiRedBus Tucumán, con CORS.
// Rutas: gruposLineas, rutaLinea/{cod}, posicionesBuses/{cod}, buscar&q=..., recomendar&o=lat,lon&d=lat,lon[&c=1].
// El índice de paradas de todas las líneas se guarda en la tabla indice_saeta, fila id=2.
import { recomendar, armarIndice } from "./reco.js";
import { buscarLugares } from "./buscar.js";

const BASE = "https://tucuman.miredbus.com.ar/rest/";
const FILA = 2;
const ALLOWED = [
  { re: /^gruposLineas$/, ttl: 3600 },
  { re: /^rutaLinea\/[A-Za-z0-9_-]{1,12}$/, ttl: 3600 },
  { re: /^posicionesBuses\/[A-Za-z0-9_-]{1,12}$/, ttl: 5 },
];
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };
const JSONH = { ...CORS, "Content-Type": "application/json" };
const DB = Deno.env.get("SUPABASE_URL") + "/rest/v1/indice_saeta";
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const DBH = { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" };
const DIA = 24 * 3600e3;

const cache = new Map<string, { t: number; body: string }>();
async function traer(path: string, ttl = ttlDe(path)): Promise<string> {
  const hit = cache.get(path), now = Date.now();
  if (hit && now - hit.t < ttl * 1000) return hit.body;
  const r = await fetch(BASE + path, {
    headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 10; Mobile)", Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("upstream " + r.status);
  const body = await r.text();
  cache.set(path, { t: now, body });
  if (cache.size > 400) cache.clear();
  return body;
}
function ttlDe(path: string) { return (ALLOWED.find((r) => r.re.test(path)) || { ttl: 5 }).ttl; }

// Índice: en memoria, en la base o armado de cero (se renueva una vez por día).
let indice: { t: number; datos: any[] } | null = null, armando: Promise<any[]> | null = null, ultimoIntento = 0;
function rearmar(): Promise<any[]> {
  armando ??= (async () => {
    try {
      const datos = await armarIndice((p: string) => traer(p));
      if (!datos.length) throw new Error("índice vacío");
      indice = { t: Date.now(), datos };
      if (KEY) await fetch(DB, { method: "POST", headers: { ...DBH, Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({ id: FILA, datos, actualizado: new Date().toISOString() }) }).catch(() => {});
      return datos;
    } finally { armando = null; }
  })();
  return armando;
}
async function obtenerIndice(): Promise<any[]> {
  if (indice && Date.now() - indice.t < DIA) return indice.datos;
  if (!indice && KEY) {
    try {
      const r = await fetch(DB + `?id=eq.${FILA}&select=datos,actualizado`, { headers: DBH, signal: AbortSignal.timeout(5000) });
      const fila = r.ok ? (await r.json())[0] : null;
      if (fila) indice = { t: Date.parse(fila.actualizado), datos: fila.datos };
    } catch (_e) { /* se arma de cero */ }
  }
  if (indice) {
    if (Date.now() - indice.t >= DIA && Date.now() - ultimoIntento > 1800e3) { ultimoIntento = Date.now(); rearmar().catch(() => {}); }
    return indice.datos;
  }
  return rearmar();
}

// Solo puntos dentro de la provincia de Tucumán (hay líneas rurales que llegan lejos).
function punto(s: string | null) {
  const [lat, lon] = (s || "").split(",").map(Number);
  if (!(lat > -28.1 && lat < -26.0 && lon > -66.3 && lon < -64.4)) return null;
  return { lat, lon };
}

const recoCache = new Map<string, { t: number; body: string }>();
async function recomendarResp(url: URL): Promise<Response> {
  const o = punto(url.searchParams.get("o")), d = punto(url.searchParams.get("d"));
  if (!o || !d) return new Response(JSON.stringify({ error: "faltan origen o destino" }), { status: 400, headers: JSONH });
  const lejos = url.searchParams.get("c") === "1";
  const clave = [o.lat, o.lon, d.lat, d.lon].map((x) => x.toFixed(3)).join(",") + (lejos ? ",c" : "");
  const hit = recoCache.get(clave);
  if (hit && Date.now() - hit.t < 20000) return new Response(hit.body, { headers: JSONH });
  try {
    const r = await recomendar(o, d, (p: string) => traer(p), await obtenerIndice(), lejos);
    const body = JSON.stringify(r);
    recoCache.set(clave, { t: Date.now(), body });
    if (recoCache.size > 300) recoCache.clear();
    return new Response(body, { headers: JSONH });
  } catch (_e) {
    return new Response(JSON.stringify({ error: "sin conexión con MiRedBus" }), { status: 504, headers: JSONH });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405, headers: CORS });
  const url = new URL(req.url);
  const path = (url.searchParams.get("p") ?? "").replace(/^\/+/, "");
  if (path === "recomendar") return recomendarResp(url);
  if (path === "buscar") {
    const ind = await obtenerIndice().catch(() => []);
    try {
      const r = await buscarLugares(url.searchParams.get("q") ?? "", ind, punto(url.searchParams.get("c")));
      return new Response(JSON.stringify(r), { headers: JSONH });
    } catch (_e) {
      return new Response(JSON.stringify({ error: "sin conexión con el buscador" }), { status: 504, headers: JSONH });
    }
  }
  const rule = ALLOWED.find((r) => r.re.test(path));
  if (!rule) return new Response(JSON.stringify({ error: "ruta no permitida" }), { status: 400, headers: JSONH });
  try {
    const body = await traer(path, rule.ttl);
    return new Response(body, { headers: { ...JSONH, "Cache-Control": `public, max-age=${rule.ttl}` } });
  } catch (_e) {
    return new Response(JSON.stringify({ error: "sin conexión con MiRedBus" }), { status: 502, headers: JSONH });
  }
});
