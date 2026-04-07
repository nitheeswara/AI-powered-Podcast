"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";

import { deleteEpisode } from "@/lib/api";
import { auth } from "@/lib/firebase";
import { HoverTiltCard } from "@/components/motion/HoverTiltCard";
import { PageTransition } from "@/components/motion/PageTransition";
import { ParallaxSection } from "@/components/motion/ParallaxSection";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { StaggerGroup } from "@/components/motion/StaggerGroup";
import { ShimmerCard } from "@/components/ui/ShimmerCard";

type EpisodeStatus =
  | "pending"
  | "script_ready"
  | "scripting"
  | "synthesizing"
  | "finalizing"
  | "done"
  | "error"
  | "video_generating"
  | "video_done"
  | "video_error";

type Episode = {
  id: string;
  topic: string;
  status: EpisodeStatus;
  created_at?: string | null;
  user_id?: string | null;
};

type EpisodeListResponse = Array<{
  id?: string;
  topic?: string;
  status?: string;
  created_at?: string | null;
  user_id?: string | null;
}>;

type LoadEpisodesOptions = {
  preferCache?: boolean;
  silent?: boolean;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const EPISODES_CACHE_KEY = "episodes";
const EPISODE_FETCH_TIMEOUT_MS = 8000;
const EPISODE_SKELETON_MAX_MS = 5000;

const conversationModes = [
  {
    icon: "\uD83C\uDFA4",
    title: "Voice Chat",
    description:
      "Speak with an AI co-host about any topic. Take turns having a real conversation.",
    cta: "Start Voice Chat",
    href: "/sessions/new?mode=voice_chat",
  },
  {
    icon: "\uD83C\uDF99\uFE0F",
    title: "Be the Guest",
    description:
      "An AI host interviews you as the expert. Answer questions and share your insights.",
    cta: "Join as Guest",
    href: "/sessions/new?mode=live_guest",
  },
] as const;

function normalizeStatus(status: string | undefined): EpisodeStatus {
  if (
    status === "pending" ||
    status === "script_ready" ||
    status === "scripting" ||
    status === "synthesizing" ||
    status === "finalizing" ||
    status === "done" ||
    status === "error" ||
    status === "video_generating" ||
    status === "video_done" ||
    status === "video_error"
  ) {
    return status;
  }

  return "pending";
}

function formatCreatedDate(value?: string | null): string {
  if (!value) {
    return "Just now";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Recently created";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function getStatusStyles(status: EpisodeStatus): string {
  switch (status) {
    case "pending":
      return "border-zinc-700 bg-zinc-800/80 text-zinc-200";
    case "script_ready":
      return "border-amber-500/30 bg-amber-500/15 text-amber-200";
    case "scripting":
      return "animate-pulse border-amber-400/30 bg-amber-500/15 text-amber-100";
    case "synthesizing":
      return "animate-pulse border-orange-400/30 bg-orange-500/15 text-orange-100";
    case "finalizing":
      return "animate-pulse border-yellow-400/30 bg-yellow-500/15 text-yellow-100";
    case "done":
      return "border-emerald-500/30 bg-emerald-500/15 text-emerald-200";
    case "video_generating":
      return "animate-pulse border-amber-400/30 bg-amber-500/15 text-amber-100";
    case "video_done":
      return "border-emerald-500/30 bg-emerald-500/15 text-emerald-200";
    case "video_error":
      return "border-rose-500/30 bg-rose-500/15 text-rose-200";
    case "error":
      return "border-rose-500/30 bg-rose-500/15 text-rose-200";
    default:
      return "border-zinc-700 bg-zinc-800/80 text-zinc-200";
  }
}

function getStatusLabel(status: EpisodeStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "script_ready":
      return "Script Ready";
    case "scripting":
      return "Scripting";
    case "synthesizing":
      return "Synthesizing";
    case "finalizing":
      return "Finalizing";
    case "done":
      return "Done";
    case "video_generating":
      return "Video generating...";
    case "video_done":
      return "Video Ready";
    case "video_error":
      return "Video Error";
    case "error":
      return "Error";
    default:
      return "Pending";
  }
}

function normalizeEpisodes(payload: unknown): Episode[] {
  if (!Array.isArray(payload)) {
    return [];
  }

  const episodes: Episode[] = [];

  for (const item of payload) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const data = item as Record<string, unknown>;
    if (typeof data.id !== "string" || !data.id.trim()) {
      continue;
    }

    episodes.push({
      id: data.id,
      topic: typeof data.topic === "string" && data.topic.trim() ? data.topic : "Untitled podcast",
      status: normalizeStatus(typeof data.status === "string" ? data.status : undefined),
      created_at: typeof data.created_at === "string" ? data.created_at : null,
      user_id: typeof data.user_id === "string" ? data.user_id : null,
    });
  }

  return episodes;
}

function filterEpisodesForUser(episodes: Episode[], userId: string): Episode[] {
  return episodes.filter((episode) => !episode.user_id || episode.user_id === userId);
}

function buildEpisodeStatusMap(episodes: Episode[]): Record<string, EpisodeStatus> {
  return episodes.reduce<Record<string, EpisodeStatus>>((accumulator, episode) => {
    accumulator[episode.id] = episode.status;
    return accumulator;
  }, {});
}

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }).map((_, index) => (
        <ShimmerCard key={index} lines={4} />
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const previousStatusesRef = useRef<Record<string, EpisodeStatus>>({});
  const hasInitializedStatusesRef = useRef(false);
  const hasRequestedNotificationPermissionRef = useRef(false);
  const episodesRef = useRef<Episode[]>([]);
  const requestControllerRef = useRef<AbortController | null>(null);
  const skeletonTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showLoadingSkeleton, setShowLoadingSkeleton] = useState(true);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [episodesLoadError, setEpisodesLoadError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string>("");
  const [userId, setUserId] = useState<string>("");
  const [episodePendingDelete, setEpisodePendingDelete] = useState<Episode | null>(null);

  useEffect(() => {
    episodesRef.current = episodes;
  }, [episodes]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setUserEmail("");
        setUserId("");
        setIsAuthLoading(false);
        router.replace("/login");
        return;
      }

      setUserEmail(user.email ?? "");
      setUserId(user.uid);
      setIsAuthLoading(false);
    });

    return () => unsubscribe();
  }, [router]);

  const clearSkeletonTimer = useCallback(() => {
    if (skeletonTimerRef.current) {
      clearTimeout(skeletonTimerRef.current);
      skeletonTimerRef.current = null;
    }
  }, []);

  const startSkeletonTimer = useCallback(() => {
    clearSkeletonTimer();
    setShowLoadingSkeleton(true);
    skeletonTimerRef.current = setTimeout(() => {
      setShowLoadingSkeleton(false);
    }, EPISODE_SKELETON_MAX_MS);
  }, [clearSkeletonTimer]);

  const applyEpisodes = useCallback(
    (nextEpisodes: Episode[], notifyOnCompletion: boolean) => {
      if (notifyOnCompletion && hasInitializedStatusesRef.current && typeof window !== "undefined" && "Notification" in window) {
        for (const episode of nextEpisodes) {
          const previousStatus = previousStatusesRef.current[episode.id];
          if (previousStatus === "video_generating" && episode.status === "video_done" && Notification.permission === "granted") {
            const notification = new Notification("🎬 Your podcast video is ready to watch!", {
              body: episode.topic,
            });
            notification.onclick = () => {
              window.focus();
              router.push(`/episodes/${episode.id}`);
            };
          }
        }
      }

      previousStatusesRef.current = buildEpisodeStatusMap(nextEpisodes);
      hasInitializedStatusesRef.current = true;
      setEpisodes(nextEpisodes);
    },
    [router]
  );

  const loadEpisodes = useCallback(
    async ({ preferCache = false, silent = false }: LoadEpisodesOptions = {}) => {
      let loadedFromCache = false;
      let hasVisibleEpisodes = episodesRef.current.length > 0;

      if (preferCache && typeof window !== "undefined") {
        try {
          const cached = window.sessionStorage.getItem(EPISODES_CACHE_KEY);
          if (cached) {
            const parsed = JSON.parse(cached) as unknown;
            const cachedEpisodes = filterEpisodesForUser(normalizeEpisodes(parsed), userId);
            applyEpisodes(cachedEpisodes, false);
            hasVisibleEpisodes = cachedEpisodes.length > 0;
            setEpisodesLoadError(null);
            setIsLoading(false);
            setShowLoadingSkeleton(false);
            loadedFromCache = true;
          }
        } catch {
          window.sessionStorage.removeItem(EPISODES_CACHE_KEY);
        }
      }

      if (!silent && !loadedFromCache) {
        setIsLoading(true);
        setEpisodesLoadError(null);
        startSkeletonTimer();
      }

      requestControllerRef.current?.abort();
      const controller = new AbortController();
      requestControllerRef.current = controller;
      const timeout = setTimeout(() => controller.abort(), EPISODE_FETCH_TIMEOUT_MS);

      try {
        if (!API_URL) {
          throw new Error("Could not load episodes.");
        }

        const response = await fetch(`${API_URL}/episodes`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("Could not load episodes.");
        }

        const data = (await response.json()) as EpisodeListResponse;
        const rawEpisodes = Array.isArray(data) ? data : [];
        const normalizedEpisodes = filterEpisodesForUser(normalizeEpisodes(rawEpisodes), userId);

        if (typeof window !== "undefined") {
          window.sessionStorage.setItem(EPISODES_CACHE_KEY, JSON.stringify(rawEpisodes));
        }

        applyEpisodes(normalizedEpisodes, true);
        setEpisodesLoadError(null);
        setErrorMessage(null);
      } catch (error) {
        const isAbortError =
          (error instanceof DOMException && error.name === "AbortError") ||
          (error instanceof Error && error.name === "AbortError");

        if (!silent || !hasVisibleEpisodes) {
          if (!hasVisibleEpisodes) {
            setEpisodes([]);
            setEpisodesLoadError("Could not load episodes.");
          }
        }

        if (!isAbortError && !silent && hasVisibleEpisodes && !loadedFromCache) {
          setErrorMessage(
            error instanceof Error && error.message
              ? error.message
              : "Could not refresh episodes right now."
          );
        }
      } finally {
        clearTimeout(timeout);
        if (requestControllerRef.current === controller) {
          requestControllerRef.current = null;
        }

        if (!silent && !loadedFromCache) {
          clearSkeletonTimer();
          setShowLoadingSkeleton(false);
          setIsLoading(false);
        }
      }
    },
    [applyEpisodes, clearSkeletonTimer, router, startSkeletonTimer, userId]
  );

  useEffect(() => {
    if (isAuthLoading || !userEmail) {
      return;
    }

    void loadEpisodes({ preferCache: true });
  }, [isAuthLoading, loadEpisodes, userEmail]);

  useEffect(() => {
    if (isAuthLoading || !userEmail) {
      return;
    }

    const poller = setInterval(() => {
      void loadEpisodes({ silent: true });
    }, 10000);

    return () => clearInterval(poller);
  }, [isAuthLoading, loadEpisodes, userEmail]);

  useEffect(() => {
    return () => {
      requestControllerRef.current?.abort();
      clearSkeletonTimer();
    };
  }, [clearSkeletonTimer]);

  useEffect(() => {
    if (
      hasRequestedNotificationPermissionRef.current ||
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "default" ||
      !episodes.some((episode) => episode.status === "video_generating")
    ) {
      return;
    }

    hasRequestedNotificationPermissionRef.current = true;
    void Notification.requestPermission().catch(() => {
      hasRequestedNotificationPermissionRef.current = false;
    });
  }, [episodes]);

  const hasEpisodes = useMemo(() => episodes.length > 0, [episodes]);
  const shouldShowEpisodeSkeleton = isLoading && showLoadingSkeleton && !hasEpisodes && !episodesLoadError;

  async function handleLogout() {
    try {
      await auth.signOut();
      router.replace("/login");
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not log out right now."
      );
    }
  }

  async function handleConfirmDelete() {
    if (!episodePendingDelete) {
      return;
    }

    const previousEpisodes = episodes;
    setEpisodes((current) => current.filter((episode) => episode.id !== episodePendingDelete.id));
    setEpisodePendingDelete(null);

    try {
      await deleteEpisode(episodePendingDelete.id);
      setErrorMessage(null);
    } catch (error) {
      setEpisodes(previousEpisodes);
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not delete this podcast right now."
      );
    }
  }

  if (isAuthLoading) {
    return (
      <main className="cinematic-page">
        <PageTransition className="cinematic-shell">
          <DashboardSkeleton />
        </PageTransition>
      </main>
    );
  }

  return (
    <main className="cinematic-page">
      <PageTransition className="cinematic-shell">
        {episodePendingDelete ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
            <div className="premium-card w-full max-w-md p-6">
              <h2 className="text-2xl font-bold text-white">Delete this podcast?</h2>
              <p className="mt-3 text-sm text-zinc-400">This cannot be undone.</p>
              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEpisodePendingDelete(null)}
                  className="premium-button-secondary px-4 py-2.5 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  className="premium-button-danger px-4 py-2.5 text-sm"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <ParallaxSection className="premium-hero" strength={34}>
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="eyebrow">Production Dashboard</p>
              <h1 className="mt-3 text-4xl font-black tracking-[-0.05em] text-white sm:text-6xl">
                <span className="mr-3 align-middle">{"\uD83C\uDF99\uFE0F"}</span>
                <span className="align-middle">AI Podcast Studio</span>
              </h1>
              <p className="mt-4 max-w-2xl text-lg leading-8 text-zinc-300">
                A vintage broadcast command center for scripted episodes, live sessions, voice production, and video renders.
              </p>
            </div>

            <div className="flex flex-col items-start gap-3 lg:items-end">
              <div className="premium-panel flex flex-wrap items-center gap-3 px-4 py-3 text-sm text-zinc-300">
                <span className="font-medium text-zinc-100">{userEmail || "Signed in"}</span>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-xl border border-amber-300/25 bg-amber-500/10 px-3 py-1.5 font-semibold text-amber-100 transition hover:bg-amber-500/20"
                >
                  Logout
                </button>
              </div>

              <Link
                href="/episodes/new"
                className="premium-button px-6 py-3 text-base"
              >
                Create New Podcast
              </Link>
            </div>
          </div>
        </ParallaxSection>

        <ScrollReveal as="section" className="studio-console mt-8 p-8 sm:p-10" delay={0.08}>
          <div className="mb-6">
            <p className="eyebrow">Live Modes</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">
              <span className="mr-3 align-middle">{"\uD83C\uDF99\uFE0F"}</span>
              <span className="align-middle">Start a Conversation</span>
            </h2>
          </div>

          <StaggerGroup className="grid grid-cols-1 gap-5 lg:grid-cols-2" itemClassName="h-full">
            {conversationModes.map((mode) => (
              <HoverTiltCard
                as="article"
                key={mode.href}
                className="studio-panel h-full p-6"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400/30 to-orange-950/25 text-2xl ring-1 ring-amber-300/25 shadow-inner shadow-black/30">
                  {mode.icon}
                </div>
                <h3 className="mt-5 text-2xl font-semibold text-white">{mode.title}</h3>
                <p className="mt-3 max-w-md text-sm leading-6 text-zinc-400">{mode.description}</p>
                <Link
                  href={mode.href}
                  className="premium-button mt-6 px-5 py-3 text-sm"
                >
                  {mode.cta}
                </Link>
              </HoverTiltCard>
            ))}
          </StaggerGroup>
        </ScrollReveal>

        <div className="cinematic-divider my-8">
          <span>or generate a full AI podcast</span>
        </div>

        <div>
          {shouldShowEpisodeSkeleton ? <DashboardSkeleton /> : null}

          {!hasEpisodes && episodesLoadError ? (
            <ScrollReveal className="premium-panel border-rose-300/20 bg-rose-500/10 px-5 py-5 text-rose-100">
              <p>Could not load episodes.</p>
              <button
                type="button"
                onClick={() => void loadEpisodes()}
                className="premium-button mt-4 px-4 py-2.5 text-sm"
              >
                Retry
              </button>
            </ScrollReveal>
          ) : null}

          {errorMessage && !episodesLoadError ? (
            <ScrollReveal className="premium-panel mb-5 border-rose-300/20 bg-rose-500/10 px-5 py-4 text-rose-100">
              {errorMessage}
            </ScrollReveal>
          ) : null}

          {!hasEpisodes && !episodesLoadError && (!isLoading || !showLoadingSkeleton) ? (
            <HoverTiltCard className="premium-card flex flex-col items-center justify-center px-8 py-20 text-center" intensity={5}>
              <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-[1.75rem] bg-gradient-to-br from-amber-400/25 to-orange-950/20 ring-1 ring-amber-300/25 shadow-inner shadow-black/30">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-10 w-10 text-amber-200"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 1 1-6 0V6a3 3 0 0 1 3-3Z" />
                  <path d="M19 11a7 7 0 0 1-14 0" />
                  <path d="M12 18v3" />
                  <path d="M8 21h8" />
                </svg>
              </div>
              <h2 className="text-2xl font-semibold text-white">No podcasts yet. Create your first one!</h2>
              <Link
                href="/episodes/new"
                className="premium-button mt-6 px-6 py-3 text-base"
              >
                Create New Podcast
              </Link>
            </HoverTiltCard>
          ) : null}

          {hasEpisodes ? (
            <StaggerGroup className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" itemClassName="h-full">
              {episodes.map((episode) => (
                <HoverTiltCard
                  as="article"
                  key={episode.id}
                  className="episode-card flex h-full flex-col p-6"
                >
                  <div className="mb-5 flex items-center gap-2" aria-hidden="true">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-300/85 shadow-[0_0_16px_rgba(245,194,107,0.65)]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-orange-900/80 shadow-inner shadow-black/40" />
                    <span className="h-2.5 w-12 rounded-full border border-amber-200/15 bg-black/35 shadow-inner shadow-black/40" />
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <span
                      className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] ${getStatusStyles(
                        episode.status
                      )}`}
                    >
                      {getStatusLabel(episode.status)}
                    </span>
                  </div>

                  <h2 className="mt-5 text-xl font-semibold leading-tight text-white">
                    {episode.topic}
                  </h2>
                  <p className="mt-3 text-sm text-zinc-500">
                    Created {formatCreatedDate(episode.created_at)}
                  </p>

                  {episode.status === "video_generating" ? (
                    <div className="mt-4">
                      <span className="inline-flex rounded-full border border-amber-400/30 bg-amber-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-amber-100">
                        Video generating...
                      </span>
                    </div>
                  ) : null}

                  <div className="mt-8 flex items-center gap-3">
                    {episode.status === "done" || episode.status === "video_generating" || episode.status === "video_done" ? (
                      <Link
                        href={`/episodes/${episode.id}`}
                        className="premium-button px-4 py-2.5 text-sm"
                      >
                        {"\u25B6"} Open
                      </Link>
                    ) : null}

                    {episode.status === "pending" ? (
                      <Link
                        href={`/episodes/${episode.id}`}
                        className="premium-button px-4 py-2.5 text-sm"
                      >
                        Generate
                      </Link>
                    ) : null}

                    <Link
                      href={`/episodes/${episode.id}/script`}
                      className="premium-button-secondary px-4 py-2.5 text-sm"
                    >
                      {"\u270F\uFE0F"} Edit
                    </Link>

                    <button
                      type="button"
                      onClick={() => setEpisodePendingDelete(episode)}
                      className="inline-flex items-center justify-center rounded-2xl border border-rose-300/20 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-100 transition hover:-translate-y-0.5 hover:bg-rose-500/20"
                    >
                      {"\uD83D\uDDD1\uFE0F"} Delete
                    </button>
                  </div>
                </HoverTiltCard>
              ))}
            </StaggerGroup>
          ) : null}
        </div>
      </PageTransition>
    </main>
  );
}
