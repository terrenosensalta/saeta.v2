# Emblema fiel al logo oficial de SAETA (óvalo inclinado + aguja horizontal), redibujado en vector limpio.
import json, re
pal = open('marca/palabra.svgpart').read()   # wordmark oficial "SAETA" (trazado), en espacio 263 de ancho, alto ~42
def emblema(color, aguja=1.0):
    # espacio 263 x 132 (medidas tomadas del logo oficial)
    anillo = (f'<path fill="{color}" fill-rule="evenodd" d="M7,65a124,65 0 1,0 248,0a124,65 0 1,0 -248,0Z '
              f'M29,48a102,43 0 1,0 204,0a102,43 0 1,0 -204,0Z"/>')
    izq = f'<path fill="{color}" d="M48.5,47 L133.4,35.3 L133.4,58.7 Z"/>'
    der = (f'<path fill="{color}" fill-rule="evenodd" d="M133.4,35.3 L211,47 L133.4,58.7 Z '
           f'M136.6,39.1 L198.5,47 L136.6,54.9 Z"/>')
    return anillo + f'<g transform="translate(0,47) scale(1,{aguja}) translate(0,-47)">' + izq + der + '</g>'
def svg(w, h, cuerpo, vb=None):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb or f"0 0 {w} {h}"}">{cuerpo}</svg>'
FONDO = ('<defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1360c9"/>'
         '<stop offset=".55" stop-color="#0a45a0"/><stop offset="1" stop-color="#002a66"/></linearGradient>'
         '<radialGradient id="b" cx=".3" cy=".2" r=".8"><stop offset="0" stop-color="#4ea3ff" stop-opacity=".35"/>'
         '<stop offset="1" stop-color="#4ea3ff" stop-opacity="0"/></radialGradient>'
         '<filter id="s" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#001a45" flood-opacity=".35"/></filter></defs>')
def icono(escala=0.84, fondo=True):
    # lienzo 1024; emblema centrado
    w = 1024 * escala; k = w / 263; x = (1024 - w) / 2; y = 512 - 66 * k
    bg = FONDO + '<rect width="1024" height="1024" fill="url(#f)"/><rect width="1024" height="1024" fill="url(#b)"/>' if fondo else FONDO
    return svg(1024, 1024, bg + f'<g filter="url(#s)" transform="translate({x:.1f},{y:.1f}) scale({k:.4f})">{emblema("#fff", 1.5)}</g>')
def completo(color_marca, color_ya, fondo=False, lado=1024):
    # lockup: emblema + SAETA + "Ya llega"   (espacio 263 x 230)
    cuerpo = (f'<g>{emblema(color_marca)}</g><g fill="{color_marca}" transform="translate(0,138)">{pal}</g>'
              f'<text x="131.5" y="218" text-anchor="middle" font-family="Atkinson Hyperlegible Next" font-weight="800" font-size="34" fill="{color_ya}">Ya llega</text>')
    if not fondo:
        return svg(263, 230, cuerpo, "-12 -12 287 254")
    k = lado * 0.66 / 263; x = (lado - 263 * k) / 2; y = (lado - 230 * k) / 2
    return svg(lado, lado, FONDO + f'<rect width="{lado}" height="{lado}" fill="url(#f)"/><rect width="{lado}" height="{lado}" fill="url(#b)"/>'
               f'<g transform="translate({x:.1f},{y:.1f}) scale({k:.4f})">{cuerpo}</g>')
os = __import__('os'); os.makedirs('marca/v3', exist_ok=True)
w = lambda n, t: open('marca/v3/' + n, 'w').write(t)
w('icono.svg', icono())
w('frente.svg', icono(0.6, fondo=False))                         # Android: zona segura del ícono adaptable
w('blanco.svg', svg(263, 132, emblema('#fff'), "-4 -4 271 140"))   # franja de arriba
w('azul.svg', svg(263, 132, emblema('#003a88'), "-4 -4 271 140"))
w('completo-blanco.svg', completo('#fff', '#ffd23f'))
w('completo-azul.svg', completo('#003a88', '#0b4daa'))
w('tienda.svg', completo('#fff', '#ffd23f', fondo=True))
S = 'marca/v3/'; O = 'salida3/'; os.makedirs(O, exist_ok=True)
L = [[S+'icono.svg', O+'icon-512.png', 512, 0, 0], [S+'icono.svg', O+'icon-192.png', 192, 0, 0], [S+'icono.svg', O+'apple-touch-icon.png', 180, 0, 0],
     [S+'icono.svg', O+'logo.png', 128, 22, 1], [S+'tienda.svg', O+'logo-saeta-ya-llega.png', 1024, 0, 0],
     [S+'blanco.svg', O+'logo-blanco.png', 240, 0, 1], [S+'completo-blanco.svg', O+'logo-completo.png', 400, 0, 1],
     [S+'completo-azul.svg', O+'logo-completo-azul.png', 600, 0, 1]]
for d, t in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    L += [[S+'icono.svg', O+f'ic_launcher-{d}.png', t, 22, 1], [S+'icono.svg', O+f'ic_launcher_round-{d}.png', t, 50, 1],
          [S+'frente.svg', O+f'ic_launcher_foreground-{d}.png', int(t * 2.25), 0, 1]]
json.dump(L, open('marca/lista.json', 'w'))
