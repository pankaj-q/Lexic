"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Volume2, VolumeX } from "lucide-react";
import {
  ensureAudioUnlocked,
  isSoundEnabled,
  playUiSound,
  setSoundEnabled,
} from "@/lib/sounds";

export function SoundToggle() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    ensureAudioUnlocked();
    setEnabled(isSoundEnabled());
  }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    setSoundEnabled(next);
    if (next) playUiSound("toggle");
  }

  return (
    <motion.button
      type="button"
      onClick={toggle}
      whileHover={{ y: -1.5 }}
      whileTap={{ scale: 0.94 }}
      className={`inline-flex h-11 w-11 items-center justify-center rounded-[16px] transition-all sm:w-auto sm:gap-2 sm:px-4 ${
        enabled ? "clay-lavender" : "clay-white text-[#68668a]"
      }`}
      title={enabled ? "Mute UI sounds (13%)" : "Enable UI sounds (13%)"}
      aria-label={enabled ? "Mute UI sounds" : "Enable UI sounds"}
    >
      {enabled ? (
        <Volume2 className="h-4 w-4 text-[#271f54]" />
      ) : (
        <VolumeX className="h-4 w-4 text-[#68668a]" />
      )}
      <span className="hidden text-xs font-extrabold sm:inline">
        {enabled ? "Sound" : "Muted"}
      </span>
    </motion.button>
  );
}
