"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";

import { auth } from "@/lib/firebase";
import { HoverTiltCard } from "@/components/motion/HoverTiltCard";
import { PageTransition } from "@/components/motion/PageTransition";
import { ParallaxSection } from "@/components/motion/ParallaxSection";
import { StaggerGroup } from "@/components/motion/StaggerGroup";

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "Login failed. Please try again.";
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      router.push("/dashboard");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="cinematic-page">
      <span className="cinematic-aura left-8 top-20 h-60 w-60" aria-hidden="true" />
      <span className="cinematic-aura bottom-8 right-8 h-72 w-72 bg-amber-400/15" aria-hidden="true" />
      <PageTransition className="cinematic-auth-grid">
        <ParallaxSection as="section" className="hidden lg:block" strength={36}>
          <span className="cinematic-kicker">Podcaste Studio</span>
          <h1 className="mt-8 max-w-3xl text-5xl font-black tracking-[-0.06em] text-white xl:text-7xl">
            Produce AI podcasts from a vintage broadcast console.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-300">
            Script, voice, render, and review episodes inside a warm analog studio built for launch-day demos.
          </p>
          <StaggerGroup className="mt-10 grid max-w-2xl gap-4 sm:grid-cols-3" itemClassName="h-full">
            {["Script Lab", "Voice Mix", "Video Render"].map((label) => (
              <HoverTiltCard key={label} className="premium-panel h-full px-4 py-5" intensity={5}>
                <div className="status-pulse mb-5" />
                <p className="text-sm font-semibold text-white">{label}</p>
                <p className="mt-2 text-xs leading-5 text-zinc-500">Ready pipeline</p>
              </HoverTiltCard>
            ))}
          </StaggerGroup>
        </ParallaxSection>

        <HoverTiltCard as="section" className="premium-card w-full p-8 sm:p-10" intensity={4}>
          <div className="mb-8 text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-orange-700 to-amber-950 text-xl font-black text-[#1b1008] shadow-2xl shadow-black/40 ring-1 ring-amber-100/30">
              P
            </div>
            <p className="eyebrow">Secure Studio Access</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">Welcome Back</h1>
            <p className="mt-3 text-zinc-400">Sign in to continue to your AI Podcast Studio.</p>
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
                value={password}
                onChange={(event) => setPassword(event.target.value)}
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
              <span>{isSubmitting ? "Signing In..." : "Login"}</span>
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-zinc-400">
            Need an account?{" "}
            <Link href="/register" className="font-semibold text-amber-200 hover:text-amber-100">
              Register
            </Link>
          </p>
        </HoverTiltCard>
      </PageTransition>
    </main>
  );
}
