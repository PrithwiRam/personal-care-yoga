import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth/auth-context";
import { PwaAndNetworkShell } from "@/components/shared/pwa-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal Care Yoga",
  description:
    "Personal Care Yoga studio attendance, session timing, and 12-class monthly membership portal.",
  applicationName: "Personal Care Yoga",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Personal Care Yoga",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#557659",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col text-[#263328]">
        <AuthProvider>
          <PwaAndNetworkShell />
          <div className="flex-1 flex flex-col">{children}</div>
          <Toaster
            position="top-center"
            richColors
            toastOptions={{
              style: {
                borderRadius: "1rem",
                borderColor: "#B3C4B1",
                backgroundColor: "#F4ECE0",
                color: "#263328",
                boxShadow: "0 10px 30px -8px rgba(38, 51, 40, 0.18)",
              },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
