"use client";

import { motion } from "framer-motion";

type ShimmerCardProps = {
  className?: string;
  lines?: number;
};

export function ShimmerCard({ className = "", lines = 3 }: ShimmerCardProps) {
  return (
    <motion.div
      className={`premium-skeleton-card motion-shimmer-card ${className}`}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="flex items-center gap-2" aria-hidden="true">
        {Array.from({ length: 9 }, (_, index) => (
          <motion.span
            key={index}
            className="motion-eq-bar"
            animate={{ scaleY: [0.35, 1, 0.48] }}
            transition={{
              duration: 0.92,
              repeat: Infinity,
              repeatType: "mirror",
              delay: index * 0.06,
              ease: "easeInOut",
            }}
          />
        ))}
      </div>

      <div className="mt-6 space-y-3">
        {Array.from({ length: lines }, (_, index) => (
          <span
            key={index}
            className={`block h-3 rounded-full bg-amber-100/10 ${index === lines - 1 ? "w-2/3" : "w-full"}`}
          />
        ))}
      </div>
    </motion.div>
  );
}
