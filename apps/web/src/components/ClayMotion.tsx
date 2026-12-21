"use client";

import { motion, type Transition } from "framer-motion";

export const CLAY_SPRING: Transition = {
  type: "spring",
  stiffness: 320,
  damping: 26,
  mass: 0.85,
};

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
      initial={{ opacity: 0, y: 14, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.42, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
