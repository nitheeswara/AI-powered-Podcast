"use client";

import Link from "next/link";
import { FormEvent, Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { createSession, type SessionMode } from "@/lib/api";

type CreateSessionResponse = {
  session_id?: string;
  detail?: unknown;
  message?: string;
};

function normalizeMode(mode: string | null): SessionMode {
  return mode === "live_guest" ? "live_guest" : "voice_chat";
}

function getModeLabel(mode: SessionMode): string {
  return mode === "live_guest" ? "Live Guest" : "Voice Chat";
}

function getModeDescription(mode: SessionMode): string {
  return mode === "live_guest"
    ? "An AI host will interview you as the expert guest."
    : "Speak with an AI co-host and build the conversation together.";
}

function getErrorMessage(payload: unknown): string {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  if (payload && typeof payload === "object") {
    const data = payload as Record<string, unknown>;

    if (typeof data.message === "string" && data.message.trim()) {
      return data.message;
    }

    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }

    if (data.detail && typeof data.detail === "object") {
      const detail = data.detail as Record<string, unknown>;
      if (typeof detail.message === "string" && detail.message.trim()) {
        return detail.message;
      }
    }
  }

  return "Could not start the session. Please try again.";
}

function SessionPageFallback() {
  return (
    <main className="cinematic-page">
      <div className="cinematic-narrow max-w-2xl">
        <div className="mb-5">
          <Link
            href="/dashboard"
            className="premium-button-secondary px-4 py-2.5 text-sm"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Dashboard</span>
          </Link>
        </div>

        <div className="flex min-h-[calc(100vh-6rem)] items-center justify-center">
          <div className="premium-loader flex items-center gap-3 text-zinc-200">
            <span className="status-pulse" aria-hidden="true" />
            <span>Loading session setup...</span>
          </div>
        </div>
      </div>
    </main>
  );
}

function NewSessionForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mode = normalizeMode(searchParams.get("mode"));

  const [topic, setTopic] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const modeLabel = useMemo(() => getModeLabel(mode), [mode]);
  const modeDescription = useMemo(() => getModeDescription(mode), [mode]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = (await createSession({
        topic: topic.trim(),
        mode,
      })) as CreateSessionResponse;

      if (!response?.session_id) {
        throw new Error(getErrorMessage(response));
      }

      router.push(`/sessions/${response.session_id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not start the session. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="cinematic-page">
      <div className="cinematic-narrow max-w-2xl">
        <div className="mb-5">
          <Link
            href="/dashboard"
            className="premium-button-secondary px-4 py-2.5 text-sm"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Dashboard</span>
          </Link>
        </div>

        <section className="studio-console reveal-up w-full p-8 sm:p-10">
          <div className="mb-8 flex flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-[1.5rem] bg-gradient-to-br from-violet-500/35 to-cyan-400/20 text-3xl ring-1 ring-violet-300/25">
              <span aria-hidden="true">{mode === "live_guest" ? "\uD83C\uDF99\uFE0F" : "\uD83C\uDFA4"}</span>
            </div>
            <div className="premium-chip border-violet-300/25 bg-violet-500/10 text-violet-100">
              {modeLabel}
            </div>
            <h1 className="mt-5 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Start a New Session
            </h1>
            <p className="mt-3 text-base text-zinc-400 sm:text-lg">{modeDescription}</p>
          </div>

          <form className="space-y-6" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <label className="text-sm font-medium text-zinc-200" htmlFor="topic">
                Topic
              </label>
              <input
                required
                id="topic"
                type="text"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder="e.g. The future of AI in healthcare"
                className="premium-input w-full text-base"
              />
            </div>

            {errorMessage ? (
              <div className="premium-panel border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                {errorMessage}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting}
              className="premium-button w-full text-base"
            >
              {isSubmitting ? (
                <span className="status-pulse" aria-hidden="true" />
              ) : null}
              <span>{isSubmitting ? "Starting Session..." : "Start Session"}</span>
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

export default function NewSessionPage() {
  return (
    <Suspense fallback={<SessionPageFallback />}>
      <NewSessionForm />
    </Suspense>
  );
}
