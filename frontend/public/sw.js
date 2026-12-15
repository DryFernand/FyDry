// Service Worker para FyDry — Notificaciones Push en PC y Teléfono Móvil
const CACHE_NAME = "fydry-cache-v1";

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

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
