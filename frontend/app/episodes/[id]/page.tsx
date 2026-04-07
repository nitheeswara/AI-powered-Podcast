"use client";

import Link from "next/link";
import React, { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createVideo,
  generateEpisode,
  generateEpisodeScript,
  generateEpisodeAudio,
  getAvatars,
  getLanguages,
  getVoicesForLanguage,
  getVideoProgress,
  getVideoStatus,
  previewVoice,
  updateEpisodeScript,
  uploadAvatar,
  uploadVoiceSample,
  type AvatarOption,
  type CreateVideoInput,
  type GenerateEpisodeAudioInput,
  type LanguageOption,
  type LanguageVoice,
  type VideoProgressResponse,
} from "@/lib/api";
import { HoverTiltCard } from "@/components/motion/HoverTiltCard";
import { PageTransition } from "@/components/motion/PageTransition";
import { ParallaxSection } from "@/components/motion/ParallaxSection";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { StaggerGroup } from "@/components/motion/StaggerGroup";
import { AnimatedStageTracker } from "@/components/ui/AnimatedStageTracker";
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

type VideoStatus = "idle" | "video_generating" | "video_done" | "video_error";
type AvatarSource = "preset" | "upload";
type BackgroundStyle = "auto" | "studio" | "outdoor" | "abstract";
type AudioVoiceEngine = "sarvam" | "elevenlabs" | "gtts" | "chatterbox";
type AudioRole = "host" | "guest";
type ScriptSpeaker = "HOST" | "GUEST";
type ScriptTurn = {
  speaker: ScriptSpeaker;
  line: string;
};

type Episode = {
  id: string;
  topic: string;
  status: EpisodeStatus;
  audio_url: string;
  language_code: string;
  language_name: string;
  host_engine: AudioVoiceEngine;
  host_voice_id: string;
  guest_engine: AudioVoiceEngine;
  guest_voice_id: string;
  script_json: ScriptTurn[];
};

type EpisodeResponse = {
  id?: string;
  topic?: string;
  status?: string;
  audio_url?: string;
  language_code?: string;
  language_name?: string;
  host_engine?: string;
  host_voice_id?: string;
  guest_engine?: string;
  guest_voice_id?: string;
  script_json?: unknown;
  message?: string;
  detail?: unknown;
};

type VideoResponse = {
  episode_id?: string;
  status?: string;
  video_url?: string;
  message?: string;
  detail?: unknown;
};

type EpisodePageProps = {
  params: Promise<{
    id: string;
  }>;
};

type AudioVoiceSample = {
  filePath: string;
  fileUrl: string;
  fileName: string;
};

type AudioVoiceState = {
  engine: AudioVoiceEngine;
  languageCode: string;
  voiceId: string;
  customSample: AudioVoiceSample | null;
};

type VoiceCloneModalState = {
  role: AudioRole;
  sampleUrl: string;
  sampleFile: File | null;
  sampleName: string;
};

type VoiceChoice = {
  id: string;
  name: string;
  gender: string;
  description: string;
  accent: string;
};

type AudioLanguageChoice = {
  code: string;
  name: string;
};

type GenderFilter = "all" | "male" | "female";
type PreviewPhase = "idle" | "loading" | "playing";

type PreviewPlaybackState = {
  role: AudioRole | null;
  voiceId: string;
  phase: PreviewPhase;
};

type AvatarSelectorCardProps = {
  title: string;
  avatarType: AvatarSource;
  onAvatarTypeChange: (value: AvatarSource) => void;
  avatarFilter: GenderFilter;
  onAvatarFilterChange: (value: GenderFilter) => void;
  avatars: AvatarOption[];
  selectedPresetId: string;
  onPresetSelect: (id: string) => void;
  uploadedImageUrl: string;
  uploadedFileName: string;
  isUploading: boolean;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
};

type BackgroundStyleOption = {
  id: BackgroundStyle;
  label: string;
  description: string;
};

const stageMeta: Record<"scripting" | "synthesizing" | "finalizing" | "done", { icon: string; label: string }> = {
  scripting: { icon: "\u270D\uFE0F", label: "Writing script..." },
  synthesizing: { icon: "\uD83C\uDF99\uFE0F", label: "Generating voices..." },
  finalizing: { icon: "\uD83C\uDF9B\uFE0F", label: "Mixing audio..." },
  done: { icon: "\u2705", label: "Ready to play!" },
};

const stageOrder: Array<keyof typeof stageMeta> = ["scripting", "synthesizing", "finalizing", "done"];
const videoProgressStages = [
  "\uD83C\uDFA8 Generating themed background...",
  "\uD83C\uDFAD Animating HOST avatar...",
  "\uD83C\uDFAD Animating GUEST avatar...",
  "\uD83C\uDFAC Compositing final video...",
] as const;
const backgroundStyleOptions: BackgroundStyleOption[] = [
  {
    id: "auto",
    label: "Auto",
    description: "AI chooses the best cinematic studio look for your topic.",
  },
  {
    id: "studio",
    label: "Studio",
    description: "Professional desk setup with polished broadcast lighting.",
  },
  {
    id: "outdoor",
    label: "Outdoor",
    description: "Nature or city-inspired backdrop with open atmosphere.",
  },
  {
    id: "abstract",
    label: "Abstract",
    description: "Artistic modern visuals with bold shapes and glow.",
  },
] as const;
const audioEngineOptions: Array<{ id: Exclude<AudioVoiceEngine, "chatterbox">; label: string }> = [
  { id: "sarvam", label: "\uD83C\uDDEE\uD83C\uDDF3 Sarvam (Indian languages)" },
  { id: "elevenlabs", label: "\uD83C\uDF99\uFE0F ElevenLabs (Natural English)" },
  { id: "gtts", label: "\uD83C\uDF0D Google TTS (Free, any language)" },
];
const selectClassName =
  "mt-2 w-full rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2.5 text-sm text-white outline-none shadow-inner shadow-black/30 transition focus:border-violet-300/60 focus:ring-2 focus:ring-violet-500/20";
const selectOptionClassName = "bg-slate-950 text-white";
const sarvamLanguageChoices: AudioLanguageChoice[] = [
  { code: "ta-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Tamil" },
  { code: "te-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Telugu" },
  { code: "hi-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Hindi" },
  { code: "kn-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Kannada" },
  { code: "ml-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Malayalam" },
  { code: "bn-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Bengali" },
  { code: "mr-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 Marathi" },
  { code: "en-IN", name: "\uD83C\uDDEE\uD83C\uDDF3 English (Indian)" },
];
const gttsLanguageChoices: AudioLanguageChoice[] = [
  { code: "en", name: "\uD83C\uDDFA\uD83C\uDDF8 English (American)" },
  { code: "en-uk", name: "\uD83C\uDDEC\uD83C\uDDE7 English (British)" },
  { code: "en-au", name: "\uD83C\uDDE6\uD83C\uDDFA English (Australian)" },
  { code: "es", name: "\uD83C\uDDEA\uD83C\uDDF8 Spanish" },
  { code: "fr", name: "\uD83C\uDDEB\uD83C\uDDF7 French" },
  { code: "de", name: "\uD83C\uDDE9\uD83C\uDDEA German" },
  { code: "ja", name: "\uD83C\uDDEF\uD83C\uDDF5 Japanese" },
  { code: "zh", name: "\uD83C\uDDE8\uD83C\uDDF3 Chinese" },
  { code: "ar", name: "\uD83C\uDDF8\uD83C\uDDE6 Arabic" },
  { code: "ko", name: "\uD83C\uDDF0\uD83C\uDDF7 Korean" },
  { code: "pt", name: "\uD83C\uDDE7\uD83C\uDDF7 Portuguese" },
];
const sarvamPanelVoiceChoices: VoiceChoice[] = [
  {
    id: "anushka",
    name: "Anushka \u2640",
    gender: "female",
    description: "All Indian",
    accent: "All Indian",
  },
  {
    id: "abhilash",
    name: "Abhilash \u2642",
    gender: "male",
    description: "All Indian",
    accent: "All Indian",
  },
  {
    id: "kalyani",
    name: "Kalyani \u2640",
    gender: "female",
    description: "All Indian",
    accent: "All Indian",
  },
  {
    id: "hitesh",
    name: "Hitesh \u2642",
    gender: "male",
    description: "All Indian",
    accent: "All Indian",
  },
  {
    id: "neel",
    name: "Neel \u2642",
    gender: "male",
    description: "All Indian",
    accent: "All Indian",
  },
  {
    id: "pavithra",
    name: "Pavithra \u2640",
    gender: "female",
    description: "All Indian",
    accent: "All Indian",
  },
];
const elevenlabsPanelVoiceChoices: VoiceChoice[] = [
  {
    id: "21m00Tcm4TlvDq8ikWAM",
    name: "Rachel \u2640",
    gender: "female",
    description: "Calm American female",
    accent: "American",
  },
  {
    id: "pNInz6obpgDQGcFmaJgB",
    name: "Adam \u2642",
    gender: "male",
    description: "Deep American male",
    accent: "American",
  },
  {
    id: "ErXwobaYiN019PkySvjV",
    name: "Antoni \u2642",
    gender: "male",
    description: "Warm American male",
    accent: "American",
  },
  {
    id: "AZnzlk1XvdvUeBnXmlld",
    name: "Domi \u2640",
    gender: "female",
    description: "Strong American female",
    accent: "American",
  },
  {
    id: "TxGEqnHWrfWFTfGW9XjX",
    name: "Josh \u2642",
    gender: "male",
    description: "Young American male",
    accent: "American",
  },
  {
    id: "VR6AewLTigWG4xSOukaG",
    name: "Arnold \u2642",
    gender: "male",
    description: "Crisp American male",
    accent: "American",
  },
];
const previewSamples: Record<string, string> = {
  "ta-IN": "வணக்கம்! இது உங்கள் தமிழ் குரல் முன்னோட்டம்.",
  "te-IN": "నమస్కారం! ఇది మీ తెలుగు స్వర నమూనా.",
  "hi-IN": "नमस्ते! यह आपकी हिंदी आवाज़ का पूर्वावलोकन है।",
  "kn-IN": "ನಮಸ್ಕಾರ! ಇದು ನಿಮ್ಮ ಕನ್ನಡ ಧ್ವನಿ ಮಾದರಿ.",
  "ml-IN": "നമസ്കാരം! ഇത് നിങ്ങളുടെ മലയാള ശബ്ദ മുൻകാഴ്ചയാണ്.",
  "bn-IN": "নমস্কার! এটি আপনার বাংলা কণ্ঠের প্রিভিউ।",
  en: "Welcome to your English voice preview.",
  "en-uk": "Welcome to your British voice preview.",
  es: "Hola, esta es una vista previa de tu voz en español.",
  fr: "Bonjour, ceci est un aperçu de votre voix en français.",
  de: "Hallo, das ist eine Vorschau Ihrer deutschen Stimme.",
  ja: "こんにちは。これは日本語の音声プレビューです。",
};
const avatarGenderFilterOptions: Array<{ id: GenderFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "male", label: "Male \u2642" },
  { id: "female", label: "Female \u2640" },
];
const fallbackAvatarOptions: AvatarOption[] = [
  {
    id: "male_professional_1",
    name: "Alex",
    gender: "male",
    style: "Professional",
    thumbnail: "https://randomuser.me/api/portraits/men/32.jpg",
  },
  {
    id: "female_professional_1",
    name: "Sarah",
    gender: "female",
    style: "Professional",
    thumbnail: "https://randomuser.me/api/portraits/women/44.jpg",
  },
  {
    id: "male_casual_1",
    name: "James",
    gender: "male",
    style: "Casual",
    thumbnail: "https://randomuser.me/api/portraits/men/55.jpg",
  },
  {
    id: "female_casual_1",
    name: "Emma",
    gender: "female",
    style: "Casual",
    thumbnail: "https://randomuser.me/api/portraits/women/68.jpg",
  },
  {
    id: "male_young_1",
    name: "Marcus",
    gender: "male",
    style: "Young",
    thumbnail: "https://randomuser.me/api/portraits/men/22.jpg",
  },
  {
    id: "female_young_1",
    name: "Priya",
    gender: "female",
    style: "Young",
    thumbnail: "https://randomuser.me/api/portraits/women/26.jpg",
  },
  {
    id: "male_senior_1",
    name: "Robert",
    gender: "male",
    style: "Senior",
    thumbnail: "https://randomuser.me/api/portraits/men/75.jpg",
  },
  {
    id: "female_senior_1",
    name: "Diana",
    gender: "female",
    style: "Senior",
    thumbnail: "https://randomuser.me/api/portraits/women/77.jpg",
  },
];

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

function normalizeVideoStatus(status: string | undefined): VideoStatus {
  if (status === "video_generating" || status === "video_done" || status === "video_error") {
    return status;
  }

  return "idle";
}

function normalizeVideoProgressPercent(percent: number | undefined): number {
  if (typeof percent !== "number" || Number.isNaN(percent)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(percent)));
}

function normalizeVideoProgressStage(stage: string | undefined): string {
  return typeof stage === "string" && stage.trim() ? stage : videoProgressStages[0];
}

type VideoGenerationPhase = "starting" | "background" | "avatar" | "final" | "complete" | "error";
type VideoStepState = "done" | "active" | "waiting";

type ParsedVideoProgress = {
  phase: VideoGenerationPhase;
  speaker: "HOST" | "GUEST" | null;
  currentTurn: number;
  totalTurns: number;
  estimatedMinutesRemaining: number;
};

function parseVideoProgress(stage: string, percent: number): ParsedVideoProgress {
  const normalizedStage = stage.trim();
  const lowercaseStage = normalizedStage.toLowerCase();

  if (lowercaseStage.includes("error")) {
    return {
      phase: "error",
      speaker: null,
      currentTurn: 0,
      totalTurns: 0,
      estimatedMinutesRemaining: 0,
    };
  }

  if (lowercaseStage.includes("complete")) {
    return {
      phase: "complete",
      speaker: null,
      currentTurn: 0,
      totalTurns: 0,
      estimatedMinutesRemaining: 0,
    };
  }

  if (lowercaseStage.includes("final") || lowercaseStage.includes("composit")) {
    return {
      phase: "final",
      speaker: null,
      currentTurn: 0,
      totalTurns: 0,
      estimatedMinutesRemaining: 1,
    };
  }

  if (lowercaseStage.includes("background")) {
    return {
      phase: "background",
      speaker: null,
      currentTurn: 0,
      totalTurns: 0,
      estimatedMinutesRemaining: 4,
    };
  }

  const speakerTurnMatch = normalizedStage.match(/^(HOST|GUEST)\s+turn\s+(\d+)\/(\d+)$/i);
  if (speakerTurnMatch) {
    const speaker = speakerTurnMatch[1].toUpperCase() === "GUEST" ? "GUEST" : "HOST";
    const currentTurn = Number(speakerTurnMatch[2]) || 0;
    const totalTurns = Number(speakerTurnMatch[3]) || 0;
    const remainingTurns = Math.max(0, totalTurns - currentTurn);
    return {
      phase: "avatar",
      speaker,
      currentTurn,
      totalTurns,
      estimatedMinutesRemaining: Math.max(1, Math.ceil((remainingTurns * 35 + 70) / 60)),
    };
  }

  const genericTurnMatch = normalizedStage.match(/^turn\s+(\d+)\/(\d+)$/i);
  if (genericTurnMatch) {
    const currentTurn = Number(genericTurnMatch[1]) || 0;
    const totalTurns = Number(genericTurnMatch[2]) || 0;
    const remainingTurns = Math.max(0, totalTurns - currentTurn);
    return {
      phase: "avatar",
      speaker: null,
      currentTurn,
      totalTurns,
      estimatedMinutesRemaining: Math.max(1, Math.ceil((remainingTurns * 35 + 70) / 60)),
    };
  }

  return {
    phase: "starting",
    speaker: null,
    currentTurn: 0,
    totalTurns: 0,
    estimatedMinutesRemaining: Math.max(1, Math.ceil((100 - Math.max(0, percent)) / 25)),
  };
}

function getVideoStepIcon(state: VideoStepState): string {
  if (state === "done") {
    return "✅";
  }
  if (state === "active") {
    return "⏳";
  }
  return "⏸️";
}

function formatEstimatedMinutes(minutes: number): string {
  if (minutes <= 1) {
    return "~1 minute remaining";
  }

  return `~${minutes} minutes remaining`;
}

function isTerminalStatus(status: EpisodeStatus): boolean {
  return status === "done" || status === "error" || status === "video_done" || status === "video_error";
}

function isProgressStatus(status: EpisodeStatus): status is "scripting" | "synthesizing" | "finalizing" {
  return status === "scripting" || status === "synthesizing" || status === "finalizing";
}

function hasAudioReady(status: EpisodeStatus): boolean {
  return status === "done" || status === "video_generating" || status === "video_done" || status === "video_error";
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

  return "Something went wrong while loading the episode.";
}

function normalizeScriptTurns(payload: unknown): ScriptTurn[] {
  const rawTurns =
    typeof payload === "string"
      ? (() => {
          try {
            const parsed = JSON.parse(payload) as unknown;
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : Array.isArray(payload)
        ? payload
        : [];

  return rawTurns
    .filter((turn): turn is Record<string, unknown> => Boolean(turn) && typeof turn === "object")
    .map((turn) => {
      const normalizedSpeaker = String(turn.speaker ?? "")
        .trim()
        .toUpperCase();
      return {
        speaker: normalizedSpeaker === "GUEST" ? "GUEST" : "HOST",
        line: typeof turn.line === "string" ? turn.line : "",
      } satisfies ScriptTurn;
    })
    .filter((turn) => turn.line.trim().length > 0);
}

function toEpisode(payload: EpisodeResponse, fallbackId: string): Episode | null {
  if (!payload?.id) {
    return null;
  }

  const languageCode = typeof payload.language_code === "string" && payload.language_code.trim() ? payload.language_code : "en";
  const normalizedHostEngine = normalizeAudioEngine(payload.host_engine, languageCode);
  const normalizedGuestEngine = normalizeAudioEngine(payload.guest_engine, languageCode);

  return {
    id: payload.id,
    topic: typeof payload.topic === "string" && payload.topic.trim() ? payload.topic : `Episode ${fallbackId}`,
    status: normalizeStatus(payload.status),
    audio_url: typeof payload.audio_url === "string" ? payload.audio_url : "",
    language_code: languageCode,
    language_name: typeof payload.language_name === "string" && payload.language_name.trim() ? payload.language_name : "English",
    host_engine: normalizedHostEngine,
    host_voice_id: typeof payload.host_voice_id === "string" ? payload.host_voice_id : "",
    guest_engine: normalizedGuestEngine,
    guest_voice_id: typeof payload.guest_voice_id === "string" ? payload.guest_voice_id : "",
    script_json: normalizeScriptTurns(payload.script_json),
  };
}

function createEpisodeFallback(id: string, status: EpisodeStatus): Episode {
  return {
    id,
    topic: `Episode ${id}`,
    status,
    audio_url: "",
    language_code: "en",
    language_name: "English",
    host_engine: "elevenlabs",
    host_voice_id: "",
    guest_engine: "elevenlabs",
    guest_voice_id: "",
    script_json: [],
  };
}

function normalizeAudioEngine(engine: string | undefined, languageCode: string): AudioVoiceEngine {
  const normalized = (engine || "").trim().toLowerCase();
  if (normalized === "sarvam" || normalized === "elevenlabs" || normalized === "gtts" || normalized === "chatterbox") {
    return normalized;
  }
  if (languageCode.trim().toLowerCase().endsWith("-in")) {
    return "sarvam";
  }
  if (languageCode.trim().toLowerCase() === "en") {
    return "elevenlabs";
  }
  return "gtts";
}

function getGenderIcon(gender: string): string {
  const normalized = gender.toLowerCase();
  if (normalized === "female") {
    return "\u2640";
  }
  if (normalized === "male") {
    return "\u2642";
  }
  return "\u2022";
}

function formatVoiceGender(gender: string): string {
  if (!gender) {
    return "Voice";
  }
  return gender.charAt(0).toUpperCase() + gender.slice(1).toLowerCase();
}

function matchesGenderFilter(gender: string, filter: GenderFilter): boolean {
  const normalizedGender = gender.trim().toLowerCase();
  if (filter === "male") {
    return normalizedGender === "male";
  }
  if (filter === "female") {
    return normalizedGender === "female";
  }
  return true;
}

function sortVoicesForDisplay(voices: VoiceChoice[]): VoiceChoice[] {
  const genderPriority: Record<string, number> = {
    male: 0,
    female: 1,
    custom: 2,
    neutral: 3,
  };

  return [...voices].sort((left, right) => {
    const leftGender = left.gender.trim().toLowerCase();
    const rightGender = right.gender.trim().toLowerCase();
    const leftPriority = genderPriority[leftGender] ?? 4;
    const rightPriority = genderPriority[rightGender] ?? 4;

    if (leftPriority !== rightPriority) {
      return leftPriority - rightPriority;
    }

    return left.name.localeCompare(right.name);
  });
}

function getLanguageByCode(languageCode: string, languages: LanguageOption[]): LanguageOption | undefined {
  return languages.find((language) => language.code === languageCode);
}

function withLanguageVoices(
  languages: LanguageOption[],
  code: string,
  voices: LanguageVoice[],
  fallbackName?: string,
): LanguageOption[] {
  const existing = languages.find((language) => language.code === code);
  if (existing) {
    return languages.map((language) =>
      language.code === code
        ? {
            ...language,
            voices,
          }
        : language
    );
  }

  return [
    ...languages,
    {
      code,
      name: fallbackName || code,
      flag: "",
      engine: code.toLowerCase().endsWith("-in") ? "sarvam" : code.toLowerCase() === "en" ? "elevenlabs" : "gtts",
      voices,
    },
  ];
}

function getLanguageChoicesForEngine(engine: AudioVoiceEngine): AudioLanguageChoice[] {
  if (engine === "sarvam") {
    return sarvamLanguageChoices;
  }
  if (engine === "gtts") {
    return gttsLanguageChoices;
  }
  if (engine === "elevenlabs") {
    return [{ code: "en", name: "\uD83C\uDDFA\uD83C\uDDF8 English" }];
  }
  return [];
}

function getDefaultLanguageCodeForEngine(engine: AudioVoiceEngine, fallbackLanguageCode: string): string {
  if (engine === "elevenlabs") {
    return "en";
  }

  const choices = getLanguageChoicesForEngine(engine);
  if (!choices.length) {
    return fallbackLanguageCode.trim() || "en";
  }

  const normalizedFallback = fallbackLanguageCode.trim().toLowerCase() || "en";
  const exactMatch = choices.find((choice) => choice.code.toLowerCase() === normalizedFallback);
  if (exactMatch) {
    return exactMatch.code;
  }

  const fallbackBaseCode = normalizedFallback.split("-")[0];
  const baseMatch = choices.find((choice) => choice.code.toLowerCase().split("-")[0] === fallbackBaseCode);
  if (baseMatch) {
    return baseMatch.code;
  }

  return choices[0]?.code || "en";
}

function getVoiceChoicesForEngine(
  engine: AudioVoiceEngine,
  languageCode: string,
  languageName: string,
  languages: LanguageOption[],
  customSample: AudioVoiceSample | null,
  fallbackVoiceId = "",
): VoiceChoice[] {
  if (engine === "chatterbox") {
    if (customSample) {
      return [
        {
          id: customSample.filePath,
          name: customSample.fileName || "My Voice",
          gender: "custom",
          description: "Cloned voice sample",
          accent: "Cloned voice",
        },
      ];
    }

    return fallbackVoiceId
      ? [
        {
          id: fallbackVoiceId,
          name: "My Voice",
          gender: "custom",
          description: "Cloned voice sample",
          accent: "Cloned voice",
        },
      ]
      : [];
  }

  if (engine === "elevenlabs") {
    return [...elevenlabsPanelVoiceChoices];
  }

  if (engine === "sarvam") {
    return [...sarvamPanelVoiceChoices];
  }

  return [];
}

function getDefaultVoiceIdForEngine(
  engine: AudioVoiceEngine,
  languageCode: string,
  languageName: string,
  languages: LanguageOption[],
  customSample: AudioVoiceSample | null = null,
): string {
  const voiceChoices = getVoiceChoicesForEngine(engine, languageCode, languageName, languages, customSample);
  return voiceChoices[0]?.id || "";
}

function getInitialAudioVoiceState(
  engine: AudioVoiceEngine,
  voiceId: string,
  languageCode: string,
  languageName: string,
  languages: LanguageOption[],
  customSample: AudioVoiceSample | null = null,
): AudioVoiceState {
  if (engine === "chatterbox" && voiceId) {
    const fallbackEngine = normalizeAudioEngine(undefined, languageCode);
    const fallbackLanguageCode = getDefaultLanguageCodeForEngine(fallbackEngine, languageCode);

    return {
      engine: fallbackEngine === "chatterbox" ? "gtts" : fallbackEngine,
      languageCode: fallbackLanguageCode,
      voiceId: getDefaultVoiceIdForEngine(fallbackEngine, fallbackLanguageCode, languageName, languages, null),
      customSample: {
        filePath: voiceId,
        fileUrl: "",
        fileName: "My Cloned Voice",
      },
    };
  }

  const resolvedLanguageCode = getDefaultLanguageCodeForEngine(
    engine,
    engine === "gtts" && voiceId ? voiceId : languageCode
  );
  const voiceChoices = getVoiceChoicesForEngine(engine, resolvedLanguageCode, languageName, languages, customSample, voiceId);
  const resolvedVoiceId =
    engine !== "gtts" && voiceId && voiceChoices.some((choice) => choice.id === voiceId)
      ? voiceId
      : voiceChoices[0]?.id || "";
  return {
    engine,
    languageCode: resolvedLanguageCode,
    voiceId: resolvedVoiceId,
    customSample,
  };
}

function syncAudioVoiceState(
  settings: AudioVoiceState,
  fallbackLanguageCode: string,
  fallbackLanguageName: string,
  languages: LanguageOption[],
): AudioVoiceState {
  const resolvedLanguageCode = getDefaultLanguageCodeForEngine(
    settings.engine,
    settings.languageCode || (settings.engine === "gtts" ? settings.voiceId : fallbackLanguageCode)
  );
  const voiceChoices = getVoiceChoicesForEngine(
    settings.engine,
    resolvedLanguageCode,
    fallbackLanguageName,
    languages,
    settings.customSample,
    settings.voiceId
  );
  const resolvedVoiceId =
    settings.engine === "gtts"
      ? ""
      : settings.voiceId && voiceChoices.some((choice) => choice.id === settings.voiceId)
        ? settings.voiceId
        : voiceChoices[0]?.id || "";

  if (resolvedLanguageCode === settings.languageCode && resolvedVoiceId === settings.voiceId) {
    return settings;
  }

  return {
    ...settings,
    languageCode: resolvedLanguageCode,
    voiceId: resolvedVoiceId,
  };
}

function getPreferredRecordingMimeType(): string {
  if (typeof MediaRecorder === "undefined") {
    return "";
  }

  const preferredTypes = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
  ];

  return preferredTypes.find((mimeType) => MediaRecorder.isTypeSupported(mimeType)) ?? "";
}

function getPreviewText(role: AudioRole): string {
  if (role === "guest") {
    return "Thank you for having me! Excited to be here.";
  }

  return "Welcome to our podcast! I am your host today.";
}

function normalizeAvatars(payload: unknown): AvatarOption[] {
  if (!Array.isArray(payload)) {
    return [];
  }

  return payload
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : "",
      name: typeof item.name === "string" ? item.name : "Avatar",
      gender: typeof item.gender === "string" ? item.gender : "",
      style: typeof item.style === "string" ? item.style : "",
      thumbnail: typeof item.thumbnail === "string" ? item.thumbnail : "",
    }))
    .filter((item) => Boolean(item.id) && Boolean(item.thumbnail));
}

function getStatusBadge(status: EpisodeStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "script_ready":
      return "Script Ready";
    case "scripting":
      return "Writing";
    case "synthesizing":
      return "Voices";
    case "finalizing":
      return "Mixing";
    case "done":
      return "Audio Ready";
    case "video_generating":
      return "Video Rendering";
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

function BackgroundStylePreview({ styleId }: { styleId: BackgroundStyle }) {
  if (styleId === "studio") {
    return (
      <div className="relative h-24 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-950 via-zinc-900 to-violet-950">
        <div className="absolute left-5 top-5 h-10 w-10 rounded-full bg-violet-300/20 blur-xl" />
        <div className="absolute right-5 top-4 h-12 w-16 rounded-[1.25rem] border border-cyan-300/20 bg-cyan-300/10" />
        <div className="absolute inset-x-6 bottom-4 h-5 rounded-full bg-zinc-950/90" />
        <div className="absolute bottom-7 left-[26%] h-10 w-1 rounded-full bg-zinc-200/70" />
        <div className="absolute bottom-8 left-[23%] h-4 w-7 rounded-full bg-zinc-100/80" />
        <div className="absolute bottom-7 right-[26%] h-10 w-1 rounded-full bg-zinc-200/70" />
        <div className="absolute bottom-8 right-[23%] h-4 w-7 rounded-full bg-zinc-100/80" />
      </div>
    );
  }

  if (styleId === "outdoor") {
    return (
      <div className="relative h-24 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-sky-500/40 via-cyan-400/15 to-emerald-500/20">
        <div className="absolute inset-x-0 top-0 h-11 bg-gradient-to-b from-sky-200/50 to-transparent" />
        <div className="absolute right-6 top-4 h-6 w-6 rounded-full bg-amber-200/80 blur-[1px]" />
        <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-r from-emerald-900 via-emerald-700/80 to-slate-900" />
        <div className="absolute bottom-6 left-5 h-10 w-6 rounded-t-full bg-zinc-950/80" />
        <div className="absolute bottom-6 left-4 h-8 w-8 rounded-full bg-emerald-300/40 blur-sm" />
        <div className="absolute bottom-5 right-6 h-12 w-8 rounded-t-[1.5rem] bg-slate-900/80" />
        <div className="absolute bottom-4 right-10 h-7 w-2 rounded-t-full bg-slate-900/80" />
      </div>
    );
  }

  if (styleId === "abstract") {
    return (
      <div className="relative h-24 overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(168,85,247,0.35),_transparent_34%),linear-gradient(135deg,rgba(9,9,11,1),rgba(39,39,42,1),rgba(88,28,135,0.92))]">
        <div className="absolute -left-2 top-5 h-10 w-24 rotate-[-12deg] rounded-full border border-fuchsia-300/30 bg-fuchsia-400/10" />
        <div className="absolute right-4 top-3 h-12 w-12 rounded-2xl bg-cyan-300/15 backdrop-blur-sm" />
        <div className="absolute bottom-3 left-8 h-8 w-20 skew-x-[-18deg] rounded-xl bg-violet-300/20" />
        <div className="absolute bottom-2 right-7 h-10 w-10 rounded-full border border-cyan-200/20 bg-cyan-300/10" />
      </div>
    );
  }

  return (
    <div className="relative h-24 overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(196,181,253,0.25),_transparent_30%),linear-gradient(145deg,rgba(9,9,11,1),rgba(39,39,42,0.96),rgba(67,56,202,0.82))]">
      <div className="absolute left-4 top-4 h-12 w-16 rounded-[1.35rem] border border-violet-200/20 bg-violet-200/10" />
      <div className="absolute right-4 top-5 h-9 w-9 rounded-full bg-cyan-300/20 blur-md" />
      <div className="absolute inset-x-5 bottom-4 h-4 rounded-full bg-zinc-950/90" />
      <div className="absolute bottom-7 left-[28%] h-8 w-8 rounded-full bg-violet-200/20" />
      <div className="absolute bottom-7 right-[24%] h-8 w-8 rounded-full bg-cyan-200/15" />
    </div>
  );
}

function BackgroundStyleCard({
  option,
  selected,
  onSelect,
}: {
  option: BackgroundStyleOption;
  selected: boolean;
  onSelect: (value: BackgroundStyle) => void;
}) {
  return (
    <HoverTiltCard className="rounded-3xl" intensity={4.5}>
    <button
      type="button"
      onClick={() => onSelect(option.id)}
      className={`group h-full w-full rounded-3xl border p-3 text-left transition ${
        selected
          ? "border-violet-400 bg-violet-500/10 shadow-[0_16px_40px_rgba(76,29,149,0.28)]"
          : "border-zinc-800 bg-zinc-900/70 hover:border-violet-500/30 hover:bg-zinc-900"
      }`}
    >
      <BackgroundStylePreview styleId={option.id} />
      <div className="mt-3 flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-white">{option.label}</p>
          <p className="mt-1 text-sm leading-5 text-zinc-400">{option.description}</p>
        </div>
        <span
          className={`mt-1 h-4 w-4 rounded-full border ${
            selected ? "border-violet-300 bg-violet-400 shadow-[0_0_0_4px_rgba(139,92,246,0.18)]" : "border-zinc-600"
          }`}
        />
      </div>
    </button>
    </HoverTiltCard>
  );
}

function AvatarSelectorCard({
  title,
  avatarType,
  onAvatarTypeChange,
  avatarFilter,
  onAvatarFilterChange,
  avatars,
  selectedPresetId,
  onPresetSelect,
  uploadedImageUrl,
  uploadedFileName,
  isUploading,
  onUpload,
}: AvatarSelectorCardProps) {
  return (
    <HoverTiltCard className="studio-panel p-5" intensity={4.5}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <div className="inline-flex rounded-2xl border border-amber-200/15 bg-black/35 p-1 shadow-inner shadow-black/40">
          <button
            type="button"
            onClick={() => onAvatarTypeChange("preset")}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
              avatarType === "preset" ? "bg-amber-600 text-white shadow-lg shadow-black/25" : "text-zinc-400 hover:text-amber-100"
            }`}
          >
            Preset
          </button>
          <button
            type="button"
            onClick={() => onAvatarTypeChange("upload")}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
              avatarType === "upload" ? "bg-amber-600 text-white shadow-lg shadow-black/25" : "text-zinc-400 hover:text-amber-100"
            }`}
          >
            Upload Photo
          </button>
        </div>
      </div>

      {avatarType === "preset" ? (
        <div className="mt-5">
          <div className="mb-4 inline-flex flex-wrap rounded-2xl border border-amber-200/15 bg-black/35 p-1 shadow-inner shadow-black/40">
            {avatarGenderFilterOptions.map((option) => {
              const selected = avatarFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onAvatarFilterChange(option.id)}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    selected ? "bg-amber-600 text-white shadow-lg shadow-black/25" : "text-zinc-400 hover:text-amber-100"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {avatars.map((avatar) => {
              const selected = selectedPresetId === avatar.id;
              return (
                <button
                  key={avatar.id}
                  type="button"
                  onClick={() => onPresetSelect(avatar.id)}
                  className={`overflow-hidden rounded-2xl border text-left transition ${
                    selected
                      ? "border-amber-300 bg-amber-500/12 shadow-lg shadow-black/25"
                      : "border-white/10 bg-white/[0.045] hover:-translate-y-0.5 hover:border-amber-500/30 hover:bg-white/[0.07]"
                  }`}
                >
                  <img src={avatar.thumbnail} alt={avatar.name} className="h-24 w-full object-cover" />
                  <div className="p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-white">
                        {avatar.name} {getGenderIcon(avatar.gender)}
                      </p>
                      {avatar.style ? (
                        <span className="rounded-full border border-amber-200/15 bg-black/35 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-100/85">
                          {avatar.style}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-5 rounded-2xl border border-dashed border-amber-300/25 bg-white/[0.045] p-4">
          <label className="premium-button inline-flex cursor-pointer px-4 py-3 text-sm">
            <input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" className="hidden" onChange={onUpload} />
            {isUploading ? "Uploading..." : "Upload your own photo"}
          </label>
          <p className="mt-3 text-sm text-zinc-400">
            {uploadedImageUrl
              ? `Uploaded: ${uploadedFileName || "Custom avatar ready"}`
              : "Upload a portrait photo to use as a custom avatar."}
          </p>
        </div>
      )}
    </HoverTiltCard>
  );
}

type AudioVoiceCardProps = {
  title: string;
  settings: AudioVoiceState;
  availableVoices: VoiceChoice[];
  previewState: PreviewPhase;
  onEngineChange: (engine: AudioVoiceEngine) => void;
  onLanguageChange: (languageCode: string) => void;
  onVoiceChange: (voiceId: string) => void;
  onPreview: () => void;
  onOpenCloneModal: () => void;
};

function AudioVoiceCard({
  title,
  settings,
  availableVoices,
  previewState,
  onEngineChange,
  onLanguageChange,
  onVoiceChange,
  onPreview,
  onOpenCloneModal,
}: AudioVoiceCardProps) {
  const languageChoices = getLanguageChoicesForEngine(settings.engine);
  const showLanguageSelect = settings.engine === "sarvam" || settings.engine === "gtts";
  const showVoiceSelect = settings.engine === "sarvam" || settings.engine === "elevenlabs";
  const selectedVoice = availableVoices.find((voice) => voice.id === settings.voiceId);
  const selectedLanguage = languageChoices.find((choice) => choice.code === settings.languageCode);
  const previewWaveBars = Array.from({ length: 5 }, (_, index) => index);
  const isPreviewActive = previewState !== "idle";
  const canPreview = settings.engine === "gtts" ? Boolean(settings.languageCode) : Boolean(settings.voiceId);

  return (
    <HoverTiltCard className="studio-panel p-5" intensity={4}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-base font-semibold text-white">{title}</p>
        {settings.customSample ? (
          <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
            Using your cloned voice
          </span>
        ) : null}
      </div>

      <div className="mt-4 flex flex-col gap-3 xl:flex-row xl:items-end">
        <label className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3">
          <span className="block text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Engine</span>
          <select
            value={settings.engine}
            onChange={(event) => onEngineChange(event.target.value as AudioVoiceEngine)}
            className={selectClassName}
          >
            {audioEngineOptions.map((option) => (
              <option key={`${title}-${option.id}`} value={option.id} className={selectOptionClassName}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {showLanguageSelect ? (
          <label className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3">
            <span className="block text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Language</span>
            <select
              value={settings.languageCode}
              onChange={(event) => onLanguageChange(event.target.value)}
              className={selectClassName}
            >
              {languageChoices.map((option) => (
                <option key={`${title}-${settings.engine}-${option.code}`} value={option.code} className={selectOptionClassName}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {showVoiceSelect ? (
          <label className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3">
            <span className="block text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Voice</span>
            <select
              value={settings.voiceId}
              onChange={(event) => onVoiceChange(event.target.value)}
              className={selectClassName}
            >
              {availableVoices.map((voice) => (
                <option key={`${title}-${voice.id}`} value={voice.id} className={selectOptionClassName}>
                  {voice.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div className="flex shrink-0 flex-wrap items-center gap-3 xl:pb-3">
        <button
          type="button"
          onClick={onPreview}
          disabled={!canPreview}
          className="premium-button-secondary px-4 py-2.5 text-sm"
        >
          {previewState === "loading" ? <span className="status-pulse" aria-hidden="true" /> : <span>{"\u25B6"}</span>}
          <span>{previewState === "loading" ? "Loading..." : "Preview"}</span>
        </button>

        {isPreviewActive ? (
          <div className="inline-flex items-center gap-2 text-sm font-medium text-violet-200">
            <span>{previewState === "loading" ? "\uD83C\uDF9A\uFE0F Loading voice..." : "\uD83D\uDD0A Playing..."}</span>
            <div className="flex h-6 items-end gap-1" aria-hidden="true">
              {previewWaveBars.map((bar) => (
                <span
                  key={`${title}-wave-${bar}`}
                  className="w-1 animate-pulse rounded-full bg-violet-300/90"
                  style={{ height: `${10 + ((bar % 3) + 1) * 5}px`, animationDelay: `${bar * 0.08}s` }}
                />
              ))}
            </div>
          </div>
        ) : null}
        </div>
      </div>

      <p className="mt-3 text-sm text-zinc-400">
        {showVoiceSelect ? selectedVoice?.description || "Choose a voice for this speaker." : selectedLanguage?.name || "Choose a language."}
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onOpenCloneModal}
          className="premium-button-secondary border-violet-300/30 bg-violet-500/10 px-4 py-3 text-sm text-violet-100"
        >
          <span>{"\uD83C\uDF99\uFE0F"}</span>
          <span>Clone My Voice</span>
        </button>
      </div>
    </HoverTiltCard>
  );
}

type ScriptTurnCardProps = {
  turn: ScriptTurn;
  index: number;
  isEditing: boolean;
  onToggleEdit: () => void;
  onDelete: () => void;
  onLineChange: (value: string) => void;
};

function ScriptTurnCard({ turn, index, isEditing, onToggleEdit, onDelete, onLineChange }: ScriptTurnCardProps) {
  const speakerTone =
    turn.speaker === "HOST"
      ? "border-violet-500/40 bg-violet-500/10 text-violet-100"
      : "border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-100";

  return (
    <HoverTiltCard className="script-workspace p-4 transition hover:border-amber-300/30" intensity={3.5}>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] ${speakerTone}`}>
              {turn.speaker}
            </span>
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">Line {index + 1}</span>
          </div>

          {isEditing ? (
            <textarea
              value={turn.line}
              onChange={(event) => onLineChange(event.target.value)}
              rows={4}
              className="premium-input mt-4 w-full text-sm leading-6"
            />
          ) : (
            <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-zinc-200">{turn.line}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={onToggleEdit}
            className="premium-button-secondary px-4 py-2.5 text-sm"
          >
            {isEditing ? "Done" : "✏️ Edit"}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center justify-center rounded-2xl border border-rose-300/20 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-100 transition hover:-translate-y-0.5 hover:border-rose-400/40 hover:bg-rose-500/15"
          >
            🗑️ Delete
          </button>
        </div>
      </div>
    </HoverTiltCard>
  );
}

type VoiceCloneModalProps = {
  openState: VoiceCloneModalState | null;
  countdown: number;
  isRecording: boolean;
  isSaving: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onStartRecording: () => void;
  onFileSelect: (event: ChangeEvent<HTMLInputElement>) => void;
  onUseVoice: () => void;
};

function VoiceCloneModal({
  openState,
  countdown,
  isRecording,
  isSaving,
  errorMessage,
  onClose,
  onStartRecording,
  onFileSelect,
  onUseVoice,
}: VoiceCloneModalProps) {
  if (!openState) {
    return null;
  }

  const waveformBars = Array.from({ length: 12 }, (_, index) => index);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-md">
      <div className="premium-card w-full max-w-xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.22em] text-violet-300/80">{"\uD83C\uDF99\uFE0F"} Clone Your Voice</p>
            <h2 className="mt-2 text-2xl font-bold text-white">Clone Your Voice for {openState.role.toUpperCase()}</h2>
            <p className="mt-2 text-sm text-zinc-400">
              We&apos;ll use this sample for the {openState.role.toUpperCase()} voice when regenerating the episode audio.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="premium-button-secondary px-3 py-2 text-sm"
          >
            Close
          </button>
        </div>

        <div className="studio-panel mt-6 p-5">
          <p className="text-sm font-medium text-zinc-200">Record a 10-second voice sample:</p>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onStartRecording}
              disabled={isRecording || isSaving}
              className="premium-button px-5 py-3 text-sm"
            >
              <span className={`inline-flex h-2.5 w-2.5 rounded-full ${isRecording ? "animate-pulse bg-rose-300" : "bg-white/80"}`} />
              <span>{isRecording ? "Recording..." : "Start Recording"}</span>
            </button>

            <label className="premium-button-secondary inline-flex cursor-pointer px-5 py-3 text-sm">
              <input type="file" accept=".mp3,.wav,audio/mp3,audio/wav,audio/mpeg" className="hidden" onChange={onFileSelect} />
              <span>{"\uD83D\uDCC1"}</span>
              <span>Upload voice file (.mp3/.wav)</span>
            </label>
          </div>

          <p className="mt-3 text-xs uppercase tracking-[0.2em] text-zinc-500">{"\u2014"} or {"\u2014"}</p>

          <div className="render-console mt-4 px-4 py-4">
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm font-medium text-zinc-200">{isRecording ? `Recording: ${countdown}s...` : "Recording countdown"}</p>
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${isRecording ? "bg-rose-500/15 text-rose-200" : "bg-zinc-800 text-zinc-300"}`}>
                {countdown}s
              </span>
            </div>

            <div className="mt-4 flex h-20 items-end justify-center gap-2">
              {waveformBars.map((bar) => (
                <span
                  key={bar}
                  className={`w-2 rounded-full bg-violet-400/80 ${isRecording ? "animate-pulse" : "opacity-30"}`}
                  style={{ height: `${24 + ((bar % 5) + 1) * 8}px`, animationDelay: `${bar * 0.08}s` }}
                />
              ))}
            </div>
          </div>

          {openState.sampleUrl ? (
            <div className="media-frame mt-4">
              <p className="text-sm font-medium text-zinc-200">Sample ready: {openState.sampleName || "Voice sample"}</p>
              <audio controls src={openState.sampleUrl} className="mt-3 w-full">
                Your browser does not support the audio element.
              </audio>
            </div>
          ) : null}

          {errorMessage ? (
            <div className="mt-4 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {errorMessage}
            </div>
          ) : null}
        </div>

        <div className="mt-6">
          <button
            type="button"
            onClick={onUseVoice}
            disabled={!openState.sampleFile || isSaving}
            className="premium-button w-full px-5 py-3 text-sm"
          >
            <span>{isSaving ? "…" : "\u2705"}</span>
            <span>{isSaving ? "Saving Voice..." : "Use This Voice"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function EpisodePage({ params }: EpisodePageProps) {
  const resolvedParams = React.use(params as any) as { id: string };
  const episodeId = resolvedParams.id;
  const audioPollerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const videoPollerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scriptDirtyRef = useRef(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [episode, setEpisode] = useState<Episode | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isScriptExpanded, setIsScriptExpanded] = useState(true);
  const [scriptTurns, setScriptTurns] = useState<ScriptTurn[]>([]);
  const [editingScriptIndex, setEditingScriptIndex] = useState<number | null>(null);
  const [isSavingScript, setIsSavingScript] = useState(false);
  const [isRegeneratingScript, setIsRegeneratingScript] = useState(false);
  const [scriptErrorMessage, setScriptErrorMessage] = useState<string | null>(null);
  const [scriptSavedMessage, setScriptSavedMessage] = useState<string | null>(null);
  const [showScriptRefreshActions, setShowScriptRefreshActions] = useState(false);
  const [audioSettingsErrorMessage, setAudioSettingsErrorMessage] = useState<string | null>(null);
  const [isApplyingAudioSettings, setIsApplyingAudioSettings] = useState(false);
  const [previewPlayback, setPreviewPlayback] = useState<PreviewPlaybackState>({
    role: null,
    voiceId: "",
    phase: "idle",
  });

  const [avatars, setAvatars] = useState<AvatarOption[]>([]);
  const [isLoadingAvatars, setIsLoadingAvatars] = useState(false);
  const [avatarErrorMessage, setAvatarErrorMessage] = useState<string | null>(null);
  const [availableLanguages, setAvailableLanguages] = useState<LanguageOption[]>([]);
  const [languageErrorMessage, setLanguageErrorMessage] = useState<string | null>(null);

  const [hostAvatarType, setHostAvatarType] = useState<AvatarSource>("preset");
  const [guestAvatarType, setGuestAvatarType] = useState<AvatarSource>("preset");
  const [hostAvatarFilter, setHostAvatarFilter] = useState<GenderFilter>("male");
  const [guestAvatarFilter, setGuestAvatarFilter] = useState<GenderFilter>("female");
  const [hostPresetId, setHostPresetId] = useState("");
  const [guestPresetId, setGuestPresetId] = useState("");
  const [hostUploadedImageUrl, setHostUploadedImageUrl] = useState("");
  const [guestUploadedImageUrl, setGuestUploadedImageUrl] = useState("");
  const [hostUploadedFileName, setHostUploadedFileName] = useState("");
  const [guestUploadedFileName, setGuestUploadedFileName] = useState("");
  const [isUploadingHostAvatar, setIsUploadingHostAvatar] = useState(false);
  const [isUploadingGuestAvatar, setIsUploadingGuestAvatar] = useState(false);
  const [hostAudioSettings, setHostAudioSettings] = useState<AudioVoiceState>({
    engine: "gtts",
    languageCode: "en",
    voiceId: "",
    customSample: null,
  });
  const [guestAudioSettings, setGuestAudioSettings] = useState<AudioVoiceState>({
    engine: "gtts",
    languageCode: "en",
    voiceId: "",
    customSample: null,
  });
  const [voiceCloneModal, setVoiceCloneModal] = useState<VoiceCloneModalState | null>(null);
  const [voiceCloneErrorMessage, setVoiceCloneErrorMessage] = useState<string | null>(null);
  const [isRecordingVoiceSample, setIsRecordingVoiceSample] = useState(false);
  const [recordingCountdown, setRecordingCountdown] = useState(10);
  const [isSavingVoiceSample, setIsSavingVoiceSample] = useState(false);
  const [audioRefreshKey, setAudioRefreshKey] = useState(0);
  const [showVoicePanel, setShowVoicePanel] = useState(true);

  const [videoStatus, setVideoStatus] = useState<VideoStatus>("idle");
  const [videoUrl, setVideoUrl] = useState("");
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);
  const [videoErrorMessage, setVideoErrorMessage] = useState<string | null>(null);
  const [videoProgressStage, setVideoProgressStage] = useState<string>(videoProgressStages[0]);
  const [videoProgressPercent, setVideoProgressPercent] = useState(0);
  const [backgroundStyle, setBackgroundStyle] = useState<BackgroundStyle>("auto");
  const [shareMessage, setShareMessage] = useState<string | null>(null);

  const allAvatarOptions = useMemo(() => (avatars.length ? avatars : fallbackAvatarOptions), [avatars]);

  const hostAvatarOptions = useMemo(
    () => allAvatarOptions.filter((avatar) => matchesGenderFilter(avatar.gender, hostAvatarFilter)),
    [allAvatarOptions, hostAvatarFilter]
  );

  const guestAvatarOptions = useMemo(
    () => allAvatarOptions.filter((avatar) => matchesGenderFilter(avatar.gender, guestAvatarFilter)),
    [allAvatarOptions, guestAvatarFilter]
  );
  const selectedBackgroundStyle = useMemo(
    () => backgroundStyleOptions.find((option) => option.id === backgroundStyle) ?? backgroundStyleOptions[0],
    [backgroundStyle]
  );
  const showVoiceCustomizationPanel = Boolean(
    episode && (episode.status === "script_ready" || hasAudioReady(episode.status))
  );
  const hostAvailableVoices = useMemo(
    () =>
      getVoiceChoicesForEngine(
        hostAudioSettings.engine,
        hostAudioSettings.languageCode || episode?.language_code || "en",
        episode?.language_name ?? "English",
        availableLanguages,
        hostAudioSettings.customSample,
        hostAudioSettings.voiceId,
      ),
    [availableLanguages, episode?.language_code, episode?.language_name, hostAudioSettings]
  );
  const guestAvailableVoices = useMemo(
    () =>
      getVoiceChoicesForEngine(
        guestAudioSettings.engine,
        guestAudioSettings.languageCode || episode?.language_code || "en",
        episode?.language_name ?? "English",
        availableLanguages,
        guestAudioSettings.customSample,
        guestAudioSettings.voiceId,
      ),
    [availableLanguages, episode?.language_code, episode?.language_name, guestAudioSettings]
  );

  function resolveAudioRequestSettings(settings: AudioVoiceState): {
    engine: AudioVoiceEngine;
    languageCode: string;
    voiceId: string;
  } {
    if (settings.customSample?.filePath) {
      return {
        engine: "chatterbox",
        languageCode: settings.languageCode || "en",
        voiceId: settings.customSample.filePath,
      };
    }

    if (settings.engine === "gtts") {
      return {
        engine: "gtts",
        languageCode: settings.languageCode || "en",
        voiceId: settings.languageCode || "en",
      };
    }

    if (settings.engine === "elevenlabs") {
      return {
        engine: "elevenlabs",
        languageCode: "en",
        voiceId: settings.voiceId,
      };
    }

    return {
      engine: settings.engine,
      languageCode: settings.languageCode || "en",
      voiceId: settings.voiceId,
    };
  }

  function resolveAudioLanguageCode(
    hostRequest: { engine: AudioVoiceEngine; languageCode: string; voiceId: string },
    guestRequest: { engine: AudioVoiceEngine; languageCode: string; voiceId: string },
  ): string {
    if (hostRequest.engine !== "elevenlabs" && hostRequest.languageCode) {
      return hostRequest.languageCode;
    }
    if (guestRequest.engine !== "elevenlabs" && guestRequest.languageCode) {
      return guestRequest.languageCode;
    }
    if (hostRequest.languageCode) {
      return hostRequest.languageCode;
    }
    if (guestRequest.languageCode) {
      return guestRequest.languageCode;
    }
    return episode?.language_code ?? "en";
  }

  function handleAudioEngineChange(role: AudioRole, engine: AudioVoiceEngine) {
    const fallbackLanguageCode = episode?.language_code ?? "en";
    const fallbackLanguageName = episode?.language_name ?? "English";
    const applyUpdate = role === "host" ? setHostAudioSettings : setGuestAudioSettings;
    applyUpdate((current) => {
      const nextLanguageCode = getDefaultLanguageCodeForEngine(
        engine,
        current.languageCode || fallbackLanguageCode
      );
      const nextVoiceId = getDefaultVoiceIdForEngine(
        engine,
        nextLanguageCode,
        fallbackLanguageName,
        availableLanguages,
        null
      );

      return syncAudioVoiceState(
        {
          engine,
          languageCode: nextLanguageCode,
          voiceId: nextVoiceId,
          customSample: null,
        },
        fallbackLanguageCode,
        fallbackLanguageName,
        availableLanguages
      );
    });
  }

  function handleAudioLanguageChange(role: AudioRole, languageCode: string) {
    const fallbackLanguageCode = episode?.language_code ?? "en";
    const fallbackLanguageName = episode?.language_name ?? "English";
    const applyUpdate = role === "host" ? setHostAudioSettings : setGuestAudioSettings;

    applyUpdate((current) =>
      syncAudioVoiceState(
        {
          ...current,
          languageCode,
          customSample: null,
        },
        fallbackLanguageCode,
        fallbackLanguageName,
        availableLanguages
      )
    );
  }

  function handleAudioVoiceChange(role: AudioRole, voiceId: string) {
    const applyUpdate = role === "host" ? setHostAudioSettings : setGuestAudioSettings;
    applyUpdate((current) => ({
      ...current,
      voiceId,
      customSample: null,
    }));
  }

  const stopAudioPolling = useCallback(() => {
    if (audioPollerRef.current) {
      clearInterval(audioPollerRef.current);
      audioPollerRef.current = null;
    }
  }, []);

  const stopVideoPolling = useCallback(() => {
    if (videoPollerRef.current) {
      clearInterval(videoPollerRef.current);
      videoPollerRef.current = null;
    }
  }, []);

  const fetchEpisodeStatus = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsLoading(true);
      }

      try {
        if (!process.env.NEXT_PUBLIC_API_URL) {
          throw new Error("API URL is not configured.");
        }

        const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/episodes/${episodeId}/status`, {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("Episode not found");
        }

        const data = (await response.json()) as EpisodeResponse;
        const nextEpisode = toEpisode(data, episodeId);

        if (!nextEpisode) {
          throw new Error(getErrorMessage(data));
        }

        setEpisode(nextEpisode);
        if (!scriptDirtyRef.current) {
          setScriptTurns(nextEpisode.script_json);
        }
        if (nextEpisode.status === "video_generating" || nextEpisode.status === "video_done" || nextEpisode.status === "video_error") {
          setVideoStatus(normalizeVideoStatus(nextEpisode.status));
        }
        setErrorMessage(null);
      } catch (error) {
        if (!silent) {
          setErrorMessage(error instanceof Error && error.message ? error.message : String(error));
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [episodeId]
  );

  const fetchVideoState = useCallback(
    async (silent = false) => {
      try {
        const response = (await getVideoStatus(episodeId)) as VideoResponse;
        const nextStatus = normalizeVideoStatus(response.status);
        const nextVideoUrl = typeof response.video_url === "string" ? response.video_url : "";

        setVideoStatus(nextStatus);
        if (nextVideoUrl) {
          setVideoUrl(nextVideoUrl);
        }

        if (nextStatus === "video_done" || nextStatus === "video_error") {
          setVideoProgressPercent(nextStatus === "video_done" ? 100 : 0);
          setVideoProgressStage(nextStatus === "video_done" ? "complete" : "error");
          stopVideoPolling();
          setIsGeneratingVideo(false);
        }

        if (nextStatus === "video_error") {
          setVideoErrorMessage(getErrorMessage(response));
        }
      } catch (error) {
        if (!silent) {
          setVideoErrorMessage(
            error instanceof Error && error.message
              ? error.message
              : "Could not load video generation status right now."
          );
        }
      }
    },
    [episodeId, stopVideoPolling]
  );

  const fetchVideoProgressState = useCallback(
    async (silent = false) => {
      try {
        const response = (await getVideoProgress(episodeId)) as VideoProgressResponse;
        setVideoProgressStage(normalizeVideoProgressStage(response.stage));
        setVideoProgressPercent(normalizeVideoProgressPercent(response.percent));
      } catch (error) {
        if (!silent) {
          setVideoErrorMessage(
            error instanceof Error && error.message
              ? error.message
              : "Could not load video rendering progress right now."
          );
        }
      }
    },
    [episodeId]
  );

  const fetchAvatars = useCallback(async () => {
    setIsLoadingAvatars(true);

    try {
      const response = await getAvatars();
      const nextAvatars = normalizeAvatars(response);
      setAvatars(nextAvatars);
      setAvatarErrorMessage(null);

      if (!hostPresetId && nextAvatars[0]) {
        setHostPresetId(nextAvatars[0].id);
      }

      if (!guestPresetId) {
        setGuestPresetId(nextAvatars[2]?.id ?? nextAvatars[1]?.id ?? nextAvatars[0]?.id ?? "");
      }
    } catch (error) {
      setAvatarErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not load preset avatars right now."
      );
    } finally {
      setIsLoadingAvatars(false);
    }
  }, [guestPresetId, hostPresetId]);

  useEffect(() => {
    if (!episode) {
      return;
    }

    const episodeLanguageCode = episode.language_code || "en";
    const episodeLanguageName = episode.language_name || "English";

    async function loadVoiceCatalog() {
      try {
        setLanguageErrorMessage(null);
        let catalog = await getLanguages();
        if (!Array.isArray(catalog)) {
          catalog = [];
        }

        const codesToLoad = new Set([episodeLanguageCode, "en"]);
        const voiceResults = await Promise.all(
          Array.from(codesToLoad).map(async (code) => {
            try {
              const voices = await getVoicesForLanguage(code);
              return { code, voices: Array.isArray(voices) ? voices : [] };
            } catch {
              return { code, voices: [] };
            }
          })
        );

        let nextCatalog = catalog as LanguageOption[];
        for (const result of voiceResults) {
          nextCatalog = withLanguageVoices(
            nextCatalog,
            result.code,
            result.voices,
            result.code === episodeLanguageCode ? episodeLanguageName : undefined
          );
        }

        setAvailableLanguages(nextCatalog);
      } catch (error) {
        setLanguageErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Could not load available voices right now."
        );
      }
    }

    void loadVoiceCatalog();
  }, [episode?.id, episode?.language_code, episode?.language_name]);

  useEffect(() => {
    if (!episode) {
      return;
    }

    setHostAudioSettings((current) =>
      getInitialAudioVoiceState(
        episode.host_engine,
        episode.host_voice_id,
        episode.language_code,
        episode.language_name,
        availableLanguages,
        episode.host_engine === "chatterbox" ? current.customSample : current.customSample
      )
    );
    setGuestAudioSettings((current) =>
      getInitialAudioVoiceState(
        episode.guest_engine,
        episode.guest_voice_id,
        episode.language_code,
        episode.language_name,
        availableLanguages,
        episode.guest_engine === "chatterbox" ? current.customSample : current.customSample
      )
    );
  }, [
    availableLanguages,
    episode?.guest_engine,
    episode?.guest_voice_id,
    episode?.host_engine,
    episode?.host_voice_id,
    episode?.id,
    episode?.language_code,
    episode?.language_name,
  ]);

  useEffect(() => {
    if (!episode) {
      return;
    }

    setHostAudioSettings((current) =>
      syncAudioVoiceState(current, episode.language_code, episode.language_name, availableLanguages)
    );
  }, [availableLanguages, episode, hostAudioSettings.engine]);

  useEffect(() => {
    if (!episode) {
      return;
    }

    setGuestAudioSettings((current) =>
      syncAudioVoiceState(current, episode.language_code, episode.language_name, availableLanguages)
    );
  }, [availableLanguages, episode, guestAudioSettings.engine]);

  useEffect(() => {
    void fetchEpisodeStatus();
    void fetchAvatars();

    return () => {
      stopAudioPolling();
      stopVideoPolling();
      cleanupVoiceRecordingResources();
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, [fetchAvatars, fetchEpisodeStatus, stopAudioPolling, stopVideoPolling]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (isLoading) {
        setErrorMessage("Loading took too long. Please refresh.");
        setIsLoading(false);
      }
    }, 30000);

    return () => clearTimeout(timeout);
  }, [isLoading]);

  useEffect(() => {
    if (hostAvatarOptions[0] && !hostAvatarOptions.some((avatar) => avatar.id === hostPresetId)) {
      setHostPresetId(hostAvatarOptions[0].id);
    }

    if (guestAvatarOptions[0] && !guestAvatarOptions.some((avatar) => avatar.id === guestPresetId)) {
      setGuestPresetId(guestAvatarOptions[0].id);
    }
  }, [guestAvatarOptions, guestPresetId, hostAvatarOptions, hostPresetId]);

  useEffect(() => {
    const status = episode?.status;

    if (status && isProgressStatus(status) && !audioPollerRef.current) {
      audioPollerRef.current = setInterval(() => {
        void fetchEpisodeStatus(true);
      }, 3000);
    }

    if (!status || status === "pending" || status === "script_ready" || isTerminalStatus(status) || hasAudioReady(status)) {
      stopAudioPolling();
    }
  }, [episode?.status, fetchEpisodeStatus, stopAudioPolling]);

  useEffect(() => {
    if (episode?.status && hasAudioReady(episode.status)) {
      void fetchVideoState(true);
    }
  }, [episode?.status, fetchVideoState]);

  useEffect(() => {
    if (videoStatus === "video_generating" && !videoPollerRef.current) {
      void fetchVideoState(true);
      void fetchVideoProgressState(true);
      videoPollerRef.current = setInterval(() => {
        void fetchVideoState(true);
        void fetchVideoProgressState(true);
      }, 5000);
    }

    if (videoStatus !== "video_generating") {
      stopVideoPolling();
    }
  }, [fetchVideoProgressState, fetchVideoState, stopVideoPolling, videoStatus]);

  const currentStage = useMemo(() => {
    if (!episode) {
      return null;
    }

    if (hasAudioReady(episode.status)) {
      return stageMeta.done;
    }

    if (isProgressStatus(episode.status)) {
      return stageMeta[episode.status];
    }

    return null;
  }, [episode]);

  const videoProgressDetails = useMemo(
    () => parseVideoProgress(videoProgressStage, videoProgressPercent),
    [videoProgressPercent, videoProgressStage]
  );

  const videoWaitingSteps = useMemo(() => {
    const backgroundState: VideoStepState =
      videoProgressDetails.phase === "starting"
        ? "waiting"
        : videoProgressDetails.phase === "background"
          ? "active"
          : "done";

    const hostState: VideoStepState =
      videoProgressDetails.phase === "avatar" && (videoProgressDetails.speaker === "HOST" || videoProgressDetails.speaker === null)
        ? "active"
        : videoProgressDetails.phase === "final" || videoProgressDetails.phase === "complete"
          ? "done"
          : videoProgressDetails.phase === "avatar" && videoProgressDetails.speaker === "GUEST"
            ? "done"
            : "waiting";

    const guestState: VideoStepState =
      videoProgressDetails.phase === "avatar" && videoProgressDetails.speaker === "GUEST"
        ? "active"
        : videoProgressDetails.phase === "final" || videoProgressDetails.phase === "complete"
          ? "done"
          : "waiting";

    const finalState: VideoStepState =
      videoProgressDetails.phase === "final"
        ? "active"
        : videoProgressDetails.phase === "complete"
          ? "done"
          : "waiting";

    return {
      backgroundState,
      hostState,
      guestState,
      finalState,
    };
  }, [videoProgressDetails]);

  const hasScriptSection = Boolean(episode && (episode.status !== "pending" || scriptTurns.length));
  const hasAudioSection = Boolean(episode?.audio_url || (episode?.status && hasAudioReady(episode.status)));
  const canShowVideoTools = hasAudioSection;
  const showVideoGenerationPanel = isGeneratingVideo || videoStatus === "video_generating";
  const isUploadingAvatar = isUploadingHostAvatar || isUploadingGuestAvatar;
  const selectedHostAvatarValue = hostAvatarType === "preset" ? hostPresetId : hostUploadedImageUrl;
  const selectedGuestAvatarValue = guestAvatarType === "preset" ? guestPresetId : guestUploadedImageUrl;
  const voiceCustomizationPanel = showVoiceCustomizationPanel ? (
    <div className="studio-panel shadow-xl shadow-violet-950/10">
      <button
        type="button"
        onClick={() => setShowVoicePanel((current) => !current)}
        className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
      >
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-violet-300/80">{"\uD83C\uDF99\uFE0F"} Voice Settings</p>
          <h2 className="mt-2 text-2xl font-bold text-white">Customize Voices</h2>
        </div>
        <span className="rounded-2xl border border-white/10 bg-white/[0.055] px-4 py-2 text-sm font-semibold text-zinc-200">
          {showVoicePanel ? "Hide" : "Show"} {showVoicePanel ? "▴" : "▾"}
        </span>
      </button>

      {showVoicePanel ? (
        <div className="border-t border-white/10 px-6 py-6">
          <div className="space-y-5">
            <AudioVoiceCard
              title="HOST Voice"
              settings={hostAudioSettings}
              availableVoices={hostAvailableVoices}
              previewState={previewPlayback.role === "host" ? previewPlayback.phase : "idle"}
              onEngineChange={(engine) => handleAudioEngineChange("host", engine)}
              onLanguageChange={(languageCode) => handleAudioLanguageChange("host", languageCode)}
              onVoiceChange={(voiceId) => handleAudioVoiceChange("host", voiceId)}
              onPreview={() => void handlePreviewAudioVoice("host")}
              onOpenCloneModal={() => openVoiceCloneModal("host")}
            />

            <AudioVoiceCard
              title="GUEST Voice"
              settings={guestAudioSettings}
              availableVoices={guestAvailableVoices}
              previewState={previewPlayback.role === "guest" ? previewPlayback.phase : "idle"}
              onEngineChange={(engine) => handleAudioEngineChange("guest", engine)}
              onLanguageChange={(languageCode) => handleAudioLanguageChange("guest", languageCode)}
              onVoiceChange={(voiceId) => handleAudioVoiceChange("guest", voiceId)}
              onPreview={() => void handlePreviewAudioVoice("guest")}
              onOpenCloneModal={() => openVoiceCloneModal("guest")}
            />
          </div>

          {languageErrorMessage ? (
            <div className="premium-panel mt-5 border-amber-300/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
              {languageErrorMessage}
            </div>
          ) : null}

          {audioSettingsErrorMessage ? (
            <div className="premium-panel mt-5 border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {audioSettingsErrorMessage}
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => void handleRegenerateAudio()}
            disabled={
              isApplyingAudioSettings ||
              !resolveAudioRequestSettings(hostAudioSettings).voiceId ||
              !resolveAudioRequestSettings(guestAudioSettings).voiceId
            }
            className="premium-button mt-6 w-full px-5 py-4 text-base"
          >
            {isApplyingAudioSettings ? (
              <span className="status-pulse" aria-hidden="true" />
            ) : null}
            <span>{isApplyingAudioSettings ? "Regenerating Audio..." : "\uD83C\uDF99\uFE0F Regenerate Audio"}</span>
          </button>
        </div>
      ) : null}
    </div>
  ) : null;

  async function handleGenerate() {
    scriptDirtyRef.current = false;
    setErrorMessage(null);
    setScriptErrorMessage(null);
    setScriptSavedMessage(null);
    setShowScriptRefreshActions(false);
    setIsGenerating(true);

    setEpisode((current) =>
      current
        ? {
            ...current,
            status: "scripting",
          }
        : createEpisodeFallback(episodeId, "scripting")
    );

    try {
      const response = (await generateEpisode(episodeId)) as EpisodeResponse;
      const nextEpisode = toEpisode(response, episodeId);

      if (nextEpisode) {
        setEpisode(nextEpisode);
        setErrorMessage(null);
      } else if (response?.detail || response?.message) {
        setEpisode((current) =>
          current
            ? {
                ...current,
                status: "error",
              }
            : createEpisodeFallback(episodeId, "error")
        );
        setErrorMessage(getErrorMessage(response));
      }
    } catch (error) {
      setEpisode((current) =>
        current
          ? {
              ...current,
              status: "error",
            }
          : createEpisodeFallback(episodeId, "error")
      );
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not generate this episode right now."
      );
    } finally {
      setIsGenerating(false);
      void fetchEpisodeStatus(true);
    }
  }

  function markScriptDirty() {
    scriptDirtyRef.current = true;
    setScriptSavedMessage(null);
    setShowScriptRefreshActions(false);
    setScriptErrorMessage(null);
  }

  function handleScriptLineChange(index: number, value: string) {
    markScriptDirty();
    setScriptTurns((current) =>
      current.map((turn, turnIndex) => (turnIndex === index ? { ...turn, line: value } : turn))
    );
  }

  function handleAddScriptLine(speaker: ScriptSpeaker) {
    const nextIndex = scriptTurns.length;
    markScriptDirty();
    setIsScriptExpanded(true);
    setEditingScriptIndex(nextIndex);
    setScriptTurns((current) => [...current, { speaker, line: "" }]);
  }

  function handleDeleteScriptLine(index: number) {
    markScriptDirty();
    setScriptTurns((current) => current.filter((_, turnIndex) => turnIndex !== index));
    setEditingScriptIndex((current) => {
      if (current === null) {
        return null;
      }
      if (current === index) {
        return null;
      }
      return current > index ? current - 1 : current;
    });
  }

  async function handleSaveScript() {
    if (!episode) {
      return;
    }

    const normalizedTurns = scriptTurns.map((turn) => ({
      speaker: turn.speaker,
      line: turn.line.trim(),
    }));

    if (!normalizedTurns.length) {
      setScriptErrorMessage("Add at least one HOST or GUEST line before saving the script.");
      return;
    }

    const invalidTurn = normalizedTurns.findIndex((turn) => !turn.line);
    if (invalidTurn >= 0) {
      setScriptErrorMessage(`Line ${invalidTurn + 1} is empty. Please add text before saving.`);
      setEditingScriptIndex(invalidTurn);
      return;
    }

    setIsSavingScript(true);
    setScriptErrorMessage(null);
    setAudioSettingsErrorMessage(null);

    try {
      await updateEpisodeScript(episode.id, normalizedTurns);
      scriptDirtyRef.current = false;
      setEditingScriptIndex(null);
      setScriptTurns(normalizedTurns);
      setEpisode((current) =>
        current
          ? {
              ...current,
              status: "script_ready",
              script_json: normalizedTurns,
            }
          : current
      );
      setScriptSavedMessage("Script updated! Now regenerate audio/video:");
      setShowScriptRefreshActions(true);
      await fetchEpisodeStatus(true);
    } catch (error) {
      setScriptErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not save the updated script right now."
      );
    } finally {
      setIsSavingScript(false);
    }
  }

  async function handleRegenerateScript() {
    if (!episode) {
      return;
    }

    scriptDirtyRef.current = false;
    setScriptErrorMessage(null);
    setAudioSettingsErrorMessage(null);
    setScriptSavedMessage(null);
    setShowScriptRefreshActions(false);
    setIsRegeneratingScript(true);
    setEpisode((current) => (current ? { ...current, status: "scripting" } : current));

    try {
      const response = (await generateEpisodeScript(episode.id)) as EpisodeResponse;
      const nextEpisode = toEpisode(response, episodeId);

      if (!nextEpisode) {
        throw new Error(getErrorMessage(response));
      }

      setEpisode(nextEpisode);
      setScriptTurns(nextEpisode.script_json);
      setEditingScriptIndex(null);
    } catch (error) {
      setScriptErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not regenerate the script right now."
      );
      setEpisode((current) => (current ? { ...current, status: "error" } : current));
    } finally {
      setIsRegeneratingScript(false);
      void fetchEpisodeStatus(true);
    }
  }

  async function handleRegenerateAudio() {
    if (!episode) {
      return;
    }

    const hostRequest = resolveAudioRequestSettings(hostAudioSettings);
    const guestRequest = resolveAudioRequestSettings(guestAudioSettings);
    const resolvedLanguageCode = resolveAudioLanguageCode(hostRequest, guestRequest);

    setAudioSettingsErrorMessage(null);
    setScriptErrorMessage(null);
    setShowScriptRefreshActions(false);
    setIsApplyingAudioSettings(true);
    setEpisode((current) => (current ? { ...current, status: "synthesizing" } : current));

    const payload: GenerateEpisodeAudioInput = {
      language_code: resolvedLanguageCode,
      host_engine: hostRequest.engine,
      host_voice_id: hostRequest.voiceId,
      guest_engine: guestRequest.engine,
      guest_voice_id: guestRequest.voiceId,
    };

    try {
      const response = (await generateEpisodeAudio(episode.id, payload)) as EpisodeResponse;
      const nextEpisode = toEpisode(response, episodeId);

      if (!nextEpisode) {
        throw new Error(getErrorMessage(response));
      }

      scriptDirtyRef.current = false;
      setEpisode(nextEpisode);
      setScriptTurns(nextEpisode.script_json);
      setScriptSavedMessage(null);
      setAudioRefreshKey((current) => current + 1);
    } catch (error) {
      setAudioSettingsErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not regenerate audio for this script right now."
      );
      setEpisode((current) => (current ? { ...current, status: "error" } : current));
    } finally {
      setIsApplyingAudioSettings(false);
      void fetchEpisodeStatus(true);
    }
  }

  function clearVoiceRecordingTimers() {
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }

    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = null;
    }
  }

  function cleanupVoiceRecordingResources() {
    clearVoiceRecordingTimers();

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore cleanup stop errors.
      }
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current = null;
    }

    recordedChunksRef.current = [];
    setIsRecordingVoiceSample(false);
    setRecordingCountdown(10);
  }

  function revokeObjectUrl(url: string) {
    if (url.startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }

  function setVoiceCloneSample(file: File, sampleUrl?: string) {
    setVoiceCloneModal((current) => {
      if (!current) {
        revokeObjectUrl(sampleUrl || "");
        return current;
      }

      revokeObjectUrl(current.sampleUrl);
      return {
        ...current,
        sampleFile: file,
        sampleName: file.name,
        sampleUrl: sampleUrl || URL.createObjectURL(file),
      };
    });
  }

  async function handlePreviewAudioVoice(role: AudioRole) {
    if (!episode) {
      return;
    }

    const settings = role === "host" ? hostAudioSettings : guestAudioSettings;
    const engine = settings.engine;
    const previewText = getPreviewText(role);
    const requestSettings =
      engine === "gtts"
        ? {
            engine,
            languageCode: settings.languageCode || "en",
            voiceId: settings.languageCode || "en",
          }
        : engine === "sarvam"
          ? {
              engine,
              languageCode: settings.languageCode || episode.language_code,
              voiceId: settings.voiceId,
            }
          : {
              engine,
              languageCode: "en",
              voiceId: settings.voiceId,
            };
    const previewKey = `${requestSettings.engine}:${requestSettings.languageCode}:${requestSettings.voiceId}`;

    if (!requestSettings.voiceId) {
      return;
    }

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }

    setPreviewPlayback({
      role,
      voiceId: previewKey,
      phase: "loading",
    });
    setAudioSettingsErrorMessage(null);

    try {
      const response = await previewVoice({
        text: previewText,
        language_code: requestSettings.languageCode,
        engine,
        voice_id: requestSettings.voiceId,
      });
      if (!response?.preview_url) {
        throw new Error("Preview audio could not be generated.");
      }

      const audio = new Audio(response.preview_url);
      previewAudioRef.current = audio;
      audio.onended = () => {
        if (previewAudioRef.current === audio) {
          previewAudioRef.current = null;
        }
        setPreviewPlayback((current) =>
          current.role === role && current.voiceId === previewKey
            ? { role: null, voiceId: "", phase: "idle" }
            : current
        );
      };
      audio.onerror = () => {
        if (previewAudioRef.current === audio) {
          previewAudioRef.current = null;
        }
        setPreviewPlayback((current) =>
          current.role === role && current.voiceId === previewKey
            ? { role: null, voiceId: "", phase: "idle" }
            : current
        );
      };

      await audio.play();
      setPreviewPlayback({
        role,
        voiceId: previewKey,
        phase: "playing",
      });
    } catch (error) {
      setPreviewPlayback({
        role: null,
        voiceId: "",
        phase: "idle",
      });
      setAudioSettingsErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not generate the voice preview right now."
      );
    }
  }

  function openVoiceCloneModal(role: AudioRole) {
    setVoiceCloneErrorMessage(null);
    setRecordingCountdown(10);
    setVoiceCloneModal({
      role,
      sampleUrl: "",
      sampleFile: null,
      sampleName: "",
    });
  }

  function closeVoiceCloneModal() {
    cleanupVoiceRecordingResources();
    setVoiceCloneModal((current) => {
      if (current) {
        revokeObjectUrl(current.sampleUrl);
      }
      return null;
    });
    setVoiceCloneErrorMessage(null);
  }

  async function stopVoiceRecordingAndStore() {
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      return;
    }

    try {
      const audioBlob = await new Promise<Blob>((resolve, reject) => {
        recorder.addEventListener(
          "stop",
          () => {
            resolve(new Blob(recordedChunksRef.current, { type: recorder.mimeType || "audio/webm" }));
          },
          { once: true }
        );
        recorder.addEventListener(
          "error",
          () => {
            reject(new Error("Voice recording failed."));
          },
          { once: true }
        );

        try {
          recorder.requestData();
          recorder.stop();
        } catch (error) {
          reject(error instanceof Error ? error : new Error("Could not stop voice recording."));
        }
      });

      const mimeType = audioBlob.type || recorder.mimeType || getPreferredRecordingMimeType();
      const extension = mimeType.includes("wav") ? "wav" : mimeType.includes("mp4") ? "m4a" : "webm";
      const file = new File([audioBlob], `voice-sample.${extension}`, {
        type: mimeType || `audio/${extension}`,
      });
      setVoiceCloneSample(file);
    } catch (error) {
      setVoiceCloneErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not capture your voice sample."
      );
    } finally {
      cleanupVoiceRecordingResources();
    }
  }

  async function handleStartVoiceRecording() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceCloneErrorMessage("This browser does not support voice recording.");
      return;
    }

    setVoiceCloneErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getPreferredRecordingMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.start();
      setIsRecordingVoiceSample(true);
      setRecordingCountdown(10);
      clearVoiceRecordingTimers();
      recordingIntervalRef.current = setInterval(() => {
        setRecordingCountdown((current) => (current > 1 ? current - 1 : 1));
      }, 1000);
      recordingTimeoutRef.current = setTimeout(() => {
        void stopVoiceRecordingAndStore();
      }, 10000);
    } catch (error) {
      cleanupVoiceRecordingResources();
      setVoiceCloneErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Microphone access was denied or unavailable."
      );
    }
  }

  function handleVoiceCloneFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setVoiceCloneErrorMessage(null);
    setVoiceCloneSample(file);
  }

  async function handleUseClonedVoice() {
    if (!voiceCloneModal?.sampleFile) {
      return;
    }

    setIsSavingVoiceSample(true);
    setVoiceCloneErrorMessage(null);

    try {
      const response = await uploadVoiceSample(voiceCloneModal.sampleFile);
      const filePath =
        response?.file_path ||
        response?.filePath ||
        response?.path ||
        response?.sample_path;

      if (!filePath) {
        setVoiceCloneErrorMessage(`Upload failed: ${JSON.stringify(response)}`);
        return;
      }

      const fileUrl =
        response?.file_url ||
        response?.fileUrl ||
        voiceCloneModal.sampleUrl;

      const customSample: AudioVoiceSample = {
        filePath,
        fileUrl,
        fileName: voiceCloneModal.sampleFile.name,
      };

      if (voiceCloneModal.role === "host") {
        setHostAudioSettings((current) => ({
          ...current,
          languageCode: current.languageCode || episode?.language_code || "en",
          customSample,
        }));
      } else {
        setGuestAudioSettings((current) => ({
          ...current,
          languageCode: current.languageCode || episode?.language_code || "en",
          customSample,
        }));
      }

      closeVoiceCloneModal();
    } catch (error) {
      setVoiceCloneErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not save this voice sample right now."
      );
    } finally {
      setIsSavingVoiceSample(false);
    }
  }

  async function handleAvatarUpload(speaker: "host" | "guest", event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setVideoErrorMessage(null);
    setAvatarErrorMessage(null);

    if (speaker === "host") {
      setIsUploadingHostAvatar(true);
    } else {
      setIsUploadingGuestAvatar(true);
    }

    try {
      const response = await uploadAvatar(file);
      if (!response?.image_url) {
        throw new Error("Avatar upload did not return an image URL.");
      }

      if (speaker === "host") {
        setHostAvatarType("upload");
        setHostUploadedImageUrl(response.image_url);
        setHostUploadedFileName(file.name);
      } else {
        setGuestAvatarType("upload");
        setGuestUploadedImageUrl(response.image_url);
        setGuestUploadedFileName(file.name);
      }
    } catch (error) {
      setVideoErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not upload the avatar image right now."
      );
    } finally {
      if (speaker === "host") {
        setIsUploadingHostAvatar(false);
      } else {
        setIsUploadingGuestAvatar(false);
      }
    }
  }

  async function handleShareVideo() {
    if (!videoUrl) {
      return;
    }

    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: episode?.topic || "AI Video Podcast",
          url: videoUrl,
        });
        setShareMessage("Share sheet opened.");
        return;
      }

      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(videoUrl);
        setShareMessage("Video link copied to clipboard.");
        return;
      }

      setShareMessage("Copy the video URL from your browser to share it.");
    } catch (error) {
      setShareMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not share the video right now."
      );
    }
  }
  async function handleCreateVideo() {
    if (!episode) {
      return;
    }

    if (!selectedHostAvatarValue || !selectedGuestAvatarValue) {
      setVideoErrorMessage("Please choose or upload both HOST and GUEST avatars before generating video.");
      return;
    }

    const hostRequest = resolveAudioRequestSettings(hostAudioSettings);
    const guestRequest = resolveAudioRequestSettings(guestAudioSettings);

    const payload: CreateVideoInput = {
      episode_id: episode.id,
      background_style: backgroundStyle,
      host_avatar_type: hostAvatarType,
      host_avatar_value: selectedHostAvatarValue,
      guest_avatar_type: guestAvatarType,
      guest_avatar_value: selectedGuestAvatarValue,
      host_engine: hostRequest.engine,
      host_voice: hostRequest.voiceId,
      guest_engine: guestRequest.engine,
      guest_voice: guestRequest.voiceId,
    };

    setVideoErrorMessage(null);
    setShareMessage(null);
    setVideoStatus("video_generating");
    setVideoProgressStage(videoProgressStages[0]);
    setVideoProgressPercent(0);
    setIsGeneratingVideo(true);
    stopVideoPolling();
    void fetchVideoProgressState(true);

    try {
      const response = await createVideo(payload);
      if (!response?.video_url) {
        throw new Error(getErrorMessage(response));
      }

      setVideoUrl(response.video_url);
      setVideoStatus("video_done");
      setVideoProgressStage("complete");
      setVideoProgressPercent(100);
      stopVideoPolling();
      setIsGeneratingVideo(false);
      await fetchEpisodeStatus(true);
    } catch (error) {
      setVideoStatus("video_error");
      setVideoProgressStage("error");
      setVideoProgressPercent(0);
      setVideoErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not generate the video podcast right now."
      );
      stopVideoPolling();
      setIsGeneratingVideo(false);
      await fetchEpisodeStatus(true);
    }
  }

  if (isLoading && !episode) {
    return (
      <main className="cinematic-page">
        <PageTransition className="mx-auto flex min-h-[calc(100vh-6rem)] max-w-2xl flex-col items-center justify-center gap-4">
          <ShimmerCard className="w-full" lines={4} />
          <div className="premium-loader flex items-center gap-3 text-zinc-200">
            <span className="status-pulse" aria-hidden="true" />
            <span>Loading episode...</span>
          </div>
        </PageTransition>
      </main>
    );
  }

  if (!isLoading && !episode && errorMessage) {
    return (
      <main className="cinematic-page">
        <PageTransition className="mx-auto flex min-h-[calc(100vh-6rem)] max-w-2xl items-center justify-center">
          <HoverTiltCard className="premium-card w-full border-rose-300/20 bg-rose-500/10 p-6 text-center" intensity={4}>
            <h1 className="text-2xl font-semibold text-white">Could not load this episode</h1>
            <p className="mt-3 text-sm text-rose-100/90">{errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="premium-button mt-6 px-5 py-3 text-sm"
            >
              Refresh Page
            </button>
          </HoverTiltCard>
        </PageTransition>
      </main>
    );
  }

  return (
    <main className="cinematic-page">
      <PageTransition className="cinematic-wide max-w-5xl">
        <div className="mb-5">
          <Link
            href="/dashboard"
            className="premium-button-secondary px-4 py-2.5 text-sm"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Dashboard</span>
          </Link>
        </div>

        <ParallaxSection className="studio-console overflow-hidden" strength={38}>
          <div className="border-b border-white/10 bg-gradient-to-br from-violet-600/15 via-slate-950/70 to-cyan-950/20 px-8 py-8 sm:px-10">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-3">
                  <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/35 to-cyan-400/15 shadow-2xl shadow-violet-950/30 ring-1 ring-violet-300/25">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-7 w-7 text-violet-200"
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
                <div>
                  <p className="text-sm uppercase tracking-[0.25em] text-violet-300/80">Episode Detail</p>
                  <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                    {episode?.topic || `Episode ${episodeId}`}
                  </h1>
                </div>
              </div>

              <div className="premium-chip h-fit border-violet-300/25 bg-violet-500/10 text-violet-100">
                {getStatusBadge(episode?.status ?? "pending")}
              </div>
            </div>
          </div>

          <div className="space-y-8 px-8 py-8 sm:px-10">
            {episode?.status === "pending" ? (
              <ScrollReveal className="studio-panel p-6 transition-all duration-500">
                <h2 className="text-xl font-semibold text-white">Ready to generate</h2>
                <p className="mt-3 max-w-2xl text-zinc-400">
                  Your episode shell is ready. Start generation to create the script, voices, and final mixed audio.
                </p>
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={isGenerating}
                  className="premium-button mt-6 px-5 py-3 text-base"
                >
                  {isGenerating ? (
                    <span className="status-pulse" aria-hidden="true" />
                  ) : null}
                  <span>{isGenerating ? "Starting..." : "Generate Podcast"}</span>
                </button>
              </ScrollReveal>
            ) : null}

            {episode && (isProgressStatus(episode.status) || hasAudioReady(episode.status)) ? (
              <ScrollReveal className="render-console transition-all duration-500 ease-out">
                <div className="flex items-center gap-4">
                  <div className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-2xl ring-1 ring-violet-400/20 ${hasAudioReady(episode.status) ? "" : "animate-pulse"}`}>
                    {currentStage?.icon}
                  </div>
                  <div>
                    <p className="text-sm uppercase tracking-[0.2em] text-violet-300/80">Current Stage</p>
                    <p className="mt-1 text-2xl font-semibold text-white transition-all duration-500">
                      {currentStage?.label}
                    </p>
                  </div>
                </div>

                <AnimatedStageTracker
                  className="mt-8"
                  stages={stageOrder.map((stage, index) => {
                    const currentIndex = stageOrder.indexOf(
                      hasAudioReady(episode.status)
                        ? "done"
                        : (episode.status as keyof typeof stageMeta)
                    );
                    const active = !hasAudioReady(episode.status) && episode.status === stage;
                    const complete = currentIndex >= index;

                    return {
                      label: stageMeta[stage].label,
                      icon: stageMeta[stage].icon,
                      state: active ? "active" : complete ? "done" : "waiting",
                    };
                  })}
                />
              </ScrollReveal>
            ) : null}

            {hasScriptSection ? (
              <ScrollReveal className="script-workspace p-6">
                <button
                  type="button"
                  onClick={() => setIsScriptExpanded((current) => !current)}
                  className="flex w-full items-center justify-between gap-4 text-left"
                >
                  <div>
                    <p className="text-sm uppercase tracking-[0.2em] text-violet-300/80">📝 Script</p>
                    <h2 className="mt-2 text-2xl font-bold text-white">View/Edit Script</h2>
                    <p className="mt-2 text-sm text-zinc-400">
                      Review each HOST and GUEST turn before regenerating the episode audio or video.
                    </p>
                  </div>
                  <span className="rounded-2xl border border-white/10 bg-white/[0.055] px-4 py-2 text-sm font-semibold text-zinc-200">
                    {isScriptExpanded ? "Collapse" : "Expand"}
                  </span>
                </button>

                {isScriptExpanded ? (
                  <>
                    <StaggerGroup className="mt-6 space-y-4" stagger={0.045}>
                      {scriptTurns.length ? (
                        scriptTurns.map((turn, index) => (
                          <ScriptTurnCard
                            key={`${turn.speaker}-${index}`}
                            turn={turn}
                            index={index}
                            isEditing={editingScriptIndex === index}
                            onToggleEdit={() => {
                              setEditingScriptIndex((current) => (current === index ? null : index));
                              setScriptErrorMessage(null);
                            }}
                            onDelete={() => handleDeleteScriptLine(index)}
                            onLineChange={(value) => handleScriptLineChange(index, value)}
                          />
                        ))
                      ) : (
                        <div className="premium-panel px-4 py-4 text-sm text-zinc-400">
                          The script will appear here once generation finishes. You can then edit lines, remove turns, or add new HOST and GUEST dialogue.
                        </div>
                      )}
                    </StaggerGroup>

                    <div className="mt-5 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => handleAddScriptLine("HOST")}
                        className="premium-button-secondary border-violet-300/30 bg-violet-500/10 px-4 py-3 text-sm text-violet-100"
                      >
                        + Add HOST line
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddScriptLine("GUEST")}
                        className="premium-button-secondary border-fuchsia-300/25 bg-fuchsia-500/10 px-4 py-3 text-sm text-fuchsia-100"
                      >
                        + Add GUEST line
                      </button>
                    </div>

                    <div className="mt-6 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => void handleSaveScript()}
                        disabled={isSavingScript}
                        className="premium-button px-5 py-3 text-sm"
                      >
                        <span>{isSavingScript ? "…" : "💾"}</span>
                        <span>{isSavingScript ? "Saving Script..." : "Save Script"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRegenerateScript()}
                        disabled={isRegeneratingScript || isGenerating}
                        className="premium-button-secondary px-5 py-3 text-sm"
                      >
                        <span>{isRegeneratingScript ? "…" : "🔄"}</span>
                        <span>{isRegeneratingScript ? "Regenerating Script..." : "Regenerate Script"}</span>
                      </button>
                    </div>

                    {scriptErrorMessage ? (
                      <div className="mt-4 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                        {scriptErrorMessage}
                      </div>
                    ) : null}

                    {audioSettingsErrorMessage ? (
                      <div className="mt-4 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                        {audioSettingsErrorMessage}
                      </div>
                    ) : null}

                    {scriptSavedMessage ? (
                      <div className="mt-5 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-4">
                        <p className="text-sm font-medium text-emerald-100">{scriptSavedMessage}</p>
                        {showScriptRefreshActions ? (
                          <div className="mt-4 flex flex-wrap gap-3">
                            <button
                              type="button"
                              onClick={() => void handleRegenerateAudio()}
                              disabled={isApplyingAudioSettings}
                              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <span>{isApplyingAudioSettings ? "…" : "🎙️"}</span>
                              <span>{isApplyingAudioSettings ? "Regenerating Audio..." : "Regenerate Audio"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCreateVideo()}
                              disabled={!hasAudioSection || isGeneratingVideo}
                              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-900 px-5 py-3 text-sm font-semibold text-zinc-100 transition hover:border-violet-400/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <span>{isGeneratingVideo ? "…" : "🎬"}</span>
                              <span>{isGeneratingVideo ? "Generating Video..." : "Regenerate Video"}</span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : null}
              </ScrollReveal>
            ) : null}

            {showVoiceCustomizationPanel && !hasAudioSection ? (
              <ScrollReveal className="studio-panel p-6 shadow-xl shadow-violet-950/10">
                <div className="mb-6">
                  <p className="text-sm uppercase tracking-[0.2em] text-violet-300/80">{"\uD83C\uDF99\uFE0F"} Voices</p>
                  <h2 className="mt-2 text-2xl font-bold text-white">Customize Voices</h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    Choose the voice engine and speaker for HOST and GUEST, then regenerate the episode audio with your selections.
                  </p>
                </div>

                <StaggerGroup className="grid gap-5 xl:grid-cols-2" itemClassName="h-full" stagger={0.09}>
                  <AudioVoiceCard
                    title="HOST Voice"
                    settings={hostAudioSettings}
                    availableVoices={hostAvailableVoices}
                    previewState={previewPlayback.role === "host" ? previewPlayback.phase : "idle"}
                    onEngineChange={(engine) => handleAudioEngineChange("host", engine)}
                    onLanguageChange={(languageCode) => handleAudioLanguageChange("host", languageCode)}
                    onVoiceChange={(voiceId) => handleAudioVoiceChange("host", voiceId)}
                    onPreview={() => void handlePreviewAudioVoice("host")}
                    onOpenCloneModal={() => openVoiceCloneModal("host")}
                  />

                  <AudioVoiceCard
                    title="GUEST Voice"
                    settings={guestAudioSettings}
                    availableVoices={guestAvailableVoices}
                    previewState={previewPlayback.role === "guest" ? previewPlayback.phase : "idle"}
                    onEngineChange={(engine) => handleAudioEngineChange("guest", engine)}
                    onLanguageChange={(languageCode) => handleAudioLanguageChange("guest", languageCode)}
                    onVoiceChange={(voiceId) => handleAudioVoiceChange("guest", voiceId)}
                    onPreview={() => void handlePreviewAudioVoice("guest")}
                    onOpenCloneModal={() => openVoiceCloneModal("guest")}
                  />
                </StaggerGroup>

                {languageErrorMessage ? (
                  <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                    {languageErrorMessage}
                  </div>
                ) : null}

                {audioSettingsErrorMessage ? (
                  <div className="mt-5 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                    {audioSettingsErrorMessage}
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => void handleRegenerateAudio()}
                  disabled={
                    isApplyingAudioSettings ||
                    !hostAudioSettings.voiceId ||
                    !guestAudioSettings.voiceId
                  }
                  className="mt-6 inline-flex w-full items-center justify-center gap-3 rounded-2xl bg-violet-600 px-5 py-4 text-base font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isApplyingAudioSettings ? (
                    <span className="status-pulse" aria-hidden="true" />
                  ) : null}
                  <span>
                    {isApplyingAudioSettings ? "Regenerating Audio..." : "🎙️ Regenerate Audio with these voices"}
                  </span>
                </button>
              </ScrollReveal>
            ) : null}

            {canShowVideoTools ? (
              <>
              <HoverTiltCard className="media-frame p-6 transition-all duration-500 ease-out" intensity={4}>
                  <div className="mb-6 flex flex-col gap-2">
                    <p className="text-sm uppercase tracking-[0.2em] text-violet-300/80">Final Audio</p>
                    <h2 className="text-2xl font-bold text-white">{episode?.topic}</h2>
                  </div>

                  {episode?.audio_url ? (
                    <audio
                      key={`${audioRefreshKey}-${episode.host_voice_id}-${episode.guest_voice_id}-${episode.status}`}
                      controls
                      src={`${episode.audio_url}${episode.audio_url.includes("?") ? "&" : "?"}v=${audioRefreshKey}`}
                      className="w-full rounded-2xl border border-white/10 bg-slate-950/80 p-3"
                    >
                      Your browser does not support the audio element.
                    </audio>
                  ) : (
                    <div className="premium-panel border-amber-300/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                      The episode is marked ready, but no audio URL is available yet.
                    </div>
                  )}
                </HoverTiltCard>

                {voiceCustomizationPanel}

                <ScrollReveal className="studio-panel p-6 shadow-xl shadow-violet-950/10">
                  <div className="flex flex-col gap-2">
                    <h2 className="text-2xl font-bold text-white">{"\uD83C\uDFAC Generate Video Podcast"}</h2>
                    <p className="text-zinc-400">
                      Pick a background vibe, choose presenter avatars, and render a polished split-screen video version of this episode.
                    </p>
                  </div>

                  <div className="studio-panel mt-6 p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-violet-300/80">Step 0</p>
                    <h3 className="mt-2 text-xl font-semibold text-white">{"\uD83C\uDFA8"} Choose Background Style</h3>
                    <StaggerGroup className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4" itemClassName="h-full" stagger={0.055}>
                      {backgroundStyleOptions.map((option) => (
                        <BackgroundStyleCard
                          key={option.id}
                          option={option}
                          selected={backgroundStyle === option.id}
                          onSelect={setBackgroundStyle}
                        />
                      ))}
                    </StaggerGroup>

                    <div className="premium-panel mt-5 border-violet-300/20 bg-violet-500/10 px-4 py-4">
                      <p className="text-sm font-medium text-violet-100">
                        {"\uD83E\uDD16"} AI will generate a custom background matching your topic:{" "}
                        <span className="font-semibold text-white">'{episode?.topic || "your episode"}'</span>
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-violet-100/90">
                        <span className="rounded-full border border-violet-400/20 bg-zinc-950/50 px-3 py-1.5">
                          Style: {selectedBackgroundStyle.label}
                        </span>
                        <span className="rounded-full border border-zinc-700 bg-zinc-950/50 px-3 py-1.5 text-zinc-300 normal-case tracking-normal">
                          {selectedBackgroundStyle.description}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-8 mb-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-violet-300/80">Step 1</p>
                    <h3 className="mt-2 text-xl font-semibold text-white">{"\uD83C\uDFAD"} Choose HOST and GUEST Avatars</h3>
                    <p className="mt-2 text-sm text-zinc-400">
                      Pick who appears on the left and right side of your podcast set before rendering.
                    </p>
                  </div>

                  {isLoadingAvatars ? (
                    <div className="premium-loader mt-6 flex items-center gap-3 px-4 py-3 text-zinc-300">
                      <span className="status-pulse" aria-hidden="true" />
                      <span>Loading preset avatars...</span>
                    </div>
                  ) : (
                    <StaggerGroup className="mt-6 grid gap-5 xl:grid-cols-2" itemClassName="h-full" stagger={0.09}>
                      <AvatarSelectorCard
                        title="HOST Avatar"
                        avatarType={hostAvatarType}
                        onAvatarTypeChange={setHostAvatarType}
                        avatarFilter={hostAvatarFilter}
                        onAvatarFilterChange={setHostAvatarFilter}
                        avatars={hostAvatarOptions}
                        selectedPresetId={hostPresetId}
                        onPresetSelect={setHostPresetId}
                        uploadedImageUrl={hostUploadedImageUrl}
                        uploadedFileName={hostUploadedFileName}
                        isUploading={isUploadingHostAvatar}
                        onUpload={(event) => void handleAvatarUpload("host", event)}
                      />

                      <AvatarSelectorCard
                        title="GUEST Avatar"
                        avatarType={guestAvatarType}
                        onAvatarTypeChange={setGuestAvatarType}
                        avatarFilter={guestAvatarFilter}
                        onAvatarFilterChange={setGuestAvatarFilter}
                        avatars={guestAvatarOptions}
                        selectedPresetId={guestPresetId}
                        onPresetSelect={setGuestPresetId}
                        uploadedImageUrl={guestUploadedImageUrl}
                        uploadedFileName={guestUploadedFileName}
                        isUploading={isUploadingGuestAvatar}
                        onUpload={(event) => void handleAvatarUpload("guest", event)}
                      />
                    </StaggerGroup>
                  )}

                  {avatarErrorMessage ? (
                    <div className="premium-panel mt-5 border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                      {avatarErrorMessage}
                    </div>
                  ) : null}

                  {videoErrorMessage ? (
                    <div className="premium-panel mt-5 border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                      {videoErrorMessage}
                    </div>
                  ) : null}

                  <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <button
                      type="button"
                      onClick={() => void handleCreateVideo()}
                      disabled={isLoadingAvatars || isUploadingAvatar || showVideoGenerationPanel}
                      className="premium-button px-6 py-3 text-base"
                    >
                      {showVideoGenerationPanel ? (
                        <span className="status-pulse" aria-hidden="true" />
                      ) : null}
                      <span>{showVideoGenerationPanel ? "Generating Video..." : "\uD83C\uDFAC Generate Video"}</span>
                    </button>
                  </div>

                  {showVideoGenerationPanel ? (
                    <ScrollReveal className="render-console mt-6" delay={0.04}>
                      <p className="text-sm uppercase tracking-[0.2em] text-amber-300/80">{"\uD83C\uDFAC"} Rendering</p>
                      <h3 className="mt-2 text-2xl font-bold text-white">Generating Your Video Podcast</h3>

                      <AnimatedStageTracker
                        className="mt-6"
                        stages={[
                          { label: "Script ready", icon: getVideoStepIcon("done"), state: "done" },
                          { label: "Audio generated", icon: getVideoStepIcon("done"), state: "done" },
                          {
                            label:
                              videoWaitingSteps.backgroundState === "active"
                                ? "Creating background image..."
                                : videoWaitingSteps.backgroundState === "done"
                                  ? "Background image created"
                                  : "Background image created (waiting)",
                            icon: getVideoStepIcon(videoWaitingSteps.backgroundState),
                            state: videoWaitingSteps.backgroundState,
                          },
                          {
                            label:
                              videoWaitingSteps.hostState === "active"
                                ? videoProgressDetails.totalTurns
                                  ? `Animating HOST avatar... (${videoProgressDetails.currentTurn}/${videoProgressDetails.totalTurns} turns)`
                                  : "Animating HOST avatar..."
                                : videoWaitingSteps.hostState === "done"
                                  ? "HOST avatar animation complete"
                                  : "Animating HOST avatar (waiting)",
                            icon: getVideoStepIcon(videoWaitingSteps.hostState),
                            state: videoWaitingSteps.hostState,
                          },
                          {
                            label:
                              videoWaitingSteps.guestState === "active"
                                ? videoProgressDetails.totalTurns
                                  ? `Animating GUEST avatar... (${videoProgressDetails.currentTurn}/${videoProgressDetails.totalTurns} turns)`
                                  : "Animating GUEST avatar..."
                                : videoWaitingSteps.guestState === "done"
                                  ? "GUEST avatar animation complete"
                                  : "Animating GUEST avatar (waiting)",
                            icon: getVideoStepIcon(videoWaitingSteps.guestState),
                            state: videoWaitingSteps.guestState,
                          },
                          {
                            label:
                              videoWaitingSteps.finalState === "active"
                                ? "Compositing final video..."
                                : videoWaitingSteps.finalState === "done"
                                  ? "Final video composited"
                                  : "Compositing final video (waiting)",
                            icon: getVideoStepIcon(videoWaitingSteps.finalState),
                            state: videoWaitingSteps.finalState,
                          },
                        ]}
                      />

                      <div className="premium-panel mt-5 p-4">
                        <div className="flex items-center justify-between gap-4 text-sm font-medium text-amber-100">
                          <span>{videoProgressStage}</span>
                          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-200/90">
                            {videoProgressPercent}%
                          </span>
                        </div>
                        <div className="progress-track mt-3 h-3">
                          <div
                            className="progress-fill"
                            style={{ width: `${videoProgressPercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="premium-panel mt-5 px-4 py-3 text-sm text-zinc-200">
                        <span className="font-medium text-white">{"\u23F1\uFE0F"} Estimated time:</span>{" "}
                        {formatEstimatedMinutes(videoProgressDetails.estimatedMinutesRemaining)}
                      </div>

                      <div className="premium-panel mt-4 border-amber-300/20 bg-amber-500/10 px-4 py-4 text-sm leading-6 text-amber-100">
                        <span className="font-medium">{"\uD83D\uDCA1"} Tip:</span> Video generation runs in background. You can browse other episodes while waiting.
                      </div>

                      <Link
                        href="/dashboard"
                        className="premium-button-secondary mt-5 px-5 py-3 text-sm"
                      >
                        {"\uD83C\uDFE0"} Go to Dashboard (generation continues in background)
                      </Link>
                    </ScrollReveal>
                  ) : null}

                  {videoStatus === "video_done" && videoUrl ? (
                    <HoverTiltCard className="media-frame mt-8 border-emerald-300/20 bg-emerald-500/5 p-5" intensity={4}>
                      <p className="text-sm uppercase tracking-[0.2em] text-emerald-300/80">Video Ready</p>
                      <h3 className="mt-3 text-2xl font-bold text-white">Your AI video podcast is ready!</h3>
                      <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-300">
                        The themed background is rendered behind both avatars, with HOST on the left and GUEST on the right for a professional podcast studio feel.
                      </p>
                      <video controls width="100%" className="mt-5 w-full rounded-3xl border border-white/10 bg-slate-950/80">
                        <source src={videoUrl} type="video/mp4" />
                      </video>
                      <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/90">
                        <span className="rounded-full border border-zinc-700 bg-zinc-950/60 px-3 py-1.5">
                          HOST Left
                        </span>
                        <span className="rounded-full border border-zinc-700 bg-zinc-950/60 px-3 py-1.5">
                          GUEST Right
                        </span>
                      </div>
                      <div className="mt-5 flex flex-wrap gap-3">
                        <a
                          href={videoUrl}
                          download
                          className="premium-button px-5 py-3 text-sm"
                        >
                          Download Video
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleShareVideo()}
                          className="premium-button-secondary px-5 py-3 text-sm"
                        >
                          Share
                        </button>
                      </div>
                      {shareMessage ? (
                        <p className="mt-3 text-sm text-zinc-300">{shareMessage}</p>
                      ) : null}
                    </HoverTiltCard>
                  ) : null}
                </ScrollReveal>
              </>
            ) : null}

            {episode?.status === "error" ? (
              <div className="studio-panel border-rose-300/20 bg-rose-500/10 p-6 transition-all duration-500 ease-out">
                <h2 className="text-xl font-semibold text-white">Generation failed</h2>
                <p className="mt-3 text-rose-100/90">
                  {errorMessage || "Something went wrong while generating this podcast episode."}
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={isGenerating}
                    className="premium-button px-5 py-3 text-base"
                  >
                    {isGenerating ? (
                      <span className="status-pulse" aria-hidden="true" />
                    ) : null}
                    <span>{isGenerating ? "Retrying..." : "Retry Generation"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="premium-button-secondary border-rose-300/20 px-5 py-3 text-base"
                  >
                    Refresh Page
                  </button>
                </div>
              </div>
            ) : null}

            {errorMessage && episode?.status !== "error" ? (
              <div className="premium-panel border-rose-300/20 bg-rose-500/10 px-4 py-4 text-sm text-rose-100">
                <p>{errorMessage}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="premium-button-secondary mt-3 rounded-xl border-rose-300/20 px-4 py-2"
                >
                  Refresh Page
                </button>
              </div>
            ) : null}
          </div>
        </ParallaxSection>
      </PageTransition>

      <VoiceCloneModal
        openState={voiceCloneModal}
        countdown={recordingCountdown}
        isRecording={isRecordingVoiceSample}
        isSaving={isSavingVoiceSample}
        errorMessage={voiceCloneErrorMessage}
        onClose={closeVoiceCloneModal}
        onStartRecording={() => void handleStartVoiceRecording()}
        onFileSelect={handleVoiceCloneFileSelect}
        onUseVoice={() => void handleUseClonedVoice()}
      />
    </main>
  );
}


