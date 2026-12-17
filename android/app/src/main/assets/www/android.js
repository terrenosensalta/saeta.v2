// Puente con Android: voz (TextToSpeech) y pantalla encendida.
(function () {
  var A = window.SaetaAndroid;
  if (!A) return;
  function Utterance(text) { this.text = text || ""; this.lang = "es-AR"; this.rate = 1; this.voice = null; }
  var sintesis = {
    speak: function (u) { if (u && u.text && u.text.trim()) A.hablar(u.text, u.rate || 1); },
    cancel: function () { A.callar(); },
    getVoices: function () { return [{ lang: "es-AR", name: "Android" }]; }
  };
  // El WebView trae su propia síntesis (muda): la reemplazamos por la de Android.
  Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Utterance, configurable: true, writable: true });
  Object.defineProperty(window, "speechSynthesis", { value: sintesis, configurable: true, writable: true });
})();
