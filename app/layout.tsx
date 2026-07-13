import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WeatherHQ — Model Board (KRDU)",
  description:
    "Daily high/low temperature guidance from 5 models for KRDU, pulled at 2 PM ET.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
