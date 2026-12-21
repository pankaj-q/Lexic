"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Volume2, VolumeX } from "lucide-react";
import { isSoundEnabled, playUiSound, setSoundEnabled } from "@/lib/sounds";

export function SoundToggle() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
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
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.96 }}
      className="clay-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-clay-muted hover:text-clay-ink"
      title={enabled ? "Mute subtle UI sounds (12%)" : "Enable subtle UI sounds"}
      aria-label={enabled ? "Mute UI sounds" : "Enable UI sounds"}
    >
      {enabled ? (
        <Volume2 className="h-3.5 w-3.5 text-clay-accent" />
      ) : (
        <VolumeX className="h-3.5 w-3.5" />
      )}
      <span className="hidden sm:inline">{enabled ? "Sound" : "Muted"}</span>
    </motion.button>
  );
}
