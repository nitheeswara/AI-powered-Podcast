"use client";

import { Children, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";

type StaggerElement = "div" | "section" | "ul";

type StaggerGroupProps = {
  as?: StaggerElement;
  children: ReactNode;
  className?: string;
  itemClassName?: string;
  delay?: number;
  stagger?: number;
};

const motionElements = {
  div: motion.div,
  section: motion.section,
  ul: motion.ul,
};

export function StaggerGroup({
  as = "div",
  children,
  className = "",
  itemClassName = "",
  delay = 0.04,
  stagger = 0.08,
}: StaggerGroupProps) {
  const shouldReduceMotion = useReducedMotion();
  const Component = motionElements[as];

  return (
    <Component
      className={className}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.16 }}
      variants={{
        hidden: {},
        show: {
          transition: {
            delayChildren: shouldReduceMotion ? 0 : delay,
            staggerChildren: shouldReduceMotion ? 0 : stagger,
          },
        },
      }}
    >
      {Children.map(children, (child) => (
        <motion.div
          className={itemClassName}
          variants={{
            hidden: shouldReduceMotion
              ? { opacity: 1 }
              : { opacity: 0, y: 24, z: -18, rotateX: 4 },
            show: {
              opacity: 1,
              y: 0,
              z: 0,
              rotateX: 0,
              transition: { duration: 0.62, ease: [0.22, 1, 0.36, 1] },
            },
          }}
        >
          {child}
        </motion.div>
      ))}
    </Component>
  );
}
