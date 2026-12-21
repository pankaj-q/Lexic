import type { Metadata } from "next";
import { Noto_Sans_Devanagari, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-jakarta",
});

const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-devanagari",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://lexic.bpankaj.online"),
  title: "Lexic",
  description:
    "Drop a podcast, interview, or talking-head video. Give one command. Get viral 9:16 shorts with Hindi, English & Hinglish captions.",
  openGraph: {
    title: "Lexic — AI Short Video Editor",
    description:
      "Drop a podcast, give a command, get viral 9:16 shorts with English, Hindi & Hinglish captions.",
    url: "https://lexic.bpankaj.online",
    siteName: "Lexic",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${devanagari.variable}`}>
      <body className="font-sans antialiased text-clay-ink selection:bg-violet-200">
        {children}
      </body>
    </html>
  );
}
