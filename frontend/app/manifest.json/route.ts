import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const themeCookie = request.cookies.get("fydry_theme")?.value;
  const secChTheme = request.headers.get("sec-ch-prefers-color-scheme");
  const isDark = themeCookie === "dark" || secChTheme === "dark";

  const manifest = {
    name: "FyDry",
    short_name: "FyDry",
    description: "Plataforma de gestión financiera minimalista y presupuesto inteligente.",
    start_url: "/",
    display: "standalone",
    background_color: isDark ? "#09090b" : "#ffffff",
    theme_color: isDark ? "#09090b" : "#ffffff",
    icons: [
      {
        src: isDark ? "/logo_blanco_fondo_negro.png" : "/logo_negro_fondo_blanco.png",
        sizes: "192x192 512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
    shortcuts: [
      {
        name: "Registrar gasto",
        short_name: "Nuevo gasto",
        description: "Abre el registro rápido de gastos en FyDry",
        url: "/dashboard?action=new-expense",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };

  return NextResponse.json(manifest, {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
}
