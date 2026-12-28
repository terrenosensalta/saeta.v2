import AudioToolbox
import UIKit
import UserNotifications
import WebKit

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var delegate: WKScriptMessageHandler?

    init(delegate: WKScriptMessageHandler) {
        self.delegate = delegate
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        delegate?.userContentController(userContentController, didReceive: message)
    }
}

final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let direccion = URL(string: "https://floresalejandroar-saeta-v2.static.hf.space")!
    private let azulSaeta = UIColor(red: 0x00 / 255.0, green: 0x3A / 255.0, blue: 0x88 / 255.0, alpha: 1.0)
    private let fondoError = UIColor(red: 0xF6 / 255.0, green: 0xF5 / 255.0, blue: 0xF0 / 255.0, alpha: 1.0)
    private let tinta = UIColor(red: 0x14 / 255.0, green: 0x15 / 255.0, blue: 0x18 / 255.0, alpha: 1.0)
    private let grisTexto = UIColor(red: 0x4E / 255.0, green: 0x53 / 255.0, blue: 0x5C / 255.0, alpha: 1.0)

    private var webView: WKWebView!
    private let errorView = UIView()
    private var mostrandoError = false
    private var vibracionToken = UUID()
    private var wakeLockActivo = false

    override var preferredStatusBarStyle: UIStatusBarStyle {
        mostrandoError ? .darkContent : .lightContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = azulSaeta

        let controller = WKUserContentController()
        let script = WKUserScript(
            source: Self.puente(permiso: Self.permisoGuardado()),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        controller.addUserScript(script)
        controller.add(WeakScriptMessageHandler(delegate: self), name: "saeta")

        let config = WKWebViewConfiguration()
        config.userContentController = controller
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = azulSaeta
        webView.scrollView.backgroundColor = azulSaeta
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.translatesAutoresizingMaskIntoConstraints = false

        let refresh = UIRefreshControl()
        refresh.tintColor = .white
        refresh.addTarget(self, action: #selector(recargar(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        configurarPantallaError()

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(alVolverPrimerPlano),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(alIrFondo),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )

        sincronizarPermisoAvisos()
        cargar()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "saeta")
    }

    private func configurarPantallaError() {
        errorView.backgroundColor = fondoError
        errorView.translatesAutoresizingMaskIntoConstraints = false
        errorView.isHidden = true

        let titulo = UILabel()
        titulo.text = "No hay conexión"
        titulo.font = .systemFont(ofSize: 28, weight: .heavy)
        titulo.textColor = tinta
        titulo.textAlignment = .center
        titulo.numberOfLines = 0

        let detalle = UILabel()
        detalle.text = "Revisá tu señal o Wi-Fi y probá de nuevo para ver dónde viene tu colectivo SAETA."
        detalle.font = .systemFont(ofSize: 19, weight: .medium)
        detalle.textColor = grisTexto
        detalle.textAlignment = .center
        detalle.numberOfLines = 0

        var btnConfig = UIButton.Configuration.filled()
        btnConfig.title = "Reintentar"
        btnConfig.baseBackgroundColor = azulSaeta
        btnConfig.baseForegroundColor = .white
        btnConfig.cornerStyle = .large
        btnConfig.contentInsets = NSDirectionalEdgeInsets(top: 16, leading: 32, bottom: 16, trailing: 32)
        btnConfig.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var outgoing = incoming
            outgoing.font = .systemFont(ofSize: 22, weight: .bold)
            return outgoing
        }
        let reintentar = UIButton(configuration: btnConfig)
        reintentar.addTarget(self, action: #selector(cargar), for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [titulo, detalle, reintentar])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 18
        stack.translatesAutoresizingMaskIntoConstraints = false

        errorView.addSubview(stack)
        view.addSubview(errorView)

        NSLayoutConstraint.activate([
            errorView.topAnchor.constraint(equalTo: view.topAnchor),
            errorView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            errorView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            errorView.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            stack.centerXAnchor.constraint(equalTo: errorView.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: errorView.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: errorView.safeAreaLayoutGuide.leadingAnchor, constant: 28),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: errorView.safeAreaLayoutGuide.trailingAnchor, constant: -28),
        ])
    }

    @objc private func cargar() {
        mostrarError(false)
        webView.load(URLRequest(url: direccion, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30))
    }

    @objc private func recargar(_ control: UIRefreshControl) {
        if webView.url == nil || webView.url?.absoluteString == "about:blank" {
            cargar()
        } else {
            webView.reload()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) {
            control.endRefreshing()
        }
    }

    @objc private func alVolverPrimerPlano() {
        sincronizarPermisoAvisos()
        if wakeLockActivo {
            UIApplication.shared.isIdleTimerDisabled = true
        }
    }

    @objc private func alIrFondo() {
        UIApplication.shared.isIdleTimerDisabled = false
    }

    private func mostrarError(_ mostrar: Bool) {
        mostrandoError = mostrar
        errorView.isHidden = !mostrar
        setNeedsStatusBarAppearanceUpdate()
    }

    private func sincronizarPermisoAvisos() {
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            let estado: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                estado = "granted"
            case .denied:
                estado = "denied"
            default:
                estado = "default"
            }
            UserDefaults.standard.set(estado, forKey: "permisoAvisos")
            DispatchQueue.main.async {
                self?.webView?.evaluateJavaScript("window.__saetaPermiso && window.__saetaPermiso('\(estado)')")
            }
        }
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        mostrarError(false)
        sincronizarPermisoAvisos()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        if webView.url == nil || webView.url?.absoluteString == "about:blank" || webView.url?.host == direccion.host {
            mostrarError(true)
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
    }

    func webView(_ webView: WKWebView,
                 decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else {
            return decisionHandler(.allow)
        }
        let esPropia = url.host == direccion.host || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data"
        if action.targetFrame?.isMainFrame == false || esPropia {
            return decisionHandler(.allow)
        }
        if let scheme = url.scheme?.lowercased(), ["http", "https", "tel", "maps", "mailto", "whatsapp"].contains(scheme) {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    // MARK: WKUIDelegate

    func webView(_ webView: WKWebView,
                 createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            UIApplication.shared.open(url)
        }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    func webView(_ webView: WKWebView,
                 runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        let alerta = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alerta.addAction(UIAlertAction(title: "Listo", style: .default) { _ in completionHandler() })
        present(alerta, animated: true)
    }

    func webView(_ webView: WKWebView,
                 runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let alerta = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alerta.addAction(UIAlertAction(title: "No", style: .cancel) { _ in completionHandler(false) })
        alerta.addAction(UIAlertAction(title: "Sí", style: .default) { _ in completionHandler(true) })
        present(alerta, animated: true)
    }

    func webView(_ webView: WKWebView,
                 runJavaScriptTextInputPanelWithMessage message: String,
                 defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let alerta = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alerta.addTextField { field in
            field.text = defaultText
        }
        alerta.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(nil) })
        alerta.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in
            completionHandler(alerta.textFields?.first?.text)
        })
        present(alerta, animated: true)
    }

    // MARK: Puente nativo JS <-> Swift

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == direccion.host,
              let datos = message.body as? [String: Any],
              let tipo = datos["tipo"] as? String else {
            return
        }

        switch tipo {
        case "permiso":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] ok, _ in
                let estado = ok ? "granted" : "denied"
                UserDefaults.standard.set(estado, forKey: "permisoAvisos")
                DispatchQueue.main.async {
                    self?.webView?.evaluateJavaScript("window.__saetaPermiso && window.__saetaPermiso('\(estado)')")
                }
            }

        case "avisar":
            let contenido = UNMutableNotificationContent()
            contenido.title = datos["titulo"] as? String ?? "SAETA"
            contenido.body = datos["texto"] as? String ?? ""
            contenido.sound = .default
            contenido.interruptionLevel = .timeSensitive
            let pedido = UNNotificationRequest(
                identifier: "saeta-\(UUID().uuidString)",
                content: contenido,
                trigger: nil
            )
            UNUserNotificationCenter.current().add(pedido)

        case "vibrar":
            let veces = max(1, min(5, datos["veces"] as? Int ?? 1))
            vibrar(veces: veces)

        case "pantalla":
            let encendida = (datos["encendida"] as? Bool) ?? false
            wakeLockActivo = encendida
            UIApplication.shared.isIdleTimerDisabled = encendida

        default:
            break
        }
    }

    private func vibrar(veces: Int) {
        let token = UUID()
        vibracionToken = token
        for i in 0..<veces {
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(i * 650)) { [weak self] in
                guard self?.vibracionToken == token else { return }
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            }
        }
    }

    private static func permisoGuardado() -> String {
        UserDefaults.standard.string(forKey: "permisoAvisos") ?? "default"
    }

    /// Conecta Notification, ServiceWorkerRegistration.showNotification, navigator.vibrate y wakeLock con iOS nativo.
    private static func puente(permiso: String) -> String {
        """
        (function () {
          if (window.__esAppIOS) return;
          var nativo = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.saeta;
          if (!nativo) return;
          var enviar = function (m) { try { nativo.postMessage(m); } catch (e) {} };
          var espera = [];

          function Aviso(titulo, op) {
            enviar({ tipo: "avisar", titulo: String(titulo || "SAETA"), texto: (op && op.body) || "" });
          }
          Aviso.permission = "\(permiso)";
          Aviso.requestPermission = function (cb) {
            return new Promise(function (resolve) {
              if (Aviso.permission !== "default") {
                if (cb) cb(Aviso.permission);
                return resolve(Aviso.permission);
              }
              espera.push(function (p) { if (cb) cb(p); resolve(p); });
              enviar({ tipo: "permiso" });
            });
          };
          window.__saetaPermiso = function (p) {
            Aviso.permission = p;
            espera.splice(0).forEach(function (fn) { fn(p); });
          };
          try {
            Object.defineProperty(window, "Notification", { value: Aviso, configurable: true, writable: true });
          } catch (e) {
            window.Notification = Aviso;
          }
          if (window.ServiceWorkerRegistration && ServiceWorkerRegistration.prototype) {
            ServiceWorkerRegistration.prototype.showNotification = function (t, op) {
              Aviso(t, op);
              return Promise.resolve();
            };
          }

          navigator.vibrate = function (p) {
            var n = Array.isArray(p) ? Math.ceil(p.length / 2) : (Number(p) > 0 ? 1 : 0);
            if (n > 0) enviar({ tipo: "vibrar", veces: n });
            return true;
          };

          var lock = {
            request: function () {
              enviar({ tipo: "pantalla", encendida: true });
              return Promise.resolve({
                released: false,
                type: "screen",
                release: function () {
                  enviar({ tipo: "pantalla", encendida: false });
                  return Promise.resolve();
                },
                addEventListener: function () {},
                removeEventListener: function () {}
              });
            }
          };
          try {
            Object.defineProperty(navigator, "wakeLock", { value: lock, configurable: true });
          } catch (e) {}

          window.__esAppIOS = true;
        })();
        """
    }
}
