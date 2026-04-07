"use client";

import { motion } from "framer-motion";

export type StageState = "waiting" | "active" | "done";

type StageItem = {
  label: string;
  icon?: string;
  state: StageState;
};

type AnimatedStageTrackerProps = {
  stages: StageItem[];
  className?: string;
};

function getStageTone(state: StageState) {
  if (state === "active") {
    return "border-amber-300/40 bg-amber-500/14 text-amber-50 shadow-[0_0_32px_rgba(245,194,107,0.18)]";
  }

  if (state === "done") {
    return "border-emerald-300/25 bg-emerald-500/10 text-emerald-100";
  }

  return "border-white/10 bg-black/25 text-zinc-400";
}

function getDotTone(state: StageState) {
  if (state === "active") {
    return "bg-amber-300 shadow-[0_0_18px_rgba(245,194,107,0.8)]";
  }

  if (state === "done") {
    return "bg-emerald-300 shadow-[0_0_14px_rgba(52,211,153,0.45)]";
  }

  return "bg-zinc-700";
}

export function AnimatedStageTracker({ stages, className = "" }: AnimatedStageTrackerProps) {
  return (
    <motion.div
      className={`stage-tracker ${className}`}
      initial="hidden"
      animate="show"
      variants={{
        hidden: {},
        show: { transition: { staggerChildren: 0.07 } },
      }}
    >
      {stages.map((stage) => (
        <motion.div
          key={stage.label}
          className={`stage-tracker-item ${getStageTone(stage.state)}`}
          variants={{
            hidden: { opacity: 0, y: 12, scale: 0.985 },
            show: { opacity: 1, y: 0, scale: 1 },
          }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex min-w-0 items-center gap-3">
            {stage.icon ? <span className="text-xl">{stage.icon}</span> : null}
            <span className="truncate font-medium">{stage.label}</span>
          </div>
          <motion.span
            className={`h-2.5 w-2.5 rounded-full ${getDotTone(stage.state)}`}
            animate={stage.state === "active" ? { scale: [1, 1.45, 1], opacity: [0.78, 1, 0.78] } : undefined}
            transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
          />
        </motion.div>
      ))}
    </motion.div>
  );
}
