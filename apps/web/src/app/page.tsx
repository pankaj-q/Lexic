import { ClayReveal } from "@/components/ClayMotion";
import { ClayUploadStudio } from "@/components/ClayUploadStudio";
import { StudioHeader } from "@/components/StudioHeader";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-[1000px] px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
      <StudioHeader />

      <ClayReveal className="mb-10 text-center">
        <div className="clay-white mb-5 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-extrabold text-[#25234a]">
          <span className="clay-orb-mint h-2.5 w-2.5 rounded-full" />
          <span>English · Hindi · Hinglish</span>
        </div>
        <h1 className="mx-auto max-w-[700px] text-[clamp(2.1rem,5.2vw,3.5rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-[#25234a]">
          Drop a podcast. Give a command. Get viral shorts.
        </h1>
        <p className="mx-auto mt-4 max-w-[540px] text-[15px] font-medium leading-relaxed text-[#68668a] sm:text-base">
          No timelines. No manual editing. Lexic cuts 30–60s hooks with animated
          captions, zooms, and filters — ready for your approval.
        </p>
      </ClayReveal>

      <ClayUploadStudio />

      <footer className="mt-16 flex flex-col items-center justify-between gap-2 text-xs font-semibold text-[#8583a3] sm:flex-row">
        <span>Lexic Studio</span>
        <span>Command-driven AI short-video editor</span>
      </footer>
    </main>
  );
}
