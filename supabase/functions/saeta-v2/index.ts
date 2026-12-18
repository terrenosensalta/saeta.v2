// SAETA v2: recomendación de líneas (con opción de caminar más) y buscador de lugares. Solo lectura.
// Usa el índice de paradas que ya mantiene la función "saeta" (tabla indice_saeta).
import { recomendar } from "./reco.js";
import { buscarLugares } from "./buscar.js";

const BASE = "https://salta.miredbus.com.ar/rest/";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };
const JSONH = { ...CORS, "Content-Type": "application/json" };
const URL_DB = Deno.env.get("SUPABASE_URL") + "/rest/v1/";
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const DBH = { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" };

const cache = new Map<string, { t: number; body: string }>();
async function traer(path: string): Promise<string> {
  const hit = cache.get(path), now = Date.now();
  if (hit && now - hit.t < 5000) return hit.body;
  const r = await fetch(BASE + path, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 10; Mobile)", Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("upstream " + r.status);
  const body = await r.text();
  cache.set(path, { t: now, body });
  if (cache.size > 200) cache.clear();
  return body;
}

let indice: { t: number; datos: any[] } | null = null;
async function obtenerIndice(): Promise<any[]> {
  if (indice && Date.now() - indice.t < 3600e3) return indice.datos;
  const r = await fetch(URL_DB + "indice_saeta?id=eq.1&select=datos", { headers: DBH, signal: AbortSignal.timeout(8000) });
  const fila = r.ok ? (await r.json())[0] : null;
  if (!fila) {
    // Sin índice guardado: lo arma la función "saeta" con una consulta cualquiera.
    await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/saeta?p=recomendar&o=-24.7890,-65.4104&d=-24.7300,-65.4100").catch(() => {});
    throw new Error("sin índice");
  }
  indice = { t: Date.now(), datos: fila.datos };
  return indice.datos;
}
function punto(s: string | null) {
  const [lat, lon] = (s || "").split(",").map(Number);
  if (!(lat > -25.1 && lat < -24.5 && lon > -65.75 && lon < -65.1)) return null;
  return { lat, lon };
}
// Registro anónimo (igual que en "saeta"): zona redondeada a ~500 m y hora a 15 minutos.
const zona = (x: number) => Math.round(x / 0.005) * 0.005;
let tope = { min: 0, n: 0 };
function registrar(o: any, d: any, r: any) {
  if (!KEY) return;
  const min = Math.floor(Date.now() / 60e3);
  if (tope.min !== min) tope = { min, n: 0 };
  if (++tope.n > 120) return;
  const q = 15 * 60e3, mejor = r && r.opciones && r.opciones[0];
  const fila = {
    cuando: new Date(Math.floor(Date.now() / q) * q).toISOString(),
    o_lat: zona(o.lat), o_lon: zona(o.lon), d_lat: zona(d.lat), d_lon: zona(d.lon),
    linea_mejor: mejor ? String(mejor.desc || mejor.cod).slice(0, 60) : null,
    espera_min: mejor && mejor.esperaMin != null ? Math.min(999, mejor.esperaMin) : null,
    total_min: mejor ? Math.min(999, mejor.totalMin) : null,
    en_vivo: !!(r && r.enVivo), n_opciones: r && r.opciones ? r.opciones.length : 0,
  };
  const p = fetch(URL_DB + "consultas", { method: "POST", headers: { ...DBH, Prefer: "return=minimal" }, body: JSON.stringify(fila) }).catch(() => {});
  try { (globalThis as any).EdgeRuntime?.waitUntil(p); } catch (_e) { /* nada */ }
}

const recoCache = new Map<string, { t: number; body: string }>();
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405, headers: CORS });
  const url = new URL(req.url);
  if (url.searchParams.get("p") === "buscar") {
    const cerca = punto(url.searchParams.get("c"));
    const ind = await obtenerIndice().catch(() => []);
    try {
      const r = await buscarLugares(url.searchParams.get("q") ?? "", ind, cerca);
      return new Response(JSON.stringify(r), { headers: JSONH });
    } catch (_e) {
      return new Response(JSON.stringify({ error: "sin conexión con el buscador" }), { status: 504, headers: JSONH });
    }
  }
  if (url.searchParams.get("p") !== "recomendar") return new Response(JSON.stringify({ error: "ruta no permitida" }), { status: 400, headers: JSONH });
  const o = punto(url.searchParams.get("o")), d = punto(url.searchParams.get("d"));
  if (!o || !d) return new Response(JSON.stringify({ error: "faltan origen o destino" }), { status: 400, headers: JSONH });
  const lejos = url.searchParams.get("c") === "1", nueva = url.searchParams.get("n") === "1";
  const clave = [o.lat, o.lon, d.lat, d.lon].map((x) => x.toFixed(3)).join(",") + (lejos ? ",c" : "");
  const hit = recoCache.get(clave);
  if (hit && Date.now() - hit.t < 20000) {
    if (nueva) { try { registrar(o, d, JSON.parse(hit.body)); } catch (_e) { /* nada */ } }
    return new Response(hit.body, { headers: JSONH });
  }
  try {
    const r = await recomendar(o, d, traer, await obtenerIndice(), lejos);
    if (nueva) registrar(o, d, r);
    const body = JSON.stringify(r);
    recoCache.set(clave, { t: Date.now(), body });
    if (recoCache.size > 300) recoCache.clear();
    return new Response(body, { headers: JSONH });
  } catch (_e) {
    return new Response(JSON.stringify({ error: "sin conexión con SAETA" }), { status: 504, headers: JSONH });
  }
});
