"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword } from "firebase/auth";

import { auth } from "@/lib/firebase";
import { HoverTiltCard } from "@/components/motion/HoverTiltCard";
import { PageTransition } from "@/components/motion/PageTransition";
import { ParallaxSection } from "@/components/motion/ParallaxSection";
import { StaggerGroup } from "@/components/motion/StaggerGroup";

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "Registration failed. Please try again.";
}

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);

    try {
      await createUserWithEmailAndPassword(auth, email.trim(), password);
      router.push("/dashboard");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="cinematic-page">
      <span className="cinematic-aura left-10 top-16 h-64 w-64" aria-hidden="true" />
      <span className="cinematic-aura bottom-10 right-10 h-72 w-72 bg-amber-400/15" aria-hidden="true" />
      <PageTransition className="cinematic-auth-grid">
        <ParallaxSection as="section" className="hidden lg:block" strength={36}>
          <span className="cinematic-kicker">Creator Onboarding</span>
          <h1 className="mt-8 max-w-3xl text-5xl font-black tracking-[-0.06em] text-white xl:text-7xl">
            Open a luxury AI broadcast room in seconds.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-300">
            Build episodes with a tactile vintage console for scripts, voices, avatars, playback, and video rendering.
          </p>
          <StaggerGroup className="mt-10 grid max-w-2xl gap-4 sm:grid-cols-3" itemClassName="h-full">
            {["Create", "Direct", "Publish"].map((label) => (
              <HoverTiltCard key={label} className="premium-panel h-full px-4 py-5" intensity={5}>
                <div className="status-pulse mb-5" />
                <p className="text-sm font-semibold text-white">{label}</p>
                <p className="mt-2 text-xs leading-5 text-zinc-500">Studio workflow</p>
              </HoverTiltCard>
            ))}
          </StaggerGroup>
        </ParallaxSection>

        <HoverTiltCard as="section" className="premium-card w-full p-8 sm:p-10" intensity={4}>
          <div className="mb-8 text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-orange-700 to-amber-950 text-xl font-black text-[#1b1008] shadow-2xl shadow-black/40 ring-1 ring-amber-100/30">
              P
            </div>
            <p className="eyebrow">Start Podcaste</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">Create Account</h1>
            <p className="mt-3 text-zinc-400">Join AI Podcast Studio and start creating.</p>
          </div>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <label className="text-sm font-medium text-zinc-200" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="premium-input w-full"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-zinc-200" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="premium-input w-full"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-zinc-200" htmlFor="confirmPassword">
                Confirm Password
              </label>
              <input
                id="confirmPassword"
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="premium-input w-full"
              />
            </div>

            {errorMessage ? (
              <div className="rounded-2xl border border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 shadow-lg shadow-rose-950/20">
                {errorMessage}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting}
              className="premium-button w-full"
            >
              {isSubmitting ? (
                <span className="status-pulse" aria-hidden="true" />
              ) : null}
              <span>{isSubmitting ? "Creating Account..." : "Register"}</span>
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-zinc-400">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-amber-200 hover:text-amber-100">
              Log in
            </Link>
          </p>
        </HoverTiltCard>
      </PageTransition>
    </main>
  );
}
