import type { MetadataRoute } from "next";

const siteUrl = "https://fydry-dary.vercel.app";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  return [
    {
      url: `${siteUrl}/`,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${siteUrl}/calculadoras`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/calculadoras/impuesto-dgii-015`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${siteUrl}/calculadoras/pago-minimo-tarjeta`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${siteUrl}/calculadoras/cuota-prestamo`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.85,
    },
  ];
}
