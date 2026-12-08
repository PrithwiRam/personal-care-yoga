import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Personal Care Yoga",
    short_name: "PersonalCareYoga",
    description:
      "Personal Care Yoga studio attendance, session timing, and membership tracker.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#E5D9C3",
    theme_color: "#557659",
    icons: [
      {
        src: "/icons/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
