"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Film, Home, Terminal } from "lucide-react";
import { playUiSound } from "@/lib/sounds";
import { AuthButton } from "./AuthButton";
import { ByokButton } from "./ByokButton";
import { CLAY_SPRING } from "./ClayMotion";
import { LexicLogo } from "./LexicLogo";
import { SoundToggle } from "./SoundToggle";

const NAV_ITEMS = [
  { id: "studio", label: "Studio", href: "#studio", icon: Home },
  { id: "showcase", label: "Showcase", href: "#showcase", icon: Film },
  { id: "cli", label: "CLI", href: "#cli", icon: Terminal },
] as const;

export function StudioHeader() {
  const [active, setActive] = useState<string>("studio");

  return (
    <header className="mb-10 flex items-center justify-between gap-3 sm:mb-12">
      <Link
        href="/"
        onClick={() => {
          setActive("studio");
          playUiSound("click");
        }}
        className="group flex items-center gap-2.5"
      >
        <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.94 }}>
          <LexicLogo className="h-11 w-11 rounded-[14px] shadow-[6px_10px_20px_rgba(108,92,231,0.28)]" />
        </motion.div>
        <span className="text-xl font-extrabold tracking-[-0.03em] text-[#25234a]">
          Lexic
        </span>
      </Link>

      {/* Signature segmented white clay dock (Home | Stats | Profile style) */}
      <nav
        aria-label="Primary navigation"
        className="clay-dock hidden items-center gap-1.5 sm:flex"
      >
        {NAV_ITEMS.map(({ id, label, href, icon: Icon }) => {
          const isActive = active === id;
          return (
            <a
              key={id}
              href={href}
              onClick={() => {
                setActive(id);
                playUiSound("toggle");
              }}
              className="relative flex flex-col items-center justify-center rounded-[20px] px-5 py-2 text-[11px] font-extrabold text-[#25234a]"
            >
              {isActive && (
                <motion.span
                  layoutId="dock-active"
                  transition={CLAY_SPRING}
                  className="clay-sky absolute inset-0 rounded-[20px]"
                />
              )}
              <Icon className="relative z-10 mb-0.5 h-4 w-4" />
              <span className="relative z-10">{label}</span>
            </a>
          );
        })}
      </nav>

      <div className="flex items-center gap-2">
        <ByokButton />
        <AuthButton />
        <SoundToggle />
      </div>
    </header>
  );
}
