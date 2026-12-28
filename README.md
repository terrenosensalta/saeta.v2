# SAETA V2 · Web y iOS

🌐 **Abrir la app web en GitHub Pages:** [https://terrenosensalta.github.io/saeta.v2/](https://terrenosensalta.github.io/saeta.v2/)  
🪞 **Espejo en Hugging Face Space:** [floresalejandroar/saeta-v2](https://huggingface.co/spaces/floresalejandroar/saeta-v2)

Versión web (publicada en GitHub Pages) y app para iPhone e iPad (iOS 15+) de **SAETA V2**, clonadas desde el Space [`floresalejandroar/saeta-v2`](https://huggingface.co/spaces/floresalejandroar/saeta-v2).

## Estructura del repositorio

- `web/` — Copia exacta del Space de Hugging Face (`index.html`, `app.js`, `barrios.json`, `sw.js`, íconos y logos), publicada en [GitHub Pages](https://terrenosensalta.github.io/saeta.v2/).
- `.github/workflows/deploy-pages.yml` — Publica automáticamente `web/` en GitHub Pages cada vez que cambia `main`.
- `ios/` — App nativa en Swift (`WKWebView` + XcodeGen) que abre [`https://floresalejandroar-saeta-v2.static.hf.space`](https://floresalejandroar-saeta-v2.static.hf.space) y suma integración nativa con iOS:
  - **Notificaciones del sistema** (`UNUserNotificationCenter`, prioridad *time-sensitive* en iOS 15+, sincronizadas con los ajustes del iPhone).
  - **Vibración** para los avisos de llegada (`navigator.vibrate`).
  - **Pantalla siempre encendida** mientras esperás el colectivo (`navigator.wakeLock`).
  - **Audio/voz en primer plano** (`AVAudioSession` en modo `.playback`/`.spokenAudio`) para que `speechSynthesis` funcione incluso con el interruptor de silencio activado.
  - **GPS y brújula** (`NSLocationWhenInUseUsageDescription` y `NSMotionUsageDescription`) para la parada más cercana y la guía a pie.
  - **Enlaces externos** (WhatsApp, Google Maps, `tel:`) abiertos en la app correspondiente.
  - **Pull-to-refresh** y pantalla de reintento si no hay conexión.
- `.github/workflows/build-ipa.yml` — Workflow en `macos-15` que genera la IPA sin firmar usando XcodeGen y `xcodebuild`.

> Como la app carga la versión web en vivo sobre HTTPS, los enlaces compartidos por WhatsApp funcionan en cualquier celular y las actualizaciones del Space llegan sin reinstalar la IPA.

## Cómo generar la IPA gratis (GitHub Actions)

1. El workflow **Build iOS IPA (SAETA V2)** compila automáticamente en una Mac (`macos-15`) cuando hay cambios en `ios/` o en el propio workflow.
2. También podés ejecutarlo manualmente desde la pestaña **Actions**.
3. Al terminar:
   - En **pull requests** o ejecuciones de prueba, la IPA queda disponible como **artefacto** (`saeta-v2-ipa`).
   - En **`main`** o ejecución manual, además se publica en **Releases** como **`SaetaV2-sin-firmar.ipa`**.

## Cómo instalar la IPA en el iPhone

La IPA sale **sin firmar** (no requiere cuenta paga de Apple Developer):

- **AltStore** (Windows / Mac): firma la IPA con tu Apple ID gratis y la renueva automáticamente cada 7 días mientras estés en la misma red Wi-Fi.
- **Sideloadly** (Windows / Mac): firma e instala la IPA con tu Apple ID gratis (dura 7 días; luego se reinstala).
- **TrollStore**, si tu versión de iOS es compatible: queda instalada sin vencimiento.

## Compilar en una Mac con Xcode

```bash
brew install xcodegen
cd ios
xcodegen generate
open SaetaV2.xcodeproj
```

Para firmar con tu Apple ID desde Xcode, seleccioná el target `SaetaV2` → **Signing & Capabilities** y elegí tu **Team**.