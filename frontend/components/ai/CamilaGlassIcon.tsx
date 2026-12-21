// Ícono de Camila estilo "vidrio líquido": burbuja flotante con ojos que parpadean
export default function CamilaGlassIcon() {
  return (
    <span
      aria-hidden="true"
      className="relative block w-full h-full rounded-full overflow-hidden backdrop-blur-md"
      style={{
        background:
          "radial-gradient(circle at 35% 28%, rgba(255,255,255,.75), rgba(170,198,252,.55) 45%, rgba(95,135,240,.75) 100%)",
        boxShadow:
          "inset 0 2px 4px rgba(255,255,255,.85), inset 0 -5px 10px rgba(45,80,200,.35), 0 0 0 1px rgba(255,255,255,.7)",
      }}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
        <defs>
          <filter id="camila-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
        </defs>
        {/* Brillos del vidrio */}
        <ellipse cx="33" cy="26" rx="13" ry="7" fill="#ffffff" opacity=".7" transform="rotate(-30 33 26)" />        {/* Ojos */}
        <g className="camila-blink">
          <ellipse cx="39" cy="54" rx="8" ry="11" fill="#ffffff" filter="url(#camila-glow)" />
          <ellipse cx="61" cy="54" rx="8" ry="11" fill="#ffffff" filter="url(#camila-glow)" />
          <ellipse cx="39" cy="54" rx="7" ry="10" fill="#ffffff" />
          <ellipse cx="61" cy="54" rx="7" ry="10" fill="#ffffff" />
        </g>
      </svg>
    </span>
  );
}
