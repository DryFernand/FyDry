"use client";

import { useState, useEffect } from "react";
import Switch from "@/components/ui/Switch";
import { motion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  X,
  User,
  Shield,
  Globe,
  Bell,
  HelpCircle,
  AlertTriangle,
  Check,
  Loader2,
  Mail,
  Phone,
  MapPin,
  Send,
  Trash2,
  KeyRound,
  RefreshCw,
  Sparkles,
  Calendar,
  RotateCcw,
  Percent,
  Tags,
  Lock,
  Fingerprint,
  LogOut,
  SunMoon,
} from "lucide-react";
import AppearancePicker from "./AppearancePicker";
import { apiForgotPassword, apiVerifyResetOtp, apiResetPassword } from "@/lib/auth";
import {
  fetchUserSettingsApi,
  updateUserSettingsApi,
  resetUserDataApi,
  fetchEmailSyncStatusApi,
  disconnectEmailSyncApi,
  scanEmailsNowApi,
  sendTestPushApi,
} from "@/lib/api";
import { EmailIntegrationData } from "./types";
import { useLanguage } from "@/context/LanguageContext";
import ConfirmDialog, { useEscapeKey } from "./ConfirmDialog";
import CategoriesSettings from "./CategoriesSettings";
import { redirectToGmailConnect } from "@/lib/oauth";
import { disablePush, enablePush, getPushState, PushState } from "@/lib/pushNotifications";
import { isDemoMode } from "@/lib/demo";
import {
  disableAppLock,
  disableBiometricUnlock,
  enableBiometricUnlock,
  getLockConfig,
  isBiometricSupported,
  isValidPin,
  setAppPin,
  updateLockTimeout,
  verifyAppPin,
  type AppLockConfig,
} from "@/lib/appLock";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string;
  userEmail?: string;
  onLogout?: () => void;
}

type SettingsTab =
  | "profile"
  | "email_sync"
  | "security"
  | "languages"
  | "appearance"
  | "taxes"
  | "categories"
  | "notifications"
  | "support"
  | "danger";

const CURRENCIES = [
  { code: "DOP", symbol: "RD$", name: "Peso Dominicano" },
  { code: "USD", symbol: "$", name: "Dólar Estadounidense" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "MXN", symbol: "MX$", name: "Peso Mexicano" },
  { code: "COP", symbol: "COL$", name: "Peso Colombiano" },
  { code: "ARS", symbol: "AR$", name: "Peso Argentino" },
  { code: "CLP", symbol: "CLP$", name: "Peso Chileno" },
];

export default function SettingsModal({
  isOpen,
  onClose,
  userName = "Usuario FyDry",
  userEmail = "usuario@fydry.io",
  onLogout,
}: SettingsModalProps) {
  const { language, setLanguage, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  // Teléfono: primero la lista con todas las secciones; al tocar una se entra en ella
  const [sectionOpen, setSectionOpen] = useState(false);

  // Profile State
  const [name, setName] = useState(userName);
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [isSavedProfile, setIsSavedProfile] = useState(false);
  const [profileError, setProfileError] = useState("");

  // Security / Password Reset with OTP State
  const [securityStep, setSecurityStep] = useState<"initial" | "otp" | "new_password" | "success">("initial");
  const [otpCode, setOtpCode] = useState(["", "", "", "", "", ""]);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [securityError, setSecurityError] = useState("");

  // Languages & Preferences State
  const [currency, setCurrency] = useState("USD");
  const [budgetResetDay, setBudgetResetDay] = useState<number>(1);

  // Notifications State
  // Push en este dispositivo (el servidor envía a todos los dispositivos suscritos)
  const [pushState, setPushState] = useState<PushState>("unsupported");
  const [isPushBusy, setIsPushBusy] = useState(false);
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [budgetWarnings, setBudgetWarnings] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(true);
  const [notificationMsg, setNotificationMsg] = useState("");

  // Support State
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [isSendingSupport, setIsSendingSupport] = useState(false);
  const [supportSuccess, setSupportSuccess] = useState(false);

  // Impuesto DGII a transferencias (en %)
  const [taxRatePct, setTaxRatePct] = useState("0.15");
  const [taxMsg, setTaxMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSavingTax, setIsSavingTax] = useState(false);

  // Danger / Reset Data State
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isResettingData, setIsResettingData] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);

  // Email Sync (Google Gmail) State
  const [emailSyncData, setEmailSyncData] = useState<EmailIntegrationData | null>(null);
  const [isConnectingEmail, setIsConnectingEmail] = useState(false);
  const [isScanningEmails, setIsScanningEmails] = useState(false);
  const [scanFeedback, setScanFeedback] = useState("");

  // Cargar configuraciones reales del backend al abrir el modal
  useEffect(() => {
    if (isOpen) {
      fetchUserSettingsApi().then((settings) => {
        if (settings) {
          if (settings.full_name) setName(settings.full_name);
          if (settings.phone) setPhone(settings.phone);
          if (settings.city) setCity(settings.city);
          if (settings.preferred_currency) setCurrency(settings.preferred_currency);
          if (settings.language && (settings.language === "es" || settings.language === "en")) {
            setLanguage(settings.language as "es" | "en");
          }
          if (settings.budget_reset_day !== undefined && settings.budget_reset_day !== null) {
            setBudgetResetDay(settings.budget_reset_day);
          }
          if (typeof settings.transfer_tax_rate === "number") {
            setTaxRatePct(String(Math.round(settings.transfer_tax_rate * 100000) / 1000));
          }
          if (settings.email_notifications !== undefined) setEmailAlerts(settings.email_notifications);
          if (settings.budget_alerts !== undefined) setBudgetWarnings(settings.budget_alerts);
          if (settings.weekly_digest !== undefined) setWeeklyDigest(settings.weekly_digest);
        }
      });

      fetchEmailSyncStatusApi().then(setEmailSyncData);
      getPushState().then(setPushState).catch(() => setPushState("unsupported"));
    }
  }, [isOpen, setLanguage]);

  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const handleClose = () => {
    setSectionOpen(false);
    onClose();
  };
  useEscapeKey(isOpen, handleClose);

  if (!isOpen) return null;

  // Handlers
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError("");
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedCity = city.trim();

    if (!trimmedName) {
      setProfileError(
        language === "es"
          ? "El nombre completo no puede estar vacío."
          : "Full name cannot be empty."
      );
      return;
    }

    setName(trimmedName);
    setPhone(trimmedPhone);
    setCity(trimmedCity);

    await updateUserSettingsApi({
      full_name: trimmedName,
      phone: trimmedPhone || null,
      city: trimmedCity || null,
      preferred_currency: currency,
    });
    setIsSavedProfile(true);
    if (typeof window !== "undefined") {
      const u = localStorage.getItem("fydry_user");
      if (u) {
        try {
          const parsed = JSON.parse(u);
          parsed.full_name = trimmedName;
          localStorage.setItem("fydry_user", JSON.stringify(parsed));
        } catch {}
      }
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    setTimeout(() => setIsSavedProfile(false), 2000);
  };

  // Lleva a Google a pedir permiso de solo lectura; al volver, /auth/callback guarda la conexión
  const handleConnectGmail = () => {
    setIsConnectingEmail(true);
    redirectToGmailConnect();
  };

  const handleDisconnectGmail = () => setConfirmDisconnect(true);

  const disconnectGmailConfirmed = async () => {
    await disconnectEmailSyncApi();
    setEmailSyncData(null);
    setScanFeedback("Cuenta de correo desvinculada.");
    setTimeout(() => setScanFeedback(""), 3000);
  };

  const handleRunEmailScan = async () => {
    setIsScanningEmails(true);
    setScanFeedback("");
    const res = await scanEmailsNowApi();
    setIsScanningEmails(false);
    setScanFeedback(res.message);
    // Estado actualizado (último escaneo o error) y campanita con los borradores nuevos
    fetchEmailSyncStatusApi().then(setEmailSyncData);
    window.dispatchEvent(new Event("fydry_storage_updated"));
  };

  const handleLanguageChange = async (newLang: "es" | "en") => {
    setLanguage(newLang);
    await updateUserSettingsApi({ language: newLang });
  };

  const handleBudgetResetDayChange = async (val: number) => {
    setBudgetResetDay(val);
    await updateUserSettingsApi({ budget_reset_day: val });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
  };

  const handleSaveTaxRate = async (pctText: string = taxRatePct) => {
    const pct = parseFloat(pctText.replace(",", "."));
    if (!Number.isFinite(pct) || pct < 0 || pct > 5) {
      setTaxMsg({ ok: false, text: "Escribe un porcentaje entre 0 y 5 (ej. 0.15)." });
      return;
    }
    setIsSavingTax(true);
    const saved = await updateUserSettingsApi({ transfer_tax_rate: Math.round(pct * 1000) / 100000 });
    setIsSavingTax(false);
    if (saved) {
      setTaxRatePct(String(pct));
      setTaxMsg({ ok: true, text: `Listo. Las transferencias y pagos de tarjeta usarán ${pct}%.` });
    } else {
      setTaxMsg({ ok: false, text: "No se pudo guardar. Intenta de nuevo." });
    }
  };

  const handleCurrencyChange = async (newCurr: string) => {
    setCurrency(newCurr);
    await updateUserSettingsApi({ preferred_currency: newCurr });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
  };

  const handleNotificationSave = async (
    updates: { emailAlerts?: boolean; budgetWarnings?: boolean; weeklyDigest?: boolean }
  ) => {
    await updateUserSettingsApi({
      email_notifications: updates.emailAlerts !== undefined ? updates.emailAlerts : emailAlerts,
      budget_alerts: updates.budgetWarnings !== undefined ? updates.budgetWarnings : budgetWarnings,
      weekly_digest: updates.weeklyDigest !== undefined ? updates.weeklyDigest : weeklyDigest,
    });
  };

  const handleRequestPasswordOtp = async () => {
    setIsSendingOtp(true);
    setSecurityError("");
    try {
      await apiForgotPassword(userEmail);
      setSecurityStep("otp");
    } catch {
      setSecurityStep("otp");
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newOtp = [...otpCode];
    newOtp[index] = value.slice(-1);
    setOtpCode(newOtp);

    if (value && index < 5) {
      const nextInput = document.getElementById(`settings-otp-${index + 1}`);
      nextInput?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").trim();
    const digits = pasted.replace(/\D/g, "").slice(0, 6);
    if (!digits) return;
    const newOtp = [...otpCode];
    for (let i = 0; i < 6; i++) {
      newOtp[i] = digits[i] || "";
    }
    setOtpCode(newOtp);
    const targetIdx = Math.min(digits.length, 5);
    const targetInput = document.getElementById(`settings-otp-${targetIdx}`);
    targetInput?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      e.preventDefault();
      const prevInput = document.getElementById(`settings-otp-${index - 1}`);
      prevInput?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      const prevInput = document.getElementById(`settings-otp-${index - 1}`);
      prevInput?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      e.preventDefault();
      const nextInput = document.getElementById(`settings-otp-${index + 1}`);
      nextInput?.focus();
    }
  };

  const hasMinLength = newPassword.length >= 8;
  const hasNumber = /\d/.test(newPassword);
  const passwordsMatch =
    newPassword.length > 0 &&
    confirmPassword.length > 0 &&
    newPassword === confirmPassword;
  const passwordsMismatch =
    newPassword.length > 0 &&
    confirmPassword.length > 0 &&
    newPassword !== confirmPassword;

  const getPasswordStrength = () => {
    if (!newPassword) return { score: 0, label: "", percent: "0%", color: "bg-zinc-200", textColor: "text-zinc-500" };
    let score = 0;
    if (hasMinLength) score++;
    if (hasNumber) score++;
    if (/[A-Z]/.test(newPassword) || /[^A-Za-z0-9]/.test(newPassword)) score++;
    if (newPassword.length >= 10) score++;

    if (score <= 1) {
      return {
        score: 1,
        label: language === "es" ? "Débil" : "Weak",
        percent: "33%",
        color: "bg-rose-500",
        textColor: "text-rose-600",
      };
    }
    if (score <= 2) {
      return {
        score: 2,
        label: language === "es" ? "Aceptable" : "Fair",
        percent: "66%",
        color: "bg-amber-500",
        textColor: "text-amber-600",
      };
    }
    return {
      score: 3,
      label: language === "es" ? "Fuerte" : "Strong",
      percent: "100%",
      color: "bg-green-500",
      textColor: "text-green-600",
    };
  };

  const passwordStrength = getPasswordStrength();

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullCode = otpCode.join("");
    if (fullCode.length !== 6) {
      setSecurityError(language === "es" ? "Ingresa el código completo de 6 dígitos." : "Enter the complete 6-digit code.");
      return;
    }
    setIsVerifyingOtp(true);
    setSecurityError("");
    try {
      const res = await apiVerifyResetOtp(userEmail, fullCode);
      if (res.status === 200 || res.data?.valid) {
        setSecurityStep("new_password");
      } else {
        setSecurityError(res.error || (language === "es" ? "Código incorrecto o expirado." : "Invalid or expired code."));
      }
    } catch {
      setSecurityError(
        language === "es"
          ? "Error de conexión al verificar el código. Intenta de nuevo."
          : "Connection error verifying code. Please try again."
      );
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setSecurityError(language === "es" ? "La contraseña debe tener al menos 8 caracteres." : "Password must be at least 8 characters.");
      return;
    }
    if (!hasNumber) {
      setSecurityError(
        language === "es"
          ? "La contraseña debe contener al menos un número."
          : "Password must contain at least one number."
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setSecurityError(language === "es" ? "Las contraseñas no coinciden." : "Passwords do not match.");
      return;
    }

    setIsVerifyingOtp(true);
    setSecurityError("");
    try {
      const res = await apiResetPassword(userEmail, otpCode.join(""), newPassword);
      if (res.status === 200 || res.data?.message) {
        setSecurityStep("success");
      } else {
        setSecurityError(res.error || (language === "es" ? "No se pudo actualizar la contraseña." : "Could not update password."));
      }
    } catch {
      setSecurityError(
        language === "es"
          ? "Error de conexión al actualizar la contraseña."
          : "Connection error updating password."
      );
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  /** Ejecuta una acción de push y muestra su resultado (o el error) en el aviso de la pestaña. */
  const runPushAction = async (action: () => Promise<string>) => {
    setIsPushBusy(true);
    try {
      setNotificationMsg(await action());
    } catch (err) {
      setNotificationMsg(err instanceof Error ? err.message : "No se pudo completar la acción.");
    } finally {
      setPushState(await getPushState().catch(() => "unsupported" as PushState));
      setIsPushBusy(false);
      setTimeout(() => setNotificationMsg(""), 6000);
    }
  };

  const handleEnablePush = () =>
    runPushAction(async () => {
      await enablePush();
      return "Notificaciones push activadas en este dispositivo.";
    });

  const handleTestPush = () =>
    runPushAction(async () => {
      const sent = await sendTestPushApi();
      return sent > 0 ? `Enviamos una prueba a ${sent} dispositivo(s). Debería llegarte en unos segundos.` : "No se pudo entregar la prueba.";
    });

  const handleDisablePush = () =>
    runPushAction(async () => {
      await disablePush();
      return "Notificaciones push desactivadas en este dispositivo.";
    });

  const handleSendSupport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportMessage) return;
    setIsSendingSupport(true);
    setTimeout(() => {
      setIsSendingSupport(false);
      setSupportSuccess(true);
      setSupportSubject("");
      setSupportMessage("");
      setTimeout(() => setSupportSuccess(false), 4000);
    }, 1200);
  };

  const handleResetAllData = async () => {
    setIsResettingData(true);
    await resetUserDataApi();
    setIsResettingData(false);
    setResetSuccess(true);
    setIsResetConfirmOpen(false);
    setTimeout(() => {
      setResetSuccess(false);
      window.location.reload();
    }, 1200);
  };


  const tabs = [
    { id: "profile", label: t.settings.tabs.profile, icon: User },
    { id: "email_sync", label: "Sincronización Gmail", icon: Mail },
    { id: "security", label: t.settings.tabs.security, icon: Shield },
    { id: "languages", label: t.settings.tabs.languages, icon: Globe },
    { id: "appearance", label: language === "en" ? "Appearance" : "Apariencia", icon: SunMoon },
    { id: "taxes", label: "Impuestos", icon: Percent },
    { id: "categories", label: "Categorías", icon: Tags },
    { id: "notifications", label: t.settings.tabs.notifications, icon: Bell },
    { id: "support", label: t.settings.tabs.support, icon: HelpCircle },
    { id: "danger", label: t.settings.tabs.danger, icon: AlertTriangle },
  ];

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={t.settings.title}
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="sheet-panel w-full max-w-3xl bg-white rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden flex flex-col md:flex-row max-h-[90vh]"
      >
        {/* Sidebar Tabs */}
        <div className={`w-full md:w-60 md:bg-zinc-50 md:border-r border-zinc-200/80 px-5 pt-5 pb-3 md:p-4 min-h-0 md:shrink-0 overflow-y-auto md:flex flex-col justify-between ${sectionOpen ? "hidden" : "flex"}`}>
          <div className="space-y-0 md:space-y-4">
            <div className="md:hidden flex items-center justify-between pb-2">
              <h2 className="text-xl font-bold text-zinc-950">{t.settings.title}</h2>
              <button type="button" onClick={handleClose} aria-label="Cerrar" className="w-11 h-11 -mr-2 flex items-center justify-center text-zinc-400 cursor-pointer">
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="hidden md:flex items-center gap-2 px-2 pt-1">
              <div className="w-7 h-7 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-bold text-xs">
                FD
              </div>
              <span className="font-bold text-sm text-zinc-950">{t.settings.title}</span>
            </div>

            <nav className="ios-list settings-nav flex flex-col md:gap-1.5">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const isDanger = tab.id === "danger";
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id as SettingsTab);
                      setSectionOpen(true);
                    }}
                    className={`w-full text-left flex items-center gap-3 md:gap-2.5 min-h-12 md:min-h-0 md:px-3 md:py-2 md:rounded-xl text-base md:text-xs font-medium md:font-semibold transition-all cursor-pointer ${
                      isActive
                        ? isDanger
                          ? "text-rose-600 md:bg-rose-50 md:border md:border-rose-200/80"
                          : "text-zinc-900 settings-tab-active"
                        : isDanger
                        ? "text-rose-600 hover:bg-rose-50"
                        : "text-zinc-900 md:text-zinc-600 hover:text-zinc-950 md:hover:bg-zinc-100"
                    }`}
                  >
                    <span className="w-9 h-9 md:w-4 md:h-4 rounded-[10px] bg-zinc-100 md:bg-transparent flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="flex-1">{tab.label}</span>
                    <ChevronRight className="md:hidden w-4 h-4 text-zinc-300 shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </nav>
          </div>

          {/* En el teléfono es la única salida */}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="md:hidden mt-3 shrink-0 h-12 rounded-xl bg-zinc-100 flex items-center justify-center gap-2 text-base font-medium text-rose-600 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{t.nav.logout}</span>
            </button>
          )}

          <div className="hidden md:block px-2 pt-4 border-t border-zinc-200/60 text-[11px] text-zinc-400">
            FyDry v1.0.4 • {t.nav.syncStatus}
          </div>
        </div>

        {/* Content Area */}
        <div className={`flex-1 p-5 md:p-6 overflow-y-auto md:flex flex-col justify-between ${sectionOpen ? "flex" : "hidden"}`}>
          <div>
            {/* Header with Close */}
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-zinc-100">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setSectionOpen(false)}
                  className="md:hidden -ml-1.5 h-11 pr-3 flex items-center gap-0.5 text-sm font-medium text-emerald-700 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                  <span>{t.settings.title}</span>
                </button>
                <h3 className="text-xl md:text-base font-bold text-zinc-950">
                  {tabs.find((t) => t.id === activeTab)?.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Cerrar"
                className="w-11 h-11 -mr-2 self-start flex items-center justify-center text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* TAB 1: DATOS PERSONALES */}
            {activeTab === "profile" && (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                {profileError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {profileError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {t.settings.profile.fullName}
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                    />
                    <User className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {t.settings.profile.email}
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      disabled
                      value={userEmail}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs text-zinc-500 cursor-not-allowed"
                    />
                    <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      {t.settings.profile.phone}
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                      <Phone className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      {t.settings.profile.city}
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                      <MapPin className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                    </div>
                  </div>
                </div>

                <div className="pt-3">
                  <button
                    type="submit"
                    className="py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-all flex items-center gap-2 cursor-pointer"
                  >
                    {isSavedProfile ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-green-400" />
                        <span>{t.settings.profile.savedSuccess}</span>
                      </>
                    ) : (
                      <span>{t.settings.profile.saveBtn}</span>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* TAB: SINCRONIZACIÓN GMAIL */}
            {activeTab === "email_sync" && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-zinc-950">
                    Alertas bancarias desde tu Gmail
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    FyDry lee los correos que te envía tu banco (consumos, transferencias, depósitos) y prepara un borrador por cada movimiento. Nada se registra hasta que lo confirmes desde la campanita.
                  </p>
                </div>

                {scanFeedback && (
                  <div role="status" className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{scanFeedback}</span>
                  </div>
                )}

                {emailSyncData?.lastError && !scanFeedback && (
                  <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{emailSyncData.lastError}</span>
                  </div>
                )}

                {emailSyncData ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-white border border-zinc-200 flex items-center justify-center text-zinc-900 shadow-2xs font-bold text-sm">
                            G
                          </div>
                          <div>
                            <div className="text-xs font-bold text-zinc-950 flex items-center gap-2">
                              <span>Google Gmail Conectado</span>
                              <span className="px-2 py-0.2 rounded-full bg-green-50 border border-green-200 text-green-700 text-[11px] font-semibold">
                                Activo
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-500">{emailSyncData.email}</p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleDisconnectGmail}
                          className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                        >
                          Desvincular
                        </button>
                      </div>

                      <div className="pt-2 border-t border-zinc-200/60 flex items-center justify-between text-[11px] text-zinc-500">
                        <span>Último escaneo completo:</span>
                        <span className="font-semibold text-zinc-800">
                          {emailSyncData.lastSyncedAt
                            ? new Date(`${emailSyncData.lastSyncedAt.replace(/Z?$/, "Z")}`).toLocaleString()
                            : "Todavía no"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleRunEmailScan}
                        disabled={isScanningEmails}
                        className="py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isScanningEmails ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Escaneando bandeja de correos...</span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Escanear Correos Ahora</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80 space-y-2 text-xs text-zinc-600">
                      <div className="font-semibold text-zinc-900 flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-zinc-800" />
                        <span>¿Qué puede ver FyDry?</span>
                      </div>
                      <ul className="text-[11px] text-zinc-500 leading-relaxed list-disc pl-4 space-y-1">
                        <li>Google te pedirá permiso de <strong>solo lectura</strong>: FyDry no puede enviar, borrar ni cambiar tus correos.</li>
                        <li>Solo se buscan correos de remitentes bancarios (BHD, Popular, Banreservas, Qik y otros bancos dominicanos).</li>
                        <li>Puedes desconectarlo cuando quieras: se retira el permiso en Google.</li>
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={handleConnectGmail}
                      disabled={isConnectingEmail}
                      className="py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isConnectingEmail ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Abriendo Google...</span>
                        </>
                      ) : (
                        <>
                          <Mail className="w-3.5 h-3.5" />
                          <span>Conectar con Google</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: CONTRASEÑA & OTP */}
            {activeTab === "security" && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-600">
                  {t.settings.security.banner} (<strong>{userEmail}</strong>).
                </div>

                {securityError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {securityError}
                  </div>
                )}

                {securityStep === "initial" && (
                  <div className="space-y-3 pt-2">
                    <button
                      type="button"
                      onClick={handleRequestPasswordOtp}
                      disabled={isSendingOtp}
                      className="py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isSendingOtp ? (
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                      ) : (
                        <>
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{t.settings.security.sendOtpBtn}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {securityStep === "otp" && (
                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <label className="block text-xs font-semibold text-zinc-800">
                      {t.settings.security.enterOtp}
                    </label>
                    <div className="flex gap-2 justify-center">
                      {otpCode.map((digit, idx) => (
                        <input
                          key={idx}
                          id={`settings-otp-${idx}`}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handleOtpChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          onPaste={handleOtpPaste}
                          className="w-10 h-12 text-center text-base font-bold rounded-xl border border-zinc-200 bg-white text-zinc-900 focus:outline-none focus:border-zinc-950 focus:ring-1 focus:ring-zinc-950 transition-colors"
                        />
                      ))}
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleRequestPasswordOtp}
                        className="py-2 px-3 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
                      >
                        {t.settings.security.resend}
                      </button>
                      <button
                        type="submit"
                        disabled={isVerifyingOtp}
                        className="flex-1 py-2 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 flex items-center justify-center gap-1.5"
                      >
                        {isVerifyingOtp ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <span>{t.settings.security.verifyBtn}</span>
                        )}
                      </button>
                    </div>
                  </form>
                )}

                {securityStep === "new_password" && (
                  <form onSubmit={handleUpdatePassword} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        {t.settings.security.newPassword}
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="Mínimo 8 caracteres"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        {t.settings.security.confirmPassword}
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="Repite la contraseña"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </div>

                    {/* Medidor visual y feedback en tiempo real */}
                    {newPassword.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-500 font-medium">
                            {language === "es" ? "Fortaleza de la contraseña:" : "Password strength:"}
                          </span>
                          <span className={`font-semibold ${passwordStrength.textColor}`}>
                            {passwordStrength.label}
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${passwordStrength.color}`}
                            style={{ width: passwordStrength.percent }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="space-y-1 pt-1 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <div
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                            hasMinLength
                              ? "bg-green-100 text-green-700"
                              : "bg-zinc-100 text-zinc-400"
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </div>
                        <span className={hasMinLength ? "text-green-700 font-medium" : "text-zinc-500"}>
                          {language === "es" ? "Mínimo 8 caracteres" : "At least 8 characters"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <div
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                            hasNumber
                              ? "bg-green-100 text-green-700"
                              : "bg-zinc-100 text-zinc-400"
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </div>
                        <span className={hasNumber ? "text-green-700 font-medium" : "text-zinc-500"}>
                          {language === "es" ? "Contiene al menos un número" : "Contains at least one number"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <div
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                            passwordsMatch
                              ? "bg-green-100 text-green-700"
                              : passwordsMismatch
                              ? "bg-rose-100 text-rose-700"
                              : "bg-zinc-100 text-zinc-400"
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </div>
                        <span
                          className={
                            passwordsMatch
                              ? "text-green-700 font-medium"
                              : passwordsMismatch
                              ? "text-rose-600 font-medium"
                              : "text-zinc-500"
                          }
                        >
                          {passwordsMismatch
                            ? language === "es"
                              ? "Las contraseñas no coinciden"
                              : "Passwords do not match"
                            : language === "es"
                            ? "Las contraseñas coinciden"
                            : "Passwords match"}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isVerifyingOtp || !hasMinLength || !hasNumber || !passwordsMatch}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                    >
                      {isVerifyingOtp ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <span>{t.settings.security.updatePasswordBtn}</span>
                      )}
                    </button>
                  </form>
                )}

                {securityStep === "success" && (
                  <div className="p-4 rounded-2xl bg-green-50 border border-green-200 text-green-800 text-xs text-center space-y-2">
                    <Check className="w-6 h-6 text-green-600 mx-auto" />
                    <p className="font-bold">{t.settings.security.successTitle}</p>
                    <p className="text-[11px] text-green-700">
                      {t.settings.security.successSubtitle}
                    </p>
                  </div>
                )}

                <AppLockSettingsSection language={language} />
              </div>
            )}

            {/* TAB 3: IDIOMA & MONEDA */}
            {activeTab === "appearance" && <AppearancePicker />}

            {activeTab === "languages" && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-2">
                    {t.settings.languages.platformLanguage}
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => handleLanguageChange("es")}
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                        language === "es"
                          ? "border-zinc-950 bg-emerald-700 text-white shadow-xs"
                          : "border-zinc-200 bg-white hover:border-zinc-300 text-zinc-800"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">{t.settings.languages.spanish}</div>
                        <div className={`text-[11px] ${language === "es" ? "text-zinc-300" : "text-zinc-400"}`}>
                          {t.settings.languages.spanishDesc}
                        </div>
                      </div>
                      {language === "es" && <Check className="w-4 h-4 text-white" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleLanguageChange("en")}
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                        language === "en"
                          ? "border-zinc-950 bg-emerald-700 text-white shadow-xs"
                          : "border-zinc-200 bg-white hover:border-zinc-300 text-zinc-800"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">{t.settings.languages.english}</div>
                        <div className={`text-[11px] ${language === "en" ? "text-zinc-300" : "text-zinc-400"}`}>
                          {t.settings.languages.englishDesc}
                        </div>
                      </div>
                      {language === "en" && <Check className="w-4 h-4 text-white" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-2">
                    {t.settings.languages.mainCurrency}
                  </label>

                  {/* Grilla de tarjetas compactas de divisas */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mb-2.5">
                    {CURRENCIES.map((item) => {
                      const isSelected = currency === item.code;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => handleCurrencyChange(item.code)}
                          className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                            isSelected
                              ? "border-zinc-950 bg-emerald-700 text-white shadow-xs"
                              : "border-zinc-200 bg-white hover:border-zinc-300 text-zinc-800"
                          }`}
                        >
                          <div className="flex items-center justify-between w-full mb-1.5">
                            <span className="text-sm font-bold tracking-tight">{item.symbol}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-white" />}
                          </div>
                          <div>
                            <div className="text-xs font-bold leading-tight">{item.code}</div>
                            <div
                              className={`text-[11px] truncate leading-tight mt-0.5 ${
                                isSelected ? "text-zinc-300" : "text-zinc-400"
                              }`}
                              title={item.name}
                            >
                              {item.name}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selector desplegable sincronizado bidireccionalmente */}
                  <select
                    value={currency}
                    onChange={(e) => handleCurrencyChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-800 focus:outline-none focus:border-zinc-950 cursor-pointer bg-zinc-50/50"
                  >
                    {CURRENCIES.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.code} ({item.symbol}) - {item.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* CICLO DE PRESUPUESTO / DÍA DE REINICIO */}
                <div className="pt-3 border-t border-zinc-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-800">
                        {t.settings.languages.budgetResetDay}
                      </label>
                      <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                        {t.settings.languages.budgetResetDayDesc}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-800 border border-zinc-200/80 shrink-0 ml-2">
                      Día {budgetResetDay} {t.settings.languages.budgetResetDaySuffix}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <select
                        value={budgetResetDay}
                        onChange={(e) => handleBudgetResetDayChange(parseInt(e.target.value) || 1)}
                        className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 cursor-pointer bg-white"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            Día {d} {d === 1 ? "(Mes calendario estándar)" : d === 15 ? "(Quincena)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {[1, 15, 25, 28].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => handleBudgetResetDayChange(d)}
                          className={`flex-1 py-2 text-[11px] font-semibold rounded-xl border transition-all cursor-pointer ${
                            budgetResetDay === d
                              ? "bg-emerald-700 text-white border-zinc-950 shadow-2xs"
                              : "bg-zinc-50 text-zinc-600 border-zinc-200 hover:bg-zinc-100"
                          }`}
                        >
                          Día {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200/80 text-[11px] text-zinc-600 flex items-start gap-2">
                    <RotateCcw className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                    <span>
                      {budgetResetDay === 1
                        ? "Tu presupuesto se reinicia el día 1 de cada mes (cálculo sobre el mes calendario completo de 1 a fin de mes)."
                        : `Tu presupuesto se reinicia automáticamente cada día ${budgetResetDay} del mes (el ciclo mensual activo corre del día ${budgetResetDay} al día ${budgetResetDay - 1} del mes siguiente).`}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: IMPUESTOS (DGII) */}
            {activeTab === "taxes" && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-zinc-950">Impuesto DGII a transferencias</h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Se aplica al pagar tarjetas de crédito y en las transferencias de la Calculadora. Si la DGII cambia la tasa, actualízala aquí.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80 space-y-3">
                  <label htmlFor="tax-rate" className="block text-xs font-semibold text-zinc-800">Tasa actual</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-32">
                      <input
                        id="tax-rate"
                        inputMode="decimal"
                        value={taxRatePct}
                        onChange={(e) => {
                          setTaxRatePct(e.target.value);
                          setTaxMsg(null);
                        }}
                        className="w-full pl-3 pr-8 py-2.5 rounded-xl border border-zinc-200 text-sm font-bold text-zinc-900 bg-white focus:outline-none focus:border-zinc-900"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-400">%</span>
                    </div>
                    {["0.15", "0.20"].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setTaxRatePct(v);
                          handleSaveTaxRate(v);
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                          parseFloat(taxRatePct) === parseFloat(v)
                            ? "bg-emerald-700 text-white border-zinc-950"
                            : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                        }`}
                      >
                        {v}%
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleSaveTaxRate()}
                      disabled={isSavingTax}
                      className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isSavingTax ? "Guardando..." : "Guardar"}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Ejemplo: transferir RD$ 10,000 cuesta RD$ {(10000 * (parseFloat(taxRatePct) || 0) / 100).toFixed(2)} de impuesto.
                  </p>
                  {taxMsg && (
                    <p role="status" className={`text-[11px] font-medium ${taxMsg.ok ? "text-green-700" : "text-rose-600"}`}>
                      {taxMsg.text}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* TAB: CATEGORÍAS (personalizables por usuario) */}
            {activeTab === "categories" && <CategoriesSettings />}

            {/* TAB 4: NOTIFICACIONES */}
            {activeTab === "notifications" && (
              <div className="space-y-4">
                {notificationMsg && (
                  <div className="p-2.5 rounded-xl bg-green-50 border border-green-200 text-green-800 text-xs">
                    {notificationMsg}
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-zinc-900">Notificaciones push en este dispositivo</h4>
                      <p className="text-[11px] text-zinc-500">
                        Te llegan aunque FyDry esté cerrada: corte y pago de tarjetas, presupuestos al 80%, cobros
                        recurrentes, movimientos de tu Gmail y el resumen de los lunes. Actívalo en cada teléfono o PC.
                      </p>
                    </div>
                    {pushState === "on" ? (
                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-green-50 border border-green-200 text-green-700 text-[11px] font-semibold">
                        {t.settings.notifications.activeStatus}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleEnablePush}
                        disabled={isPushBusy || pushState === "unsupported"}
                        className="shrink-0 py-1.5 px-3 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
                      >
                        {isPushBusy ? "Activando..." : "Activar"}
                      </button>
                    )}
                  </div>
                  {pushState === "needs-install" && (
                    <p className="text-[11px] text-amber-700">
                      En iPhone: abre FyDry en Safari → Compartir → «Agregar a inicio», y actívalo desde ese ícono.
                    </p>
                  )}
                  {pushState === "denied" && (
                    <p className="text-[11px] text-amber-700">
                      Bloqueaste las notificaciones de FyDry en este navegador. Permítelas en su configuración y vuelve aquí.
                    </p>
                  )}
                  {pushState === "unsupported" && (
                    <p className="text-[11px] text-zinc-500">Este navegador no admite notificaciones push.</p>
                  )}
                  {pushState === "on" && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleTestPush}
                        disabled={isPushBusy}
                        className="py-1.5 px-3 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-800 hover:bg-zinc-100 cursor-pointer disabled:opacity-50"
                      >
                        Enviar prueba
                      </button>
                      <button
                        type="button"
                        onClick={handleDisablePush}
                        disabled={isPushBusy}
                        className="py-1.5 px-3 rounded-xl text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer disabled:opacity-50"
                      >
                        Desactivar aquí
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-2">
                  <h4 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                    {t.settings.notifications.emailAlertsTitle}
                  </h4>

                  <label className="flex items-center justify-between p-3 rounded-xl border border-zinc-200 cursor-pointer hover:bg-zinc-50">
                    <div>
                      <span className="text-xs font-semibold text-zinc-900 block">
                        {t.settings.notifications.budgetWarningTitle}
                      </span>
                      <span className="text-[11px] text-zinc-500 block">
                        {t.settings.notifications.budgetWarningDesc}
                      </span>
                    </div>
                    <Switch checked={budgetWarnings} onChange={(val) => { setBudgetWarnings(val); handleNotificationSave({ budgetWarnings: val }); }} />
                  </label>

                  <label className="flex items-center justify-between p-3 rounded-xl border border-zinc-200 cursor-pointer hover:bg-zinc-50">
                    <div>
                      <span className="text-xs font-semibold text-zinc-900 block">
                        {t.settings.notifications.debtsDueTitle}
                      </span>
                      <span className="text-[11px] text-zinc-500 block">
                        {t.settings.notifications.debtsDueDesc}
                      </span>
                    </div>
                    <Switch checked={emailAlerts} onChange={(val) => { setEmailAlerts(val); handleNotificationSave({ emailAlerts: val }); }} />
                  </label>

                  <label className="flex items-center justify-between p-3 rounded-xl border border-zinc-200 cursor-pointer hover:bg-zinc-50">
                    <div>
                      <span className="text-xs font-semibold text-zinc-900 block">
                        {t.settings.notifications.weeklyDigestTitle}
                      </span>
                      <span className="text-[11px] text-zinc-500 block">
                        {t.settings.notifications.weeklyDigestDesc}
                      </span>
                    </div>
                    <Switch checked={weeklyDigest} onChange={(val) => { setWeeklyDigest(val); handleNotificationSave({ weeklyDigest: val }); }} />
                  </label>
                </div>
              </div>
            )}

            {/* TAB 5: SOPORTE & CONTACTO */}
            {activeTab === "support" && (
              <form onSubmit={handleSendSupport} className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-600 space-y-1">
                  <div className="font-bold text-zinc-950">{t.settings.support.bannerTitle}</div>
                  <div>{t.settings.support.bannerSubtitle} <strong>daryfernand7@gmail.com</strong>.</div>
                </div>

                {supportSuccess && (
                  <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-800 text-xs flex items-center gap-2">
                    <Check className="w-4 h-4 text-green-600 shrink-0" />
                    <span>{t.settings.support.sentSuccess}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {t.settings.support.subject}
                  </label>
                  <input
                    type="text"
                    required
                    value={supportSubject}
                    onChange={(e) => setSupportSubject(e.target.value)}
                    placeholder={t.settings.support.subjectPlaceholder}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {t.settings.support.message}
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder={t.settings.support.messagePlaceholder}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 resize-none"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <a
                    href="https://wa.me/34600000000?text=Hola%20FyDry%20Soporte"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-emerald-600 hover:underline flex items-center gap-1"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>{t.settings.support.whatsappChat}</span>
                  </a>

                  <button
                    type="submit"
                    disabled={isSendingSupport}
                    className="py-2 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isSendingSupport ? (
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>{t.settings.support.sendBtn}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 6: RESTABLECER DATOS */}
            {activeTab === "danger" && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-2">
                  <div className="flex items-center gap-2 font-bold text-sm text-rose-950">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>{t.settings.danger.warningTitle}</span>
                  </div>
                  <p className="leading-relaxed">
                    {t.settings.danger.warningDesc}
                  </p>
                </div>

                {resetSuccess && (
                  <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-800 text-xs text-center font-bold">
                    {t.settings.danger.resetSuccess}
                  </div>
                )}

                {!isResetConfirmOpen ? (
                  <button
                    type="button"
                    onClick={() => setIsResetConfirmOpen(true)}
                    className="py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.settings.danger.resetBtn}</span>
                  </button>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 rounded-2xl border-2 border-rose-300 bg-white space-y-3"
                  >
                    <p className="text-xs font-bold text-zinc-900">
                      {t.settings.danger.confirmTitle}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setIsResetConfirmOpen(false)}
                        className="py-2 px-3.5 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                      >
                        {t.settings.danger.cancel}
                      </button>
                      <button
                        type="button"
                        onClick={handleResetAllData}
                        disabled={isResettingData}
                        className="py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
                      >
                        {isResettingData ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{t.settings.danger.confirmAll}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </motion.div>
                )}
              </div>
            )}
          </div>

          {/* Footer of modal */}
          <div className="pt-4 mt-6 border-t border-zinc-100 flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              className="py-2 px-4 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              {t.settings.close}
            </button>
          </div>
        </div>
      </motion.div>

      <ConfirmDialog
        open={confirmDisconnect}
        message={language === "en" ? "Do you want to disconnect your email account?" : "¿Deseas desvincular tu cuenta de correo?"}
        confirmLabel={language === "en" ? "Disconnect" : "Desvincular"}
        onCancel={() => setConfirmDisconnect(false)}
        onConfirm={() => {
          setConfirmDisconnect(false);
          disconnectGmailConfirmed();
        }}
      />
    </div>
  );
}

const LOCK_TIMEOUT_OPTIONS = [
  { value: 0, es: "Inmediato", en: "Immediate" },
  { value: 1, es: "1 min", en: "1 min" },
  { value: 5, es: "5 min", en: "5 min" },
  { value: 15, es: "15 min", en: "15 min" },
];

function AppLockSettingsSection({ language }: { language: "es" | "en" }) {
  const isEs = language === "es";
  const inDemo = isDemoMode();

  const [config, setConfig] = useState<AppLockConfig | null>(() =>
    inDemo ? null : getLockConfig()
  );
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [timeoutMinutes, setTimeoutMinutes] = useState<number>(() =>
    inDemo ? 5 : getLockConfig()?.timeoutMinutes ?? 5
  );
  const [showDisableForm, setShowDisableForm] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (inDemo) return;
    let cancelled = false;
    isBiometricSupported()
      .then((supported) => {
        if (!cancelled) setBiometricSupported(supported);
      })
      .catch(() => {
        if (!cancelled) setBiometricSupported(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inDemo]);

  if (inDemo) {
    return (
      <div className="pt-5 mt-5 border-t border-zinc-200/80 space-y-2">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-zinc-500" aria-hidden="true" />
          <h4 className="text-sm font-bold text-zinc-900">
            {isEs ? "Bloqueo con PIN / huella" : "PIN / biometric lock"}
          </h4>
        </div>
        <p className="text-xs text-zinc-500">
          {isEs
            ? "No disponible en modo demo. Crea una cuenta gratuita para proteger tu sesión en este dispositivo."
            : "Not available in demo mode. Create a free account to protect your session on this device."}
        </p>
      </div>
    );
  }

  const handleEnablePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setStatusMsg(null);

    if (!isValidPin(pin)) {
      setStatusMsg({
        ok: false,
        text: isEs
          ? "El PIN debe tener entre 4 y 6 dígitos numéricos."
          : "PIN must be 4 to 6 numeric digits.",
      });
      return;
    }
    if (pin !== confirmPin) {
      setStatusMsg({
        ok: false,
        text: isEs ? "Los PIN no coinciden." : "PINs do not match.",
      });
      return;
    }

    setBusy(true);
    try {
      await setAppPin(pin, timeoutMinutes);
      setConfig(getLockConfig());
      setPin("");
      setConfirmPin("");
      setStatusMsg({
        ok: true,
        text: isEs
          ? "Bloqueo con PIN activado en este dispositivo."
          : "PIN lock enabled on this device.",
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : isEs
            ? "No se pudo activar el bloqueo con PIN."
            : "Could not enable PIN lock.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTimeoutChange = (minutes: number) => {
    setTimeoutMinutes(minutes);
    if (config) {
      updateLockTimeout(minutes);
      setConfig(getLockConfig());
      setStatusMsg({
        ok: true,
        text: isEs ? "Tiempo de bloqueo actualizado." : "Lock timeout updated.",
      });
    }
  };

  const handleToggleBiometric = async () => {
    if (!config || busy) return;
    setStatusMsg(null);

    if (config.biometricCredentialId) {
      disableBiometricUnlock();
      setConfig(getLockConfig());
      setStatusMsg({
        ok: true,
        text: isEs ? "Desbloqueo biométrico desactivado." : "Biometric unlock disabled.",
      });
      return;
    }

    setBusy(true);
    try {
      const ok = await enableBiometricUnlock();
      setConfig(getLockConfig());
      setStatusMsg({
        ok,
        text: ok
          ? isEs
            ? "Huella / FaceID activado para este dispositivo."
            : "Biometric unlock enabled on this device."
          : isEs
          ? "No se pudo activar la biometría (cancelado o no disponible)."
          : "Could not enable biometrics (cancelled or unavailable).",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setStatusMsg(null);

    if (!isValidPin(currentPin)) {
      setStatusMsg({
        ok: false,
        text: isEs
          ? "Ingresa tu PIN actual (4 a 6 dígitos)."
          : "Enter your current PIN (4 to 6 digits).",
      });
      return;
    }

    setBusy(true);
    try {
      const res = await verifyAppPin(currentPin);
      if (!res.ok) {
        setStatusMsg({
          ok: false,
          text:
            res.lockedSeconds && res.lockedSeconds > 0
              ? isEs
                ? `Demasiados intentos. Espera ${res.lockedSeconds}s.`
                : `Too many attempts. Wait ${res.lockedSeconds}s.`
              : isEs
              ? "El PIN actual es incorrecto."
              : "Current PIN is incorrect.",
        });
        return;
      }

      disableAppLock();
      setConfig(null);
      setCurrentPin("");
      setShowDisableForm(false);
      setStatusMsg({
        ok: true,
        text: isEs ? "Bloqueo con PIN desactivado." : "PIN lock disabled.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-5 mt-5 border-t border-zinc-200/80 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <h4 className="text-sm font-bold text-zinc-950">
              {isEs ? "Bloqueo con PIN / huella" : "PIN / biometric lock"}
            </h4>
            {config && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                {isEs ? "Activo" : "Active"}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 mt-1">
            {isEs
              ? "Bloqueo de privacidad en este dispositivo. Si olvidas tu PIN, puedes cerrar sesión para entrar con tu contraseña."
              : "Privacy lock on this device. If you forget your PIN, you can sign out and log back in with your password."}
          </p>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`p-2.5 rounded-xl border text-xs ${
            statusMsg.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {!config ? (
        <form onSubmit={handleEnablePin} className="space-y-3 p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="app-lock-pin" className="block text-xs font-semibold text-zinc-700 mb-1">
                {isEs ? "Nuevo PIN (4–6 dígitos)" : "New PIN (4–6 digits)"}
              </label>
              <input
                id="app-lock-pin"
                type="password"
                inputMode="numeric"
                pattern="\d{4,6}"
                maxLength={6}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 tracking-widest focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="app-lock-pin-confirm" className="block text-xs font-semibold text-zinc-700 mb-1">
                {isEs ? "Confirmar PIN" : "Confirm PIN"}
              </label>
              <input
                id="app-lock-pin-confirm"
                type="password"
                inputMode="numeric"
                pattern="\d{4,6}"
                maxLength={6}
                required
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 tracking-widest focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="app-lock-timeout-new" className="block text-xs font-semibold text-zinc-700 mb-1">
              {isEs ? "Bloquear después de" : "Lock after"}
            </label>
            <select
              id="app-lock-timeout-new"
              value={timeoutMinutes}
              onChange={(e) => setTimeoutMinutes(Number(e.target.value))}
              className="w-full sm:w-48 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 focus:outline-none focus:border-emerald-600"
            >
              {LOCK_TIMEOUT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isEs ? opt.es : opt.en}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={busy || pin.length < 4 || confirmPin.length < 4}
            className="py-2 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{isEs ? "Activar PIN" : "Enable PIN"}</span>
          </button>
        </form>
      ) : (
        <div className="space-y-3 p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label htmlFor="app-lock-timeout-active" className="text-xs font-semibold text-zinc-800">
              {isEs ? "Bloquear tras salir de la app" : "Lock after leaving the app"}
            </label>
            <select
              id="app-lock-timeout-active"
              value={config.timeoutMinutes}
              onChange={(e) => handleTimeoutChange(Number(e.target.value))}
              className="w-full sm:w-44 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 focus:outline-none focus:border-emerald-600"
            >
              {LOCK_TIMEOUT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isEs ? opt.es : opt.en}
                </option>
              ))}
            </select>
          </div>

          {biometricSupported && (
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-zinc-200/70">
              <div className="flex items-center gap-2.5">
                <Fingerprint className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-zinc-900">
                    {isEs ? "Desbloquear con huella / FaceID" : "Unlock with fingerprint / FaceID"}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {isEs ? "Usa la biometría del dispositivo." : "Use your device biometrics."}
                  </div>
                </div>
              </div>
              <Switch
                checked={Boolean(config.biometricCredentialId)}
                onChange={() => void handleToggleBiometric()}
                disabled={busy}
                label={isEs ? "Desbloquear con huella / FaceID" : "Unlock with fingerprint / FaceID"}
              />
            </div>
          )}

          <div className="pt-3 border-t border-zinc-200/70">
            {!showDisableForm ? (
              <button
                type="button"
                onClick={() => {
                  setShowDisableForm(true);
                  setStatusMsg(null);
                }}
                className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
              >
                {isEs ? "Desactivar PIN" : "Disable PIN"}
              </button>
            ) : (
              <form onSubmit={handleDisablePin} className="space-y-2.5">
                <label htmlFor="app-lock-current-pin" className="block text-xs font-semibold text-zinc-700">
                  {isEs ? "Confirma tu PIN actual para desactivar" : "Confirm your current PIN to disable"}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="app-lock-current-pin"
                    type="password"
                    inputMode="numeric"
                    pattern="\d{4,6}"
                    maxLength={6}
                    required
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••"
                    className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 tracking-widest focus:outline-none focus:border-rose-500"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDisableForm(false);
                        setCurrentPin("");
                        setStatusMsg(null);
                      }}
                      className="px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                    >
                      {isEs ? "Cancelar" : "Cancel"}
                    </button>
                    <button
                      type="submit"
                      disabled={busy || currentPin.length < 4}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isEs ? "Confirmar" : "Confirm"}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
