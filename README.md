# saeta.v2

Versión de la app **Ya llega** adaptada a la identidad de SAETA (azul), para ver en tiempo real por dónde viene el colectivo en el Gran Salta.

Es una web estática (se instala en el celular como app): no necesita compilar nada.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `index.html` | Pantallas y estilos. El tema SAETA está al final del bloque `<style>` ("TEMA SAETA"). |
| `app.js` | Lógica: GPS, parada más cercana, recomendación de línea, mapa, avisos con voz y vibración. |
| `sw.js` | Guarda la app para que abra al instante (los datos en vivo nunca se guardan). |
| `manifest.webmanifest`, `icon-*.png`, `logo.png`, `logo-completo.png` | Nombre, colores, logo de SAETA e íconos para instalarla. |
| `android/` | App Android (APK) con la app web adentro. Se compila con `gradle assembleRelease`; la llave de firma no está en el repositorio. |
| `capturas/` | Capturas de las pantallas. |

Los datos en vivo salen del mismo servidor que usa Ya llega (función `saeta` en Supabase), que lee la información pública de posiciones de SAETA.

## Probar en la compu

```bash
python3 -m http.server 8000
```

Después abrir http://localhost:8000 (el GPS funciona en `localhost` o con HTTPS).

## Pendiente [COMPLETAR]

- **Logo oficial de SAETA:** se usa el logo que pasó el usuario (imagen de 225 px). Conviene pedirle a SAETA el archivo original en alta calidad y su permiso de uso antes de publicar la app.
- **Ocupación, tráfico y "optimización de tráfico":** la imagen de referencia los muestra, pero la información pública de SAETA no trae esos datos, así que la app no los muestra para no inventarlos. Se pueden agregar si SAETA comparte esa información.
