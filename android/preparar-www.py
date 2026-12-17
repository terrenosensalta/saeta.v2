"""Copia la app web (carpeta de arriba) dentro de la APK, adaptada para Android:
mapa y letra incluidos (sin depender de internet para eso), puente de voz y sin service worker.
Uso: python3 preparar-www.py"""
import os, shutil, re

AQUI = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(AQUI)
WWW = os.path.join(AQUI, "app", "src", "main", "assets", "www")

ARCHIVOS = ["index.html", "app.js", "manifest.webmanifest", "logo.png", "logo-blanco.png",
            "logo-completo.png", "icon-192.png", "icon-512.png"]

def cambiar(texto, viejo, nuevo):
    if texto.count(viejo) != 1:
        raise SystemExit(f"No encontré exactamente una vez: {viejo[:60]}")
    return texto.replace(viejo, nuevo)

for f in ARCHIVOS:
    shutil.copy(os.path.join(WEB, f), os.path.join(WWW, f))
shutil.copy(os.path.join(AQUI, "android.js"), os.path.join(WWW, "android.js"))
shutil.copy(os.path.join(AQUI, "fuentes", "atkinson.woff2"), os.path.join(WWW, "atkinson.woff2"))
with open(os.path.join(WWW, "fuente.css"), "w") as f:
    f.write('@font-face{font-family:"Atkinson Hyperlegible Next";font-style:normal;font-weight:200 800;'
            'font-display:swap;src:url(atkinson.woff2) format("woff2")}\n')

p = os.path.join(WWW, "index.html"); s = open(p, encoding="utf-8").read()
s = cambiar(s, "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "leaflet/leaflet.css")
s = cambiar(s, "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "leaflet/leaflet.js")
s = re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com/[^"]*">', '<link rel="stylesheet" href="fuente.css">', s)
s = cambiar(s, '<script src="app.js" defer></script>', '<script src="android.js"></script>\n<script src="app.js" defer></script>')
open(p, "w", encoding="utf-8").write(s)

p = os.path.join(WWW, "app.js"); s = open(p, encoding="utf-8").read()
s = cambiar(s, 'if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});',
            "// En la APK no se usa el service worker.")
open(p, "w", encoding="utf-8").write(s)
print("Listo:", WWW)
