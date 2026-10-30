import type { Metadata } from "next";
import { APP_NAME } from "@askkevin/core";
import "@fontsource/overpass/latin-400.css";
import "@fontsource/overpass/latin-600.css";
import "@fontsource/overpass/latin-700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description:
    "Choose a restaurant in the northern Atlanta suburbs: Google rating, price tier and the official Georgia health-inspection grade side by side.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
