import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BackhaulLoop",
    short_name: "BackhaulLoop",
    description: "Fill every empty return trip: match an empty delivery van's drive home with a neighbouring business's waiting delivery.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#17191d",
    theme_color: "#17191d",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Live simulator", url: "/dashboard/simulator" },
      { name: "My loops", url: "/dashboard/loops" },
      { name: "Help center", url: "/dashboard/help" },
    ],
  };
}
