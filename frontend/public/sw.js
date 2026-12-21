// Service Worker para FyDry — la app abre sin conexión y recibe notificaciones push en PC y teléfono
// ponytail: subir este número cuando cambie el diseño, para que todos los teléfonos descarten la copia
// sin conexión vieja en su próxima visita con internet. Si se vuelve tedioso, generarlo en cada build.
const CACHE_NAME = "fydry-shell-v3";
// Páginas que deben abrir sin internet aunque no se hayan visitado en esta sesión
const SHELL = ["/dashboard", "/login", "/manifest.json", "/logo_vino.png", "/logo_negro.png"];
// Sin respuesta en este tiempo (señal débil), se usa la copia guardada si existe
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // Si alguna falla no se bloquea la instalación: se guardan al visitarlas
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: "reload" }))))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// La página avisa qué archivos ya cargó antes de que este worker la controlara, para guardarlos también
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "cache-urls" && Array.isArray(data.urls)) {
    const sameOrigin = data.urls.filter((url) => new URL(url, self.location.origin).origin === self.location.origin);
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) =>
        Promise.allSettled(sameOrigin.map((url) => cache.match(url).then((hit) => hit || cache.add(url))))
      )
    );
  } else if (data.type === "clear-cache") {
    event.waitUntil(caches.delete(CACHE_NAME));
  }
});

// Solo la propia app (HTML, JS, CSS, íconos) de este mismo dominio. Los datos del backend van a otro
// dominio y nunca pasan por aquí: se guardan aparte, por usuario, y se borran al cerrar sesión.
// ponytail: siempre red primero (en línea todo queda igual que antes, también en desarrollo); si
// la carga en línea se vuelve lenta, servir /_next/static desde caché primero (sus nombres llevan hash).
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.includes("webpack-hmr")) return;
  event.respondWith(networkFirst(event, req));
});

async function networkFirst(event, req) {
  const cache = await caches.open(CACHE_NAME);
  const network = fetch(req).then((res) => {
    if (res.ok && res.type === "basic") event.waitUntil(cache.put(req, res.clone()));
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
    // Red lenta: copia guardada si la hay; si no, se sigue esperando a la red
    return (await cache.match(req)) || (await network);
  } catch {
    const nav = req.mode === "navigate";
    const hit = (await cache.match(req, { ignoreSearch: nav })) || (nav ? await cache.match("/dashboard") : undefined);
    if (hit) return hit;
    throw new Error("Sin conexión y sin copia guardada");
  }
}

// Escuchar eventos push en segundo plano con la web cerrada
self.addEventListener("push", (event) => {
  let data = {
    title: "FyDry — Alerta Financiera",
    body: "Tienes un nuevo movimiento o alerta pendiente de revisar.",
    icon: "/logo_negro.png",
    badge: "/logo_negro.png",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch {
      data.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon || "/logo_negro.png",
      badge: data.badge || "/logo_negro.png",
      vibrate: [200, 100, 200],
      tag: data.tag || `fydry-alert-${Date.now()}`,
      data: { url: data.url || "/dashboard" },
    })
  );
});

// Al tocar la notificación: si FyDry ya está abierta se enfoca esa pestaña; si no, se abre el panel
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const urlToOpen = new URL((event.notification.data && event.notification.data.url) || "/dashboard", self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(urlToOpen);
      }
    })
  );
});
