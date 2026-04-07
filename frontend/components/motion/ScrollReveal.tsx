"use client";

import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

type RevealElement = "div" | "section" | "article" | "header";

type ScrollRevealProps = HTMLAttributes<HTMLElement> & {
  as?: RevealElement;
  children: ReactNode;
  delay?: number;
  duration?: number;
  start?: string;
  y?: number;
  z?: number;
  rotateX?: number;
  once?: boolean;
};

let scrollTriggerRegistered = false;

function registerScrollTrigger() {
  if (!scrollTriggerRegistered) {
    gsap.registerPlugin(ScrollTrigger);
    scrollTriggerRegistered = true;
  }
}

export function ScrollReveal({
  as = "div",
  children,
  className = "",
  delay = 0,
  duration = 0.85,
  start = "top 86%",
  y = 34,
  z = -24,
  rotateX = 4,
  once = true,
  ...rest
}: ScrollRevealProps) {
  const elementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) {
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    registerScrollTrigger();

    if (reducedMotion) {
      gsap.set(element, { autoAlpha: 1, clearProps: "transform,filter" });
      return;
    }

    const context = gsap.context(() => {
      gsap.fromTo(
        element,
        {
          autoAlpha: 0,
          y,
          z,
          rotateX,
          filter: "saturate(0.82) brightness(0.9)",
          transformPerspective: 1200,
          transformOrigin: "center top",
        },
        {
          autoAlpha: 1,
          y: 0,
          z: 0,
          rotateX: 0,
          filter: "saturate(1) brightness(1)",
          duration,
          delay,
          ease: "power3.out",
          scrollTrigger: {
            trigger: element,
            start,
            toggleActions: once ? "play none none none" : "play none none reverse",
          },
        }
      );
    }, element);

    return () => context.revert();
  }, [delay, duration, once, rotateX, start, y, z]);

  const Component = as;

  return (
    <Component
      {...rest}
      ref={elementRef as never}
      className={`gsap-scroll-reveal ${className}`}
    >
      {children}
    </Component>
  );
}
