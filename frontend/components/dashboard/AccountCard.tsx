"use client";

import { useState } from "react";
import type { AccountItem } from "./types";
import { availableFunds, formatMoney, currencySymbol } from "@/lib/money";
import { getCardSkin, detectNetwork, lastFour, type CardSkin } from "./cardSkins";

function NetworkMark({ network, color }: { network: ReturnType<typeof detectNetwork>; color: string }) {
  if (network === "visa") return <span style={{ color, fontStyle: "italic", fontWeight: 700, letterSpacing: ".04em" }}>VISA</span>;
  if (network === "mastercard")
    return (
      <svg aria-label="Mastercard" role="img" width={36} height={36} viewBox="0 0 48 48">
        <path fill="#ff9800" d="M32 10A14 14 0 1 0 32 38A14 14 0 1 0 32 10Z" />
        <path fill="#d50000" d="M16 10A14 14 0 1 0 16 38A14 14 0 1 0 16 10Z" />
        <path fill="#ff3d00" d="M18,24c0,4.755,2.376,8.95,6,11.48c3.624-2.53,6-6.725,6-11.48s-2.376-8.95-6-11.48 C20.376,15.05,18,19.245,18,24z" />
      </svg>
    );
  if (network === "amex") return <span style={{ color, fontWeight: 700, fontSize: 11 }}>AMEX</span>;
  return null;
}

const FACE =
  "absolute inset-0 rounded-2xl overflow-hidden backface-hidden shadow-[rgba(0,0,0,0.4)_0px_2px_2px,rgba(0,0,0,0.3)_0px_7px_13px_-3px,rgba(0,0,0,0.2)_0px_-1px_0px_inset]";

/**
 * Tarjeta plástica (crédito/débito) que se voltea como una real: al pasar el mouse o con el teclado;
 * sin onClick (ej. en el detalle), tocarla también la voltea. Basada en el componente FlipCreditCard.
 */
function FlipPlasticCard({ acc, skin, onClick }: { acc: AccountItem; skin: CardSkin; onClick?: () => void }) {
  const [flipped, setFlipped] = useState(false);
  const network = detectNetwork(acc);
  const l4 = lastFour(acc);
  const isCredit = acc.type === "credit_card";
  const avail = availableFunds(acc);
  const availText = formatMoney(isFinite(avail) ? avail : acc.balance, acc.currency);
  const limit = Number(acc.creditLimit) || 0;

  return (
    <button
      type="button"
      onClick={onClick ?? (() => setFlipped((f) => !f))}
      aria-label={`${skin.issuer} ${acc.name}${l4 ? ` terminada en ${l4}` : ""}. ${isCredit ? "Crédito disponible" : "Disponible"}: ${availText}`}
      className="group relative block w-full aspect-[1.586] perspective-[1000px] text-left cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600"
    >
      <div
        className={`relative w-full h-full transform-3d transition-transform duration-700 motion-reduce:transition-none group-hover:rotate-y-180 group-focus-visible:rotate-y-180 ${
          flipped ? "rotate-y-180" : ""
        }`}
        style={{ color: skin.fg }}
      >
        {/* Frente */}
        <div className={`${FACE} p-4 flex flex-col justify-between`} style={{ background: skin.background }}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- imágenes de 50px, no necesitan optimización */}
              <img src="/cards/chip.png" alt="" width={28} height={28} className="w-7 h-7" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/cards/contactless.png" alt="" width={20} height={20} className="w-5 h-5 opacity-90" />
            </div>
            <span className="text-right min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-[.2em] truncate" style={{ color: skin.accent }}>
                {skin.issuer}
              </span>
              <span className="block text-[11px] font-bold uppercase tracking-wider" style={{ color: skin.sub }}>
                {isCredit ? "Crédito" : "Débito"}
              </span>
            </span>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-widest" style={{ color: skin.sub }}>
              {isCredit ? "Crédito disponible" : "Disponible"}
            </div>
            <div className="text-[19px] font-semibold leading-tight">{availText}</div>
          </div>

          <div>
            <div className="font-bold text-[12px] tracking-[.14em]">{l4 ? `•••• •••• •••• ${l4}` : "•••• •••• •••• ••••"}</div>
            <div className="flex items-center justify-between gap-2 h-5">
              <div className="text-[11px] font-bold uppercase truncate min-w-0">{acc.name}</div>
              <span className="shrink-0 flex items-center h-5 [&_svg]:h-6 [&_svg]:w-6">
                <NetworkMark network={network} color={skin.accent} />
              </span>
            </div>
          </div>
        </div>

        {/* Reverso */}
        <div aria-hidden="true" className={`${FACE} rotate-y-180 flex flex-col`} style={{ background: skin.background }}>
          <div className="mt-[9%] h-[17%] w-full bg-[repeating-linear-gradient(45deg,#303030,#303030_10px,#202020_10px,#202020_20px)]" />
          <div className="mt-[7%] mx-[5%] flex items-center gap-2">
            <div className="h-6 flex-1 rounded-[3px] bg-[repeating-linear-gradient(90deg,#ffffff,#ffffff_6px,#ececec_6px,#ececec_12px)]" />
            <div className="h-6 w-14 rounded-[3px] bg-[#ffffff] flex items-center justify-center font-bold italic text-[#000000] text-sm">
              ***
            </div>
          </div>
          <div className="mt-auto px-5 pb-4 text-[11px] space-y-0.5" style={{ color: skin.sub }}>
            {isCredit && limit > 0 ? (
              <>
                <div>
                  Límite: <span style={{ color: skin.fg }} className="font-semibold">{formatMoney(limit, acc.currency)}</span>
                </div>
                <div>
                  Consumido: <span style={{ color: skin.fg }} className="font-semibold">{formatMoney(acc.balance, acc.currency)}</span>
                </div>
              </>
            ) : (
              <div className="font-semibold uppercase tracking-wider">{acc.name}</div>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}

/** Tarjeta visual estilo físico. Muestra solo el monto disponible. */
/**
 * Efectivo con forma de billete: marco doble con esquinas cóncavas y medallón central con el símbolo.
 * El SVG usa la misma proporción que la tarjeta (1.586), así se estira sin deformar las esquinas.
 */
function BanknoteCard({ acc, skin, onClick }: { acc: AccountItem; skin: CardSkin; onClick?: () => void }) {
  const line = skin.accent;
  const symbol = currencySymbol(acc.currency);
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: skin.background, color: skin.fg }}
      className="relative text-left w-full aspect-[1.586] rounded-2xl overflow-hidden shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all cursor-pointer"
    >
      <svg aria-hidden="true" viewBox="0 0 317 200" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        <rect x="9" y="9" width="299" height="182" rx="6" fill="none" stroke={line} strokeOpacity=".55" strokeWidth="3" />
        <path
          d="M38 24 H279 A14 14 0 0 0 293 38 V162 A14 14 0 0 0 279 176 H38 A14 14 0 0 0 24 162 V38 A14 14 0 0 0 38 24 Z"
          fill="none"
          stroke={line}
          strokeOpacity=".45"
          strokeWidth="2.5"
        />
        <circle cx="158.5" cy="100" r="44" fill="#ffffff" fillOpacity=".07" stroke={line} strokeOpacity=".6" strokeWidth="3" />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-between py-[9%] px-[11%]">
        <div className="w-full flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-[.25em]" style={{ color: skin.sub }}>
          <span>{symbol}</span>
          <span className="truncate min-w-0">{acc.name || skin.issuer}</span>
          <span>{symbol}</span>
        </div>
        <span className="text-[26px] font-black leading-none" style={{ color: skin.accent }}>
          {symbol}
        </span>
        <span className="text-[17px] font-semibold leading-none tracking-tight">{formatMoney(acc.balance, acc.currency)}</span>
      </div>
    </button>
  );
}

export default function AccountCard({ acc, onClick }: { acc: AccountItem; onClick?: () => void }) {
  const skin = getCardSkin(acc);
  // El chip solo lo tienen las tarjetas plásticas (crédito/débito): esas se voltean como una tarjeta real
  if (skin.chip) return <FlipPlasticCard acc={acc} skin={skin} onClick={onClick} />;
  if (skin.kind === "cash") return <BanknoteCard acc={acc} skin={skin} onClick={onClick} />;

  const network = detectNetwork(acc);
  const l4 = lastFour(acc);
  const avail = availableFunds(acc);
  const isCredit = acc.type === "credit_card";
  const availLabel = isCredit ? "Crédito disponible" : "Disponible";
  const availText = isFinite(avail) ? formatMoney(avail, acc.currency) : formatMoney(acc.balance, acc.currency);

  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: skin.background, color: skin.fg }}
      className="relative text-left w-full aspect-[1.586] rounded-2xl p-5 flex flex-col justify-between overflow-hidden shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all cursor-pointer"
    >
      {/* Encabezado: emisor + tipo */}
      <div className="flex items-start justify-between gap-2">
        <span className="text-[15px] font-semibold tracking-wide truncate min-w-0" style={{ color: skin.accent }}>
          {skin.issuer}
        </span>
        <span className="text-[11px] shrink-0" style={{ color: skin.sub }}>
          {isCredit ? "Crédito" : acc.type === "savings" ? "Meta de ahorro" : acc.type === "wallet" ? "Digital" : "Cuenta"}
        </span>
      </div>

      <div className="h-7" />

      {/* Disponible + número/red */}
      <div>
        <div className="text-[11px] uppercase tracking-widest" style={{ color: skin.sub }}>
          {availLabel}
        </div>
        <div className="text-[21px] font-semibold leading-tight">{availText}</div>
        <div className="flex items-center justify-between mt-1.5 min-h-[18px]">
          <span className="text-[12px] tracking-[.14em]" style={{ color: skin.sub }}>
            {l4 ? `•••• ${l4}` : acc.name}
          </span>
          <NetworkMark network={network} color={skin.accent} />
        </div>
      </div>
    </button>
  );
}
