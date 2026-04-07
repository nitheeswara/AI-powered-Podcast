"use client";

import type { ComponentType, HTMLAttributes, MouseEvent, ReactNode } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionStyle,
} from "framer-motion";

type TiltElement = "div" | "article" | "section" | "li";

type HoverTiltCardProps = Omit<HTMLAttributes<HTMLElement>, "onMouseMove" | "onMouseLeave"> & {
  as?: TiltElement;
  children: ReactNode;
  intensity?: number;
  lift?: number;
  glow?: boolean;
};

const motionElements = {
  div: motion.div,
  article: motion.article,
  section: motion.section,
  li: motion.li,
};

const spring = { stiffness: 170, damping: 20, mass: 0.55 };

export function HoverTiltCard({
  as = "div",
  children,
  className = "",
  intensity = 7,
  lift = 1.018,
  glow = true,
  style,
  ...rest
}: HoverTiltCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const hover = useMotionValue(0);

  const rotateX = useSpring(
    useTransform(pointerY, [-0.5, 0.5], [intensity, -intensity]),
    spring
  );
  const rotateY = useSpring(
    useTransform(pointerX, [-0.5, 0.5], [-intensity, intensity]),
    spring
  );
  const scale = useSpring(useTransform(hover, [0, 1], [1, lift]), spring);
  const shadow = useTransform(
    hover,
    [0, 1],
    [
      "0 24px 64px rgba(0,0,0,0.32), inset 0 1px 0 rgba(255,231,184,0.08)",
      "0 46px 112px rgba(0,0,0,0.58), 0 0 46px rgba(245,194,107,0.13), inset 0 1px 0 rgba(255,231,184,0.18)",
    ]
  );
  const sheenX = useTransform(pointerX, [-0.5, 0.5], [18, 82]);
  const sheenY = useTransform(pointerY, [-0.5, 0.5], [14, 72]);
  const sheen = useMotionTemplate`radial-gradient(circle at ${sheenX}% ${sheenY}%, rgba(255,230,184,0.22), transparent 34%)`;

  const Component = motionElements[as] as ComponentType<any>;

  function handleMouseMove(event: MouseEvent<HTMLElement>) {
    if (shouldReduceMotion) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    pointerX.set((event.clientX - rect.left) / rect.width - 0.5);
    pointerY.set((event.clientY - rect.top) / rect.height - 0.5);
    hover.set(1);
  }

  function handleMouseLeave() {
    pointerX.set(0);
    pointerY.set(0);
    hover.set(0);
  }

  const motionStyle: MotionStyle = shouldReduceMotion
    ? { ...style }
    : {
        ...style,
        rotateX,
        rotateY,
        scale,
        boxShadow: shadow,
        transformStyle: "preserve-3d",
      };

  return (
    <Component
      {...rest}
      className={`motion-tilt-card ${className}`}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={motionStyle}
    >
      {glow ? (
        <motion.span
          aria-hidden="true"
          className="motion-tilt-sheen"
          style={{ background: sheen }}
        />
      ) : null}
      <motion.div className="motion-tilt-content">{children}</motion.div>
    </Component>
  );
}
