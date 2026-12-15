"use client";

import { fetchPushPublicKeyApi, subscribePushApi, unsubscribePushApi } from "@/lib/api";

/**
 * Notificaciones push (Web Push): el servidor las envía aunque FyDry esté cerrada, una sola vez a todos
 * los dispositivos del usuario. Aquí solo se suscribe o desuscribe este navegador.
 */
export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on";

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

/** Estado de push en este dispositivo. */
export async function getPushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  // En iPhone/iPad, Safari solo permite push si FyDry está agregada a la pantalla de inicio
  if (isIOS() && !isInstalled()) return "needs-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ? "on" : "off";
}

/** Pide permiso, suscribe este navegador y lo registra en FyDry. Lanza un Error con mensaje para el usuario. */
export async function enablePush(): Promise<void> {
  const state = await getPushState();
  if (state === "needs-install") {
    throw new Error("En iPhone, primero agrega FyDry a la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí.");
  }
  if (state === "unsupported") throw new Error("Este navegador no admite notificaciones push.");
  if (state === "denied") {
    throw new Error("Bloqueaste las notificaciones para FyDry. Actívalas en la configuración del navegador y vuelve a intentarlo.");
  }
  if ((await Notification.requestPermission()) !== "granted") throw new Error("No diste permiso para mostrar notificaciones.");

  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const key = await fetchPushPublicKeyApi();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
  }
  await subscribePushApi(sub.toJSON());
}

/** Quita la suscripción de este navegador (los demás dispositivos siguen recibiendo). */
export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await unsubscribePushApi(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe();
}

/**
 * Al abrir el panel: si este navegador ya está suscrito, se vuelve a registrar en FyDry
 * (el navegador puede renovar la suscripción, o la sesión puede ser de otra cuenta).
 */
export async function syncPushSubscription(): Promise<void> {
  if ((await getPushState()) !== "on") return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await subscribePushApi(sub.toJSON());
}
