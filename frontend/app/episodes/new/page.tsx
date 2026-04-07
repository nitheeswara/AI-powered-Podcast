"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import {
  createEpisode,
  getLanguages,
  previewVoice,
  type LanguageOption,
} from "@/lib/api";
import { auth } from "@/lib/firebase";
import { HoverTiltCard } from "@/components/motion/HoverTiltCard";
import { PageTransition } from "@/components/motion/PageTransition";
import { ParallaxSection } from "@/components/motion/ParallaxSection";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { StaggerGroup } from "@/components/motion/StaggerGroup";

type ToneOption = "casual" | "professional" | "educational" | "debate";
type VoiceRole = "host" | "guest";
type TtsEngine = "sarvam" | "elevenlabs" | "gtts";

type CreateEpisodeResponse = {
  id?: string;
  duplicate?: boolean;
  existing_id?: string;
  detail?: unknown;
  message?: string;
};

type PreviewVoiceResponse = {
  preview_url?: string;
  detail?: unknown;
  message?: string;
};

type FeaturedLanguage = {
  code: string;
  name: string;
  flag: string;
  group: "indian" | "global";
};

type VoiceOption = {
  id: string;
  name: string;
  gender?: string;
};

const toneOptions: ToneOption[] = ["casual", "professional", "educational", "debate"];
const engineOptions: Array<{ id: TtsEngine; label: string }> = [
  { id: "sarvam", label: "Sarvam" },
  { id: "elevenlabs", label: "ElevenLabs" },
  { id: "gtts", label: "gTTS" },
];
const durationHourOptions = Array.from({ length: 6 }, (_, index) => index);
const durationMinuteOptions = Array.from({ length: 60 }, (_, index) => index);

const featuredLanguages: FeaturedLanguage[] = [
  { code: "ta-IN", name: "Tamil", flag: "🇮🇳", group: "indian" },
  { code: "te-IN", name: "Telugu", flag: "🇮🇳", group: "indian" },
  { code: "hi-IN", name: "Hindi", flag: "🇮🇳", group: "indian" },
  { code: "kn-IN", name: "Kannada", flag: "🇮🇳", group: "indian" },
  { code: "ml-IN", name: "Malayalam", flag: "🇮🇳", group: "indian" },
  { code: "bn-IN", name: "Bengali", flag: "🇮🇳", group: "indian" },
  { code: "en", name: "English", flag: "🇺🇸", group: "global" },
  { code: "en-uk", name: "British", flag: "🇬🇧", group: "global" },
  { code: "es", name: "Spanish", flag: "🇪🇸", group: "global" },
  { code: "fr", name: "French", flag: "🇫🇷", group: "global" },
  { code: "de", name: "German", flag: "🇩🇪", group: "global" },
  { code: "ja", name: "Japanese", flag: "🇯🇵", group: "global" },
];

const SARVAM_VOICES: VoiceOption[] = [
  { id: "anushka", name: "Anushka ♀", gender: "female" },
  { id: "abhilash", name: "Abhilash ♂", gender: "male" },
  { id: "kalyani", name: "Kalyani ♀", gender: "female" },
  { id: "hitesh", name: "Hitesh ♂", gender: "male" },
  { id: "neel", name: "Neel ♂", gender: "male" },
  { id: "pavithra", name: "Pavithra ♀", gender: "female" },
];

const ELEVENLABS_VOICES: VoiceOption[] = [
  { id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel ♀", gender: "female" },
  { id: "pNInz6obpgDQGcFmaJgB", name: "Adam ♂", gender: "male" },
  { id: "ErXwobaYiN019PkySvjV", name: "Antoni ♂", gender: "male" },
  { id: "AZnzlk1XvdvUeBnXmlld", name: "Domi ♀", gender: "female" },
  { id: "TxGEqnHWrfWFTfGW9XjX", name: "Josh ♂", gender: "male" },
  { id: "VR6AewLTigWG4xSOukaG", name: "Arnold ♂", gender: "male" },
];

const GTTS_LANGUAGES: VoiceOption[] = [
  { id: "en", name: "🇺🇸 English (American)" },
  { id: "en-uk", name: "🇬🇧 English (British)" },
  { id: "ta", name: "🇮🇳 Tamil" },
  { id: "te", name: "🇮🇳 Telugu" },
  { id: "hi", name: "🇮🇳 Hindi" },
  { id: "es", name: "🇪🇸 Spanish" },
  { id: "fr", name: "🇫🇷 French" },
  { id: "de", name: "🇩🇪 German" },
  { id: "ja", name: "🇯🇵 Japanese" },
  { id: "zh", name: "🇨🇳 Chinese" },
];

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

  return "Could not create the podcast episode. Please try again.";
}

function getLanguageName(code: string, apiLanguages: LanguageOption[]): string {
  return apiLanguages.find((language) => language.code === code)?.name ?? featuredLanguages.find((language) => language.code === code)?.name ?? "English";
}

function getEngineForLanguage(languageCode: string): TtsEngine {
  const normalized = languageCode.trim().toLowerCase();
  if (normalized.endsWith("-in")) {
    return "sarvam";
  }
  if (normalized === "en") {
    return "elevenlabs";
  }
  return "gtts";
}

function getVoiceOptionsForEngine(engine: TtsEngine): VoiceOption[] {
  if (engine === "sarvam") {
    return SARVAM_VOICES;
  }
  if (engine === "elevenlabs") {
    return ELEVENLABS_VOICES;
  }
  return GTTS_LANGUAGES;
}

function getDefaultGttsLanguageId(languageCode: string): string {
  const normalized = languageCode.trim().toLowerCase();
  const exactMatch = GTTS_LANGUAGES.find((language) => language.id.toLowerCase() === normalized);
  if (exactMatch) {
    return exactMatch.id;
  }

  const baseCode = normalized.split("-")[0] || "en";
  const baseMatch = GTTS_LANGUAGES.find((language) => language.id.toLowerCase() === baseCode);
  if (baseMatch) {
    return baseMatch.id;
  }

  return "en";
}

function getDefaultVoiceIdForRole(engine: TtsEngine, role: VoiceRole, languageCode: string): string {
  if (engine === "sarvam") {
    return role === "guest" ? "abhilash" : "anushka";
  }
  if (engine === "elevenlabs") {
    return role === "guest" ? "pNInz6obpgDQGcFmaJgB" : "21m00Tcm4TlvDq8ikWAM";
  }
  return getDefaultGttsLanguageId(languageCode);
}

function getPreviewLanguageCode(engine: TtsEngine, languageCode: string, voiceId: string): string {
  if (engine === "gtts") {
    return voiceId || getDefaultGttsLanguageId(languageCode);
  }
  return languageCode;
}

function formatEstimatedDuration(totalMinutes: number): string {
  if (totalMinutes <= 0) {
    return "~0 minutes of content";
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];

  if (hours > 0) {
    parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  }
  if (minutes > 0) {
    parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  }

  return `~${parts.join(" ")} of content`;
}

type VoiceSelectorCardProps = {
  title: string;
  role: VoiceRole;
  engine: TtsEngine;
  selectedVoiceId: string;
  languageCode: string;
  previewUrls: Record<string, string>;
  activePreviewCard: string | null;
  loadingPreviewCard: string | null;
  onEngineChange: (engine: TtsEngine) => void;
  onVoiceChange: (voiceId: string) => void;
  onPreview: (role: VoiceRole) => void;
};

function VoiceSelectorCard({
  title,
  role,
  engine,
  selectedVoiceId,
  languageCode,
  previewUrls,
  activePreviewCard,
  loadingPreviewCard,
  onEngineChange,
  onVoiceChange,
  onPreview,
}: VoiceSelectorCardProps) {
  const voiceOptions = getVoiceOptionsForEngine(engine);
  const selectedOption = voiceOptions.find((voice) => voice.id === selectedVoiceId) ?? voiceOptions[0] ?? null;
  const previewLanguageCode = getPreviewLanguageCode(engine, languageCode, selectedVoiceId);
  const previewCacheKey = `${engine}:${previewLanguageCode}:${selectedVoiceId}`;
  const previewCardKey = `${role}:${previewCacheKey}`;
  const previewUrl = selectedVoiceId ? previewUrls[previewCacheKey] : undefined;
  const isPreviewLoading = loadingPreviewCard === previewCardKey;

  return (
    <HoverTiltCard className={`studio-panel h-full p-6 ${role === "host" ? "border-amber-300/18" : "border-orange-300/18"}`} intensity={4}>
      <div className="mb-5 flex items-center justify-between gap-3">
        <h3 className="text-xl font-semibold text-white">{title}</h3>
        <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] ${role === "host" ? "border-amber-300/25 bg-amber-500/10 text-amber-100" : "border-orange-300/25 bg-orange-500/10 text-orange-100"}`}>
          {role}
        </span>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-1.5 shadow-inner shadow-black/30">
        <div className="grid grid-cols-3 gap-1">
          {engineOptions.map((option) => {
            const isActive = option.id === engine;

            return (
              <button
                key={`${role}-${option.id}`}
                type="button"
                onClick={() => onEngineChange(option.id)}
                className={`rounded-2xl px-4 py-3 text-center text-sm font-semibold transition ${
                  isActive
                    ? "bg-amber-600 text-white shadow-[0_10px_24px_rgba(245,194,107,0.2)]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <label className="rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3">
          <span className="block text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Voice</span>
          <select
            value={selectedVoiceId}
            onChange={(event) => onVoiceChange(event.target.value)}
            className="premium-input mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
          >
            {voiceOptions.map((voice) => (
              <option key={`${role}-${engine}-${voice.id}`} value={voice.id}>
                {voice.name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => onPreview(role)}
          disabled={!selectedVoiceId}
          className="premium-button-secondary px-5 py-3 text-sm"
        >
          {isPreviewLoading ? <span className="status-pulse" aria-hidden="true" /> : <span>▶</span>}
          <span>{isPreviewLoading ? "Loading..." : "Preview"}</span>
        </button>
      </div>

      <p className="mt-3 text-sm text-zinc-400">
        {selectedOption
          ? engine === "gtts"
            ? `Selected gTTS language: ${selectedOption.name}`
            : `Selected voice: ${selectedOption.name}`
          : "Choose a voice for this speaker."}
      </p>

      {activePreviewCard === previewCardKey && previewUrl ? (
          <div className="media-frame mt-4">
          <audio controls autoPlay src={previewUrl} className="w-full">
            Your browser does not support audio previews.
          </audio>
        </div>
      ) : null}
    </HoverTiltCard>
  );
}

export default function NewEpisodePage() {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("general audience");
  const [tone, setTone] = useState<ToneOption>("casual");
  const [durationHours, setDurationHours] = useState(0);
  const [durationRemainderMinutes, setDurationRemainderMinutes] = useState(45);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [duplicateEpisodeId, setDuplicateEpisodeId] = useState<string | null>(null);
  const [duplicateMessage, setDuplicateMessage] = useState<string | null>(null);

  const [availableLanguages, setAvailableLanguages] = useState<LanguageOption[]>([]);
  const [supportedLanguageCodes, setSupportedLanguageCodes] = useState<string[]>(featuredLanguages.map((language) => language.code));
  const [languageErrorMessage, setLanguageErrorMessage] = useState<string | null>(null);
  const [selectedLanguageCode, setSelectedLanguageCode] = useState("en");
  const [selectedLanguageName, setSelectedLanguageName] = useState("English");

  const [hostEngine, setHostEngine] = useState<TtsEngine>(getEngineForLanguage("en"));
  const [guestEngine, setGuestEngine] = useState<TtsEngine>(getEngineForLanguage("en"));
  const [hostVoiceId, setHostVoiceId] = useState(getDefaultVoiceIdForRole(getEngineForLanguage("en"), "host", "en"));
  const [guestVoiceId, setGuestVoiceId] = useState(getDefaultVoiceIdForRole(getEngineForLanguage("en"), "guest", "en"));

  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [activePreviewCard, setActivePreviewCard] = useState<string | null>(null);
  const [loadingPreviewCard, setLoadingPreviewCard] = useState<string | null>(null);

  const durationMinutes = durationHours * 60 + durationRemainderMinutes;
  const estimatedDurationLabel = formatEstimatedDuration(durationMinutes);
  const indianLanguages = featuredLanguages.filter((language) => language.group === "indian");
  const globalLanguages = featuredLanguages.filter((language) => language.group === "global");

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const seededTopic = new URLSearchParams(window.location.search).get("topic");
    if (seededTopic && !topic.trim()) {
      setTopic(seededTopic);
    }
  }, [topic]);

  useEffect(() => {
    async function fetchLanguages() {
      try {
        const response = await getLanguages();
        if (Array.isArray(response)) {
          setAvailableLanguages(response);
          const codes = response
            .map((language) => (typeof language.code === "string" ? language.code : ""))
            .filter(Boolean);
          if (codes.length) {
            setSupportedLanguageCodes(codes);
          }
        }
      } catch (error) {
        setLanguageErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Could not load the language catalog right now."
        );
      }
    }

    void fetchLanguages();
  }, []);

  useEffect(() => {
    setSelectedLanguageName(getLanguageName(selectedLanguageCode, availableLanguages));
  }, [availableLanguages, selectedLanguageCode]);

  useEffect(() => {
    const defaultEngine = getEngineForLanguage(selectedLanguageCode);
    setHostEngine(defaultEngine);
    setGuestEngine(defaultEngine);
    setHostVoiceId(getDefaultVoiceIdForRole(defaultEngine, "host", selectedLanguageCode));
    setGuestVoiceId(getDefaultVoiceIdForRole(defaultEngine, "guest", selectedLanguageCode));
    setActivePreviewCard(null);
  }, [selectedLanguageCode]);

  function handleEngineChange(role: VoiceRole, engine: TtsEngine) {
    const nextVoiceId = getDefaultVoiceIdForRole(engine, role, selectedLanguageCode);

    if (role === "host") {
      setHostEngine(engine);
      setHostVoiceId(nextVoiceId);
    } else {
      setGuestEngine(engine);
      setGuestVoiceId(nextVoiceId);
    }

    setActivePreviewCard(null);
  }

  function handleVoiceChange(role: VoiceRole, voiceId: string) {
    if (role === "host") {
      setHostVoiceId(voiceId);
    } else {
      setGuestVoiceId(voiceId);
    }

    setActivePreviewCard(null);
  }

  async function handlePreviewVoice(role: VoiceRole) {
    const engine = role === "host" ? hostEngine : guestEngine;
    const voiceId = role === "host" ? hostVoiceId : guestVoiceId;
    const previewLanguageCode = getPreviewLanguageCode(engine, selectedLanguageCode, voiceId);
    const previewCacheKey = `${engine}:${previewLanguageCode}:${voiceId}`;
    const previewCardKey = `${role}:${previewCacheKey}`;

    if (!voiceId) {
      return;
    }

    setErrorMessage(null);
    setLoadingPreviewCard(previewCardKey);

    try {
      if (!previewUrls[previewCacheKey]) {
        const response = (await previewVoice({
          text:
            role === "guest"
              ? "Thank you for having me! I am excited to share my thoughts on this fascinating subject."
              : "Welcome to our podcast! I am your host today and we have an amazing topic to discuss.",
          language_code: previewLanguageCode,
          engine,
          voice_id: voiceId,
        })) as PreviewVoiceResponse;

        if (!response?.preview_url) {
          throw new Error(getErrorMessage(response));
        }

        setPreviewUrls((current) => ({
          ...current,
          [previewCacheKey]: response.preview_url as string,
        }));
      }

      setActivePreviewCard(previewCardKey);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not generate the voice preview right now."
      );
    } finally {
      setLoadingPreviewCard(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setDuplicateEpisodeId(null);
    setDuplicateMessage(null);
    setIsSubmitting(true);

    try {
      const payload = {
        topic: topic.trim(),
        audience: audience.trim(),
        tone,
        duration_minutes: durationMinutes,
        user_id: auth.currentUser?.uid,
        language_code: selectedLanguageCode,
        language_name: selectedLanguageName,
        host_engine: hostEngine,
        host_voice_id: hostVoiceId,
        guest_engine: guestEngine,
        guest_voice_id: guestVoiceId,
      };
      const response = (await createEpisode(payload)) as CreateEpisodeResponse;

      if (response?.duplicate && response.existing_id) {
        setDuplicateEpisodeId(response.existing_id);
        setDuplicateMessage(response.message || "You already made this podcast!");
        return;
      }

      if (!response?.id) {
        throw new Error(getErrorMessage(response));
      }

      router.push(`/episodes/${response.id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not create the podcast episode. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleForceCreate() {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = (await createEpisode({
        topic: topic.trim(),
        audience: audience.trim(),
        tone,
        duration_minutes: durationMinutes,
        user_id: auth.currentUser?.uid,
        force_create: true,
        language_code: selectedLanguageCode,
        language_name: selectedLanguageName,
        host_engine: hostEngine,
        host_voice_id: hostVoiceId,
        guest_engine: guestEngine,
        guest_voice_id: guestVoiceId,
      })) as CreateEpisodeResponse;

      if (!response?.id) {
        throw new Error(getErrorMessage(response));
      }

      router.push(`/episodes/${response.id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not create the podcast episode. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="cinematic-page">
      <PageTransition className="cinematic-wide flex min-h-[calc(100vh-7rem)] items-center justify-center">
        <div className="w-full">
          <div className="mb-5">
            <Link
              href="/dashboard"
              className="premium-button-secondary px-4 py-2.5 text-sm"
            >
              <span aria-hidden="true">←</span>
              <span>Back to Dashboard</span>
            </Link>
          </div>

          <ParallaxSection className="studio-console w-full p-8 sm:p-10" strength={42}>
          <div className="mb-10 flex flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-[1.5rem] bg-gradient-to-br from-amber-300/35 to-orange-950/25 ring-1 ring-amber-300/25 text-3xl shadow-2xl shadow-black/30">
              🎙️
            </div>
            <p className="eyebrow">Configure Cast</p>
            <h1 className="mt-3 text-3xl font-black tracking-[-0.04em] text-white sm:text-5xl">
              Create New Podcast
            </h1>
            <p className="mt-3 text-base text-zinc-400 sm:text-lg">
              AI hosts will discuss your topic
            </p>
          </div>

          <form className="space-y-8" onSubmit={handleSubmit}>
            <ScrollReveal as="section" className="studio-panel p-6">
              <div className="mb-5">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300/80">Step 1</p>
                <h2 className="mt-2 text-2xl font-bold text-white">Language Selection</h2>
                <p className="mt-2 text-zinc-400">Choose the language for your podcast before writing the topic.</p>
              </div>

              <div className="space-y-5">
                <div>
                  <p className="mb-3 text-sm font-medium text-zinc-300">Indian languages</p>
                  <StaggerGroup className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" itemClassName="h-full" stagger={0.045}>
                    {indianLanguages.map((language) => {
                      const selected = selectedLanguageCode === language.code;
                      const supported = supportedLanguageCodes.includes(language.code);

                      return (
                        <HoverTiltCard key={language.code} className="rounded-2xl" intensity={4.5} glow={supported}>
                        <button
                          type="button"
                          disabled={!supported}
                          onClick={() => {
                            setSelectedLanguageCode(language.code);
                            setSelectedLanguageName(language.name);
                          }}
                          className={`h-full w-full rounded-2xl border px-4 py-4 text-left transition ${
                            selected
                              ? "border-amber-300 bg-amber-500/12 shadow-[0_0_32px_rgba(245,194,107,0.18)]"
                              : "border-white/10 bg-white/[0.045] hover:border-amber-500/30 hover:bg-white/[0.07]"
                          } ${supported ? "" : "cursor-not-allowed opacity-50"}`}
                        >
                          <div className="text-2xl">{language.flag}</div>
                          <p className="mt-3 font-semibold text-white">{language.name}</p>
                        </button>
                        </HoverTiltCard>
                      );
                    })}
                  </StaggerGroup>
                </div>

                <div>
                  <p className="mb-3 text-sm font-medium text-zinc-300">Global languages</p>
                  <StaggerGroup className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" itemClassName="h-full" stagger={0.045}>
                    {globalLanguages.map((language) => {
                      const selected = selectedLanguageCode === language.code;
                      const supported = supportedLanguageCodes.includes(language.code);

                      return (
                        <HoverTiltCard key={language.code} className="rounded-2xl" intensity={4.5} glow={supported}>
                        <button
                          type="button"
                          disabled={!supported}
                          onClick={() => {
                            setSelectedLanguageCode(language.code);
                            setSelectedLanguageName(language.name);
                          }}
                          className={`h-full w-full rounded-2xl border px-4 py-4 text-left transition ${
                            selected
                              ? "border-amber-300 bg-amber-500/12 shadow-[0_0_32px_rgba(245,194,107,0.18)]"
                              : "border-white/10 bg-white/[0.045] hover:border-amber-500/30 hover:bg-white/[0.07]"
                          } ${supported ? "" : "cursor-not-allowed opacity-50"}`}
                        >
                          <div className="text-2xl">{language.flag}</div>
                          <p className="mt-3 font-semibold text-white">{language.name}</p>
                        </button>
                        </HoverTiltCard>
                      );
                    })}
                  </StaggerGroup>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-3 text-sm text-zinc-300">
                <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-3 py-1.5 text-amber-100">
                  Selected language: {selectedLanguageName}
                </span>
              </div>

              {languageErrorMessage ? (
                <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                  {languageErrorMessage}
                </div>
              ) : null}
            </ScrollReveal>

            <ScrollReveal as="section" className="studio-panel p-6">
              <div className="mb-5">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300/80">Step 2</p>
                <h2 className="mt-2 text-2xl font-bold text-white">Podcast Details</h2>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-2 lg:col-span-2">
                  <label className="text-sm font-medium text-zinc-200" htmlFor="topic">
                    Topic
                  </label>
                  <input
                    required
                    id="topic"
                    type="text"
                    value={topic}
                    onChange={(event) => setTopic(event.target.value)}
                    placeholder="e.g. Will AI replace programmers?"
                    className="premium-input w-full text-base"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-zinc-200" htmlFor="audience">
                    Audience
                  </label>
                  <input
                    id="audience"
                    type="text"
                    value={audience}
                    onChange={(event) => setAudience(event.target.value)}
                    className="premium-input w-full text-base"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-zinc-200" htmlFor="tone">
                    Tone
                  </label>
                  <select
                    id="tone"
                    value={tone}
                    onChange={(event) => setTone(event.target.value as ToneOption)}
                    className="premium-input w-full text-base"
                  >
                    {toneOptions.map((option) => (
                      <option key={option} value={option}>
                        {option.charAt(0).toUpperCase() + option.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-6 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <label className="text-sm font-medium text-zinc-200" htmlFor="duration_hours">
                    Duration
                  </label>
                  <span className="rounded-full bg-amber-500/15 px-3 py-1 text-sm font-semibold text-amber-200 ring-1 ring-amber-400/20">
                    {estimatedDurationLabel}
                  </span>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-zinc-300" htmlFor="duration_hours">
                      Hours
                    </label>
                    <select
                      id="duration_hours"
                      value={durationHours}
                      onChange={(event) => setDurationHours(Number(event.target.value))}
                      className="premium-input w-full text-base"
                    >
                      {durationHourOptions.map((hour) => (
                        <option key={hour} value={hour}>
                          {hour}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-zinc-300" htmlFor="duration_remainder_minutes">
                      Minutes
                    </label>
                    <select
                      id="duration_remainder_minutes"
                      value={durationRemainderMinutes}
                      onChange={(event) => setDurationRemainderMinutes(Number(event.target.value))}
                      className="premium-input w-full text-base"
                    >
                      {durationMinuteOptions.map((minute) => (
                        <option key={minute} value={minute}>
                          {minute}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="premium-panel px-4 py-3 text-sm text-zinc-300">
                  Estimated time: <span className="font-semibold text-amber-200">{estimatedDurationLabel}</span>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal as="section" className="render-console p-8">
              <div className="mb-6">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300/80">Step 3</p>
                <h2 className="mt-2 text-2xl font-bold text-white">Voice Selection</h2>
                <p className="mt-2 max-w-2xl text-zinc-300">Choose an engine and voice for HOST and GUEST. Voice options appear instantly with no loading step.</p>
              </div>

              <StaggerGroup className="grid gap-6 xl:grid-cols-2" itemClassName="h-full" stagger={0.1}>
                <VoiceSelectorCard
                  title="HOST Voice"
                  role="host"
                  engine={hostEngine}
                  selectedVoiceId={hostVoiceId}
                  languageCode={selectedLanguageCode}
                  previewUrls={previewUrls}
                  activePreviewCard={activePreviewCard}
                  loadingPreviewCard={loadingPreviewCard}
                  onEngineChange={(engine) => handleEngineChange("host", engine)}
                  onVoiceChange={(voiceId) => handleVoiceChange("host", voiceId)}
                  onPreview={handlePreviewVoice}
                />
                <VoiceSelectorCard
                  title="GUEST Voice"
                  role="guest"
                  engine={guestEngine}
                  selectedVoiceId={guestVoiceId}
                  languageCode={selectedLanguageCode}
                  previewUrls={previewUrls}
                  activePreviewCard={activePreviewCard}
                  loadingPreviewCard={loadingPreviewCard}
                  onEngineChange={(engine) => handleEngineChange("guest", engine)}
                  onVoiceChange={(voiceId) => handleVoiceChange("guest", voiceId)}
                  onPreview={handlePreviewVoice}
                />
              </StaggerGroup>
            </ScrollReveal>

            {duplicateEpisodeId && duplicateMessage ? (
              <div className="premium-panel border-amber-300/20 bg-amber-500/10 px-4 py-4 text-sm text-amber-100">
                <p className="font-semibold text-amber-100">You already made this podcast!</p>
                <p className="mt-2 text-amber-200/90">{duplicateMessage}</p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => router.push(`/episodes/${duplicateEpisodeId}`)}
                    className="premium-button-secondary border-amber-300/30 bg-amber-500/10 px-4 py-2.5 text-amber-100"
                  >
                    View existing
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleForceCreate()}
                    disabled={isSubmitting}
                    className="premium-button px-4 py-2.5"
                  >
                    Create anyway
                  </button>
                </div>
              </div>
            ) : null}

            {errorMessage ? (
              <div className="premium-panel border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                {errorMessage}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting || !topic.trim() || !hostVoiceId || !guestVoiceId || durationMinutes <= 0}
              className="premium-button w-full text-base"
            >
              {isSubmitting ? (
                <span className="status-pulse" aria-hidden="true" />
              ) : null}
              <span>{isSubmitting ? "Creating Podcast..." : "Create Podcast"}</span>
            </button>
          </form>
          </ParallaxSection>
        </div>
      </PageTransition>
    </main>
  );
}

