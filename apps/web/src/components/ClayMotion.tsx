"use client";

import { motion, type Transition } from "framer-motion";

export const CLAY_SPRING: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 32,
  mass: 0.85,
};

export const CLAY_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function ClayReveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: CLAY_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
