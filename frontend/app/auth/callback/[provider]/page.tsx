"use client";

import { useEffect, useState, use } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { apiGoogleAuth, apiGitHubAuth } from "@/lib/auth";
import { connectEmailSyncApi } from "@/lib/api";
import { GMAIL_STATE } from "@/lib/oauth";

interface CallbackProps {
  params: Promise<{
    provider: string;
  }>;
}

const ALLOWED_RETURN_ORIGINS = new Set([
  "https://fydry.vercel.app",
  "https://fydry-dary.vercel.app",
  "https://fydry-task.vercel.app",
  "https://fydry-task-dary.vercel.app",
  "http://localhost:3000",
  "http://localhost:3001",
]);

const ALLOWED_REDIRECT_URIS = new Set([
  "https://fydry.vercel.app/auth/callback/google",
  "https://fydry-dary.vercel.app/auth/callback/google",
  "https://fydry-task.vercel.app/auth/callback/google",
  "https://fydry-task-dary.vercel.app/auth/callback/google",
  "http://localhost:3000/auth/callback/google",
  "http://localhost:3001/auth/callback/google",
]);

export default function AuthCallbackPage({ params }: CallbackProps) {
  const { provider } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  // Regreso de "Conectar Gmail" (state "gmail" o "gmail|origen"; reenviado entre orígenes como intent=gmail)
  const rawState = searchParams.get("state");
  const isGmail = provider === "google" && (rawState?.startsWith(GMAIL_STATE) || searchParams.get("intent") === GMAIL_STATE);

  useEffect(() => {
    const code = searchParams.get("code");
    const error = searchParams.get("error");
    const stateOrigin = isGmail ? rawState?.split("|")[1] ?? null : rawState;

    if (
      stateOrigin &&
      ALLOWED_RETURN_ORIGINS.has(stateOrigin) &&
      typeof window !== "undefined" &&
      stateOrigin !== window.location.origin &&
      (provider === "google" || provider === "github")
    ) {
      const forwardParams = new URLSearchParams();
      if (code) forwardParams.set("code", code);
      if (error) forwardParams.set("error", error);
      if (isGmail) forwardParams.set("intent", GMAIL_STATE);
      forwardParams.set(
        "redirect_uri",
        `${window.location.origin}/auth/callback/${provider}`
      );
      window.location.replace(
        `${stateOrigin}/auth/callback/${provider}?${forwardParams.toString()}`
      );
      return;
    }

    if (error) {
      setStatus("error");
      setErrorMsg(`Autenticación cancelada: ${error}`);
      return;
    }

    if (!code) {
      setStatus("error");
      setErrorMsg("No se recibió ningún código de autorización del proveedor.");
      return;
    }

    async function completeOAuth() {
      try {
        let res;
        const currentOrigin = typeof window !== "undefined" ? window.location.origin : "";
        const paramRedirectUri = searchParams.get("redirect_uri");
        const effectiveRedirectUri =
          paramRedirectUri && ALLOWED_REDIRECT_URIS.has(paramRedirectUri)
            ? paramRedirectUri
            : `${currentOrigin}/auth/callback/${provider}`;

        if (isGmail) {
          // Ya hay sesión: solo se guarda el permiso de lectura de Gmail
          await connectEmailSyncApi(code as string, effectiveRedirectUri);
          setStatus("success");
          setTimeout(() => router.push("/dashboard?gmail=connected"), 1000);
          return;
        } else if (provider === "google") {
          res = await apiGoogleAuth(code as string, effectiveRedirectUri);
        } else if (provider === "github") {
          res = await apiGitHubAuth(code as string);
        } else {
          setStatus("error");
          setErrorMsg("Proveedor no soportado.");
          return;
        }

        if (res.data?.access_token) {
          if (typeof window !== "undefined") {
            localStorage.setItem("fydry_access_token", res.data.access_token);
            localStorage.setItem("fydry_token", res.data.access_token);
            if (res.data.user) {
              localStorage.setItem("fydry_user", JSON.stringify(res.data.user));
            }
          }
          setStatus("success");
          setTimeout(() => {
            if (res.data.user && res.data.user.onboarding_completed === false) {
              router.push("/onboarding");
            } else {
              router.push("/dashboard");
            }
          }, 1000);
        } else {
          setStatus("error");
          setErrorMsg(res.error || "No se pudo completar el inicio de sesión.");
        }
      } catch (err: any) {
        setStatus("error");
        setErrorMsg(err?.message || "Error al conectar con el servidor.");
      }
    }

    completeOAuth();
  }, [provider, searchParams, router, isGmail, rawState]);

  return (
    <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-sm bg-white rounded-3xl border border-zinc-200/80 p-8 shadow-sm text-center"
      >
        <div className="flex justify-center mb-4">
          <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-bold text-sm">
            FD
          </div>
        </div>

        {status === "loading" && (
          <div className="space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-zinc-900 mx-auto" />
            <h2 className="text-lg font-bold text-zinc-950">
              {isGmail ? "Conectando tu Gmail..." : `Autenticando con ${provider === "google" ? "Google" : "GitHub"}...`}
            </h2>
            <p className="text-xs text-zinc-500">
              Estamos validando tus credenciales de forma segura.
            </p>
          </div>
        )}

        {status === "success" && (
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-zinc-950">{isGmail ? "¡Gmail conectado!" : "¡Acceso concedido!"}</h2>
            <p className="text-xs text-zinc-500">
              {isGmail ? "Ya puedes leer tus alertas bancarias. Volviendo a tu panel..." : "Redirigiendo a tu panel de FyDry..."}
            </p>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-zinc-950">{isGmail ? "No se pudo conectar Gmail" : "Error de Autenticación"}</h2>
            <p className="text-xs text-red-600">{errorMsg}</p>
            <div className="pt-3">
              <button
                type="button"
                onClick={() => router.push(isGmail ? "/dashboard" : "/login")}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors"
              >
                {isGmail ? "Volver al panel" : "Volver al Login"}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
