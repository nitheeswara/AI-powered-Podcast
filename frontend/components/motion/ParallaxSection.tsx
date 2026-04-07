"use client";

import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

type ParallaxElement = "div" | "section" | "header";

type ParallaxSectionProps = HTMLAttributes<HTMLElement> & {
  as?: ParallaxElement;
  children: ReactNode;
  layerClassName?: string;
  strength?: number;
};

let scrollTriggerRegistered = false;

function registerScrollTrigger() {
  if (!scrollTriggerRegistered) {
    gsap.registerPlugin(ScrollTrigger);
    scrollTriggerRegistered = true;
  }
}

export function ParallaxSection({
  as = "section",
  children,
  className = "",
  layerClassName = "",
  strength = 54,
  ...rest
}: ParallaxSectionProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const layer = layerRef.current;
    if (!section || !layer) {
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    registerScrollTrigger();

    if (reducedMotion) {
      gsap.set(layer, { y: 0 });
      return;
    }

    const context = gsap.context(() => {
      gsap.to(layer, {
        y: strength,
        ease: "none",
        scrollTrigger: {
          trigger: section,
          start: "top bottom",
          end: "bottom top",
          scrub: 0.65,
        },
      });
    }, section);

    return () => context.revert();
  }, [strength]);

  const Component = as;

  return (
    <Component
      {...rest}
      ref={sectionRef as never}
      className={`parallax-section ${className}`}
    >
      <div
        ref={layerRef}
        aria-hidden="true"
        className={`parallax-depth-layer ${layerClassName}`}
      />
      <div className="parallax-content">{children}</div>
    </Component>
  );
}
