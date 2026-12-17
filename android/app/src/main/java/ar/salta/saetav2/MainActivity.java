package ar.salta.saetav2;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import java.util.Locale;

public class MainActivity extends Activity {
  private static final String INICIO = "https://appassets.androidplatform.net/assets/www/index.html";
  private static final int PEDIDO_UBICACION = 1;
  private WebView web;
  private TextToSpeech voz;
  private boolean vozLista = false;
  private GeolocationPermissions.Callback gpsCallback;
  private String gpsOrigen;

  @Override
  protected void onCreate(Bundle estado) {
    super.onCreate(estado);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    voz = new TextToSpeech(this, s -> {
      if (s == TextToSpeech.SUCCESS) {
        int r = voz.setLanguage(new Locale("es", "AR"));
        if (r < 0) voz.setLanguage(new Locale("es"));
        vozLista = true;
      }
    });

    final WebViewAssetLoader cargador = new WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
        .build();

    web = new WebView(this);
    setContentView(web);
    WebSettings w = web.getSettings();
    w.setJavaScriptEnabled(true);
    w.setDomStorageEnabled(true);
    w.setGeolocationEnabled(true);
    w.setMediaPlaybackRequiresUserGesture(false);
    w.setAllowFileAccess(false);
    w.setAllowContentAccess(false);
    w.setSupportMultipleWindows(false);
    web.addJavascriptInterface(new Puente(), "SaetaAndroid");

    web.setWebViewClient(new WebViewClient() {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
        return cargador.shouldInterceptRequest(req.getUrl());
      }
      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
        Uri u = req.getUrl();
        if ("appassets.androidplatform.net".equals(u.getHost())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { }
        return true;
      }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public void onGeolocationPermissionsShowPrompt(String origen, GeolocationPermissions.Callback cb) {
        if (tieneUbicacion()) { cb.invoke(origen, true, false); return; }
        gpsOrigen = origen;
        gpsCallback = cb;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION}, PEDIDO_UBICACION);
      }
    });

    if (estado != null) web.restoreState(estado); else web.loadUrl(INICIO);
  }

  private boolean tieneUbicacion() {
    return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
  }

  @Override
  public void onRequestPermissionsResult(int codigo, String[] permisos, int[] resultados) {
    if (codigo == PEDIDO_UBICACION && gpsCallback != null) {
      gpsCallback.invoke(gpsOrigen, tieneUbicacion(), false);
      gpsCallback = null;
    }
  }

  @Override
  protected void onSaveInstanceState(Bundle salida) {
    super.onSaveInstanceState(salida);
    web.saveState(salida);
  }

  @Override
  public void onBackPressed() {
    web.evaluateJavascript(
        "(function(){var v=document.getElementById('velo');if(v&&!v.classList.contains('oculto')){v.click();return 1}" +
        "var l=document.getElementById('vistaLineas'),c=document.getElementById('btnCerrarLineas');" +
        "if(l&&!l.classList.contains('oculto')&&c&&!c.classList.contains('oculto')){c.click();return 1}return 0})()",
        r -> { if (!"1".equals(r)) MainActivity.super.onBackPressed(); });
  }

  @Override
  protected void onDestroy() {
    if (voz != null) voz.shutdown();
    if (web != null) web.destroy();
    super.onDestroy();
  }

  private class Puente {
    @JavascriptInterface
    public void hablar(String texto, float velocidad) {
      if (!vozLista || texto == null) return;
      voz.setSpeechRate(Math.max(0.5f, Math.min(1.5f, velocidad)));
      voz.speak(texto, TextToSpeech.QUEUE_FLUSH, null, "saeta");
    }
    @JavascriptInterface
    public void callar() {
      if (vozLista) voz.stop();
    }
  }
}
