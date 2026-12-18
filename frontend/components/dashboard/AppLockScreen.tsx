"use client";

import { useCallback, useEffect, useState } from "react";
import { Delete, Fingerprint, Lock, LogOut } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import {
  getLockConfig,
  isValidPin,
  verifyAppPin,
  verifyBiometricUnlock,
} from "@/lib/appLock";

interface AppLockScreenProps {
  biometricEnabled: boolean;
  onUnlock: () => void;
  onForgotPin: () => void;
}

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const MAX_PIN_LENGTH = 6;

function readInitialLockedSeconds(): number {
  const cfg = getLockConfig();
  if (!cfg?.lockedUntil) return 0;
  const diff = cfg.lockedUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export default function AppLockScreen({
  biometricEnabled,
  onUnlock,
  onForgotPin,
}: AppLockScreenProps) {
  const { language } = useLanguage();
  const isEs = language === "es";

  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [lockedSeconds, setLockedSeconds] = useState<number>(readInitialLockedSeconds);

  useEffect(() => {
    if (lockedSeconds <= 0) return;
    const id = window.setInterval(() => {
      setLockedSeconds((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockedSeconds]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (verifying || lockedSeconds > 0 || !isValidPin(candidate)) return;
      setVerifying(true);
      setError(null);

      try {
        const res = await verifyAppPin(candidate);
        if (res.ok) {
          setPin("");
          onUnlock();
          return;
        }
        setPin("");
        if (res.lockedSeconds && res.lockedSeconds > 0) {
          setLockedSeconds(res.lockedSeconds);
          setError(
            isEs
              ? `Demasiados intentos. Espera ${res.lockedSeconds}s.`
              : `Too many attempts. Wait ${res.lockedSeconds}s.`
          );
        } else if (typeof res.attemptsLeft === "number") {
          setError(
            isEs
              ? `PIN incorrecto. Te ${res.attemptsLeft === 1 ? "queda" : "quedan"} ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "intento" : "intentos"}.`
              : `Incorrect PIN. ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "attempt" : "attempts"} left.`
          );
        } else {
          setError(isEs ? "PIN incorrecto." : "Incorrect PIN.");
        }
      } finally {
        setVerifying(false);
      }
    },
    [verifying, lockedSeconds, onUnlock, isEs]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (verifying || lockedSeconds > 0) return;
      setError(null);
      setPin((prev) => (prev.length >= MAX_PIN_LENGTH ? prev : prev + digit));
    },
    [verifying, lockedSeconds]
  );

  const handleBackspace = useCallback(() => {
    if (verifying || lockedSeconds > 0) return;
    setPin((prev) => prev.slice(0, -1));
  }, [verifying, lockedSeconds]);

  const handleBiometric = useCallback(async () => {
    if (!biometricEnabled || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const ok = await verifyBiometricUnlock();
      if (ok) {
        setPin("");
        onUnlock();
      } else {
        setError(
          isEs
            ? "No se pudo verificar con biometría. Usa tu PIN."
            : "Biometric verification failed. Use your PIN."
        );
      }
    } finally {
      setVerifying(false);
    }
  }, [biometricEnabled, verifying, onUnlock, isEs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (pin.length >= 4) {
          void submitPin(pin);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleDigit, handleBackspace, submitPin, pin]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-title"
      className="fixed inset-0 z-[100] bg-zinc-50 flex flex-col items-center justify-center p-6 select-none"
    >
      <div className="w-full max-w-xs flex flex-col items-center text-center">
        <div className="w-14 h-14 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-md mb-5">
          <Lock className="w-6 h-6" aria-hidden="true" />
        </div>

        <h1 id="app-lock-title" className="text-xl font-bold tracking-tight text-zinc-950">
          {isEs ? "FyDry está bloqueado" : "FyDry is locked"}
        </h1>
        <p className="mt-1.5 text-xs text-zinc-500">
          {isEs ? "Ingresa tu PIN de 4 a 6 dígitos" : "Enter your 4 to 6 digit PIN"}
        </p>

        {/* PIN indicators (4-6 digits) */}
        <div
          className="mt-7 flex items-center justify-center gap-3"
          aria-label={isEs ? `${pin.length} dígitos ingresados` : `${pin.length} digits entered`}
        >
          {Array.from({ length: MAX_PIN_LENGTH }).map((_, idx) => {
            const filled = idx < pin.length;
            const isOptionalSlot = idx >= 4;
            return (
              <span
                key={idx}
                className={`rounded-full transition-all duration-150 ${
                  filled
                    ? "w-3.5 h-3.5 bg-emerald-700 scale-105"
                    : isOptionalSlot
                    ? "w-2.5 h-2.5 border border-dashed border-zinc-300 bg-transparent"
                    : "w-3 h-3 border-2 border-zinc-300 bg-white"
                }`}
              />
            );
          })}
        </div>

        {/* Status / error / countdown */}
        <div className="mt-4 min-h-[20px] text-xs" role="status" aria-live="polite">
          {lockedSeconds > 0 ? (
            <span className="font-semibold text-amber-700 tabular-nums">
              {isEs
                ? `Intenta de nuevo en ${lockedSeconds}s`
                : `Try again in ${lockedSeconds}s`}
            </span>
          ) : error ? (
            <span className="font-medium text-rose-600">{error}</span>
          ) : null}
        </div>

        {/* Numeric keypad */}
        <div className="mt-5 grid grid-cols-3 gap-3 w-full max-w-[260px]">
          {KEYPAD_DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={verifying || lockedSeconds > 0}
              onClick={() => handleDigit(digit)}
              className="h-14 rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-100 active:scale-95 text-lg font-semibold text-zinc-900 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
            >
              {digit}
            </button>
          ))}

          {biometricEnabled ? (
            <button
              type="button"
              disabled={verifying}
              onClick={handleBiometric}
              aria-label={isEs ? "Desbloquear con huella o FaceID" : "Unlock with biometrics"}
              className="h-14 rounded-2xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 active:scale-95 flex items-center justify-center text-emerald-700 transition-all cursor-pointer disabled:opacity-50"
            >
              <Fingerprint className="w-6 h-6" aria-hidden="true" />
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            disabled={verifying || lockedSeconds > 0}
            onClick={() => handleDigit("0")}
            className="h-14 rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-100 active:scale-95 text-lg font-semibold text-zinc-900 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          >
            0
          </button>

          <button
            type="button"
            disabled={verifying || lockedSeconds > 0 || pin.length === 0}
            onClick={handleBackspace}
            aria-label={isEs ? "Borrar dígito" : "Delete digit"}
            className="h-14 rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-100 active:scale-95 flex items-center justify-center text-zinc-700 shadow-2xs transition-all cursor-pointer disabled:opacity-40"
          >
            <Delete className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          disabled={verifying || lockedSeconds > 0 || pin.length < 4}
          onClick={() => void submitPin(pin)}
          className="mt-5 w-full max-w-[260px] py-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {verifying
            ? isEs
              ? "Verificando..."
              : "Verifying..."
            : isEs
            ? "Desbloquear"
            : "Unlock"}
        </button>

        <button
          type="button"
          onClick={onForgotPin}
          className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-rose-600 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {isEs ? "Olvidé mi PIN (cerrar sesión)" : "Forgot PIN (sign out)"}
          </span>
        </button>

        <p className="mt-4 text-[11px] text-zinc-400">
          {isEs
            ? "Bloqueo de privacidad en este dispositivo."
            : "Privacy lock on this device."}
        </p>
      </div>
    </div>
  );
}
