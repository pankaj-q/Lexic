import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@500;600;700;800&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
        />
      </head>
      <body className="font-sans antialiased text-[#25234a] selection:bg-violet-200">
        {children}
      </body>
    </html>
  );
}
