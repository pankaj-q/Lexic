import Link from "next/link";
import { Sparkles } from "lucide-react";
import { ClayUploadStudio } from "@/components/ClayUploadStudio";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-4xl px-5 pb-20 pt-8 sm:px-8">
      <header className="mb-12 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="clay-btn-primary flex h-10 w-10 items-center justify-center">
            <Sparkles className="h-5 w-5" />
          </span>
          <span className="text-xl font-extrabold tracking-tight text-clay-ink">
            Lexic
          </span>
        </Link>
        <nav className="flex items-center gap-2">
          <a
            href="#how-it-works"
            className="clay-pill px-4 py-2 text-xs font-bold text-clay-muted hover:text-clay-ink"
          >
            How it works
          </a>
          <a
            href="#npm"
            className="clay-pill px-4 py-2 text-xs font-bold text-clay-muted hover:text-clay-ink"
          >
            npm CLI
          </a>
        </nav>
      </header>

      <section className="mb-10 text-center">
        <div className="clay-pill mb-5 inline-flex items-center gap-2 px-4 py-1.5 text-xs font-bold text-clay-accentDark">
          <span>Phase 1</span>
          <span className="h-1.5 w-1.5 rounded-full bg-clay-mint" />
          <span>English · Hindi · Hinglish</span>
        </div>
        <h1 className="mx-auto max-w-2xl text-4xl font-extrabold leading-tight tracking-tight text-clay-ink sm:text-5xl">
          Drop a podcast. Give a command. Get viral shorts.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-clay-muted">
          No timelines. No manual tweaking. Lexic cuts your talking-head videos
          into 30–60s hooks with animated captions, zooms, and filters — ready
          for your approval.
        </p>
      </section>

      <ClayUploadStudio />
    </main>
  );
}
