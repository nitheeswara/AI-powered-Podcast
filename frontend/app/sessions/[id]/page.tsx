"use client";

import Link from "next/link";
import React, { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createVideo,
  endSession,
  getAvatars,
  getSession,
  getVideoProgress,
  getVideoStatus,
  respondToSession,
  respondToSessionText,
  uploadAvatar,
  type AvatarOption,
  type CreateVideoInput,
  type Session,
  type SessionMode,
  type SessionTurn,
  type VideoProgressResponse,
} from "@/lib/api";

type SessionPageProps = {
  params: {
    id: string;
  };
};

type SessionResponsePayload = Partial<Session> & {
  detail?: unknown;
  message?: string;
};

type SessionRespondResponse = {
  user_text?: string;
  ai_text?: string;
  ai_audio_url?: string;
  turn_number?: number;
  is_conversation_active?: boolean;
  detail?: unknown;
  message?: string;
};

type SessionEndResponse = {
  final_audio_url?: string;
  total_turns?: number;
  duration_estimate?: number;
  episode_id?: string;
  detail?: unknown;
  message?: string;
};

type InputMode = "voice" | "text";
type AvatarSource = "preset" | "upload";
type BackgroundStyle = "auto" | "studio" | "nature" | "abstract";
type VideoGenerationStatus = "idle" | "generating" | "done" | "error";

type VideoResponse = {
  episode_id?: string;
  status?: string;
  video_url?: string;
  detail?: unknown;
  message?: string;
};

type SessionAvatarPickerCardProps = {
  title: string;
  avatarType: AvatarSource;
  onAvatarTypeChange: (value: AvatarSource) => void;
  avatars: AvatarOption[];
  selectedPresetId: string;
  onPresetSelect: (id: string) => void;
  uploadedImageUrl: string;
  uploadedFileName: string;
  isUploading: boolean;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
};

type BackgroundOption = {
  id: BackgroundStyle;
  label: string;
  description: string;
};

type BrowserWindow = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
};

const videoProgressStages = [
  "🎨 Generating themed background...",
  "🎭 Animating HOST avatar...",
  "🎭 Animating GUEST avatar...",
  "🎬 Compositing final video...",
] as const;

const backgroundOptions: BackgroundOption[] = [
  { id: "auto", label: "Auto AI", description: "Let AI choose the best cinematic setup for this topic." },
  { id: "studio", label: "Studio", description: "Professional desk layout with polished broadcast lighting." },
  { id: "nature", label: "Nature", description: "Warm scenic backdrop with plants, skyline, or open air." },
  { id: "abstract", label: "Abstract", description: "Modern shapes, glow, and artistic visual texture." },
];

const fallbackHostAvatars: AvatarOption[] = [
  {
    id: "avatar_male_1",
    name: "James",
    gender: "male",
    thumbnail: "https://randomuser.me/api/portraits/men/1.jpg",
  },
  {
    id: "avatar_male_2",
    name: "Marcus",
    gender: "male",
    thumbnail: "https://randomuser.me/api/portraits/men/2.jpg",
  },
] as const;

const fallbackGuestAvatars: AvatarOption[] = [
  {
    id: "avatar_female_1",
    name: "Sarah",
    gender: "female",
    thumbnail: "https://randomuser.me/api/portraits/women/1.jpg",
  },
  {
    id: "avatar_female_2",
    name: "Emma",
    gender: "female",
    thumbnail: "https://randomuser.me/api/portraits/women/2.jpg",
  },
] as const;

function normalizeMode(mode: string | undefined): SessionMode {
  return mode === "live_guest" ? "live_guest" : "voice_chat";
}

function normalizeTurn(turn: unknown): SessionTurn | null {
  if (!turn || typeof turn !== "object") {
    return null;
  }

  const data = turn as Record<string, unknown>;
  const role = String(data.role ?? "").trim().toLowerCase();
  const content = typeof data.content === "string" ? data.content : "";
  const audioUrl = typeof data.audio_url === "string" ? data.audio_url : "";

  if (role !== "host" && role !== "ai" && role !== "user") {
    return null;
  }

  return {
    role,
    content,
    audio_url: audioUrl,
  } as SessionTurn;
}

function normalizeSession(payload: unknown, fallbackId: string): Session | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const data = payload as Record<string, unknown>;
  const id = typeof data.id === "string" && data.id.trim() ? data.id : fallbackId;
  const topic = typeof data.topic === "string" && data.topic.trim() ? data.topic : `Session ${fallbackId}`;
  const mode = normalizeMode(typeof data.mode === "string" ? data.mode : undefined);
  const status = typeof data.status === "string" && data.status.trim() ? data.status : "active";
  const finalAudioUrl = typeof data.final_audio_url === "string" ? data.final_audio_url : "";
  const turns = Array.isArray(data.turns)
    ? data.turns.map(normalizeTurn).filter((turn): turn is SessionTurn => turn !== null)
    : [];

  return {
    id,
    topic,
    mode,
    status,
    turns,
    final_audio_url: finalAudioUrl,
    episode_id: typeof data.episode_id === "string" ? data.episode_id : "",
  };
}

function normalizeVideoStatus(status: string | undefined): VideoGenerationStatus {
  if (status === "video_generating") {
    return "generating";
  }
  if (status === "video_done") {
    return "done";
  }
  if (status === "video_error") {
    return "error";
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

function normalizeAvatars(payload: unknown): AvatarOption[] {
  if (!Array.isArray(payload)) {
    return [];
  }

  const avatars: AvatarOption[] = [];
  for (const item of payload) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const data = item as Record<string, unknown>;
    if (typeof data.id !== "string" || !data.id.trim()) {
      continue;
    }

    avatars.push({
      id: data.id,
      name: typeof data.name === "string" ? data.name : "Avatar",
      gender: typeof data.gender === "string" ? data.gender : "unknown",
      thumbnail: typeof data.thumbnail === "string" ? data.thumbnail : "",
    });
  }

  return avatars;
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

  return "Something went wrong while handling this session.";
}

function getModeLabel(mode: SessionMode): string {
  return mode === "live_guest" ? "Live Guest" : "Voice Chat";
}

function getAssistantLabel(mode: SessionMode, role: SessionTurn["role"]): string {
  if (role === "user") {
    return "You";
  }

  if (mode === "live_guest") {
    return "AI Host";
  }

  return "AI Co-host";
}

function writeString(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function mixToMono(buffer: AudioBuffer): Float32Array {
  const output = new Float32Array(buffer.length);

  for (let channelIndex = 0; channelIndex < buffer.numberOfChannels; channelIndex += 1) {
    const channelData = buffer.getChannelData(channelIndex);
    for (let sampleIndex = 0; sampleIndex < buffer.length; sampleIndex += 1) {
      output[sampleIndex] += channelData[sampleIndex] / buffer.numberOfChannels;
    }
  }

  return output;
}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }

  const browserWindow = window as BrowserWindow;
  return browserWindow.AudioContext ?? browserWindow.webkitAudioContext ?? null;
}

function getPreferredRecordingMimeType(): string {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    return "";
  }

  return MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
}

async function convertRecordedBlobToWav(blob: Blob): Promise<Blob> {
  const AudioContextConstructor = getAudioContextConstructor();
  if (!AudioContextConstructor) {
    throw new Error("This browser cannot convert recorded audio for upload.");
  }

  const audioContext = new AudioContextConstructor();

  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
    const samples = decoded.numberOfChannels > 1 ? mixToMono(decoded) : new Float32Array(decoded.getChannelData(0));
    return encodeWav(samples, decoded.sampleRate);
  } catch {
    throw new Error("Could not process the recording. Please try again.");
  } finally {
    await audioContext.close();
  }
}

function BackgroundPreview({ style }: { style: BackgroundStyle }) {
  if (style === "studio") {
    return (
      <div className="relative h-20 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-950 via-zinc-900 to-violet-950">
        <div className="absolute left-5 top-4 h-10 w-10 rounded-full bg-violet-300/20 blur-xl" />
        <div className="absolute right-5 top-4 h-10 w-14 rounded-[1.1rem] border border-cyan-300/20 bg-cyan-300/10" />
        <div className="absolute inset-x-5 bottom-4 h-4 rounded-full bg-zinc-950/90" />
      </div>
    );
  }

  if (style === "nature") {
    return (
      <div className="relative h-20 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-sky-400/40 via-cyan-400/15 to-emerald-500/20">
        <div className="absolute right-5 top-4 h-6 w-6 rounded-full bg-amber-200/80 blur-[1px]" />
        <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-r from-emerald-900 via-emerald-700/80 to-slate-900" />
        <div className="absolute bottom-3 left-5 h-8 w-16 rounded-full bg-emerald-300/15 blur-sm" />
      </div>
    );
  }

  if (style === "abstract") {
    return (
      <div className="relative h-20 overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(168,85,247,0.35),_transparent_34%),linear-gradient(135deg,rgba(9,9,11,1),rgba(39,39,42,1),rgba(88,28,135,0.92))]">
        <div className="absolute -left-2 top-5 h-8 w-20 rotate-[-12deg] rounded-full border border-fuchsia-300/30 bg-fuchsia-400/10" />
        <div className="absolute right-4 top-3 h-10 w-10 rounded-2xl bg-cyan-300/15 backdrop-blur-sm" />
        <div className="absolute bottom-3 left-8 h-6 w-16 skew-x-[-18deg] rounded-xl bg-violet-300/20" />
      </div>
    );
  }

  return (
    <div className="relative h-20 overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(196,181,253,0.25),_transparent_30%),linear-gradient(145deg,rgba(9,9,11,1),rgba(39,39,42,0.96),rgba(67,56,202,0.82))]">
      <div className="absolute left-4 top-4 h-10 w-14 rounded-[1.1rem] border border-violet-200/20 bg-violet-200/10" />
      <div className="absolute right-4 top-4 h-8 w-8 rounded-full bg-cyan-300/20 blur-md" />
      <div className="absolute inset-x-5 bottom-4 h-4 rounded-full bg-zinc-950/90" />
    </div>
  );
}

function SessionAvatarPickerCard({
  title,
  avatarType,
  onAvatarTypeChange,
  avatars,
  selectedPresetId,
  onPresetSelect,
  uploadedImageUrl,
  uploadedFileName,
  isUploading,
  onUpload,
}: SessionAvatarPickerCardProps) {
  return (
    <div className="studio-panel p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <div className="inline-flex rounded-2xl border border-white/10 bg-slate-950/75 p-1 shadow-inner shadow-black/30">
          <button
            type="button"
            onClick={() => onAvatarTypeChange("preset")}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
              avatarType === "preset" ? "bg-violet-600 text-white shadow-lg shadow-violet-950/20" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            Preset grid
          </button>
          <button
            type="button"
            onClick={() => onAvatarTypeChange("upload")}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
              avatarType === "upload" ? "bg-violet-600 text-white shadow-lg shadow-violet-950/20" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            Upload Photo
          </button>
        </div>
      </div>

      {avatarType === "preset" ? (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {avatars.map((avatar) => {
            const selected = selectedPresetId === avatar.id;
            return (
              <button
                key={avatar.id}
                type="button"
                onClick={() => onPresetSelect(avatar.id)}
                className={`overflow-hidden rounded-2xl border text-left transition ${
                  selected
                    ? "border-violet-300 bg-violet-500/12 shadow-lg shadow-violet-950/25"
                    : "border-white/10 bg-white/[0.045] hover:-translate-y-0.5 hover:border-violet-500/30 hover:bg-white/[0.07]"
                }`}
              >
                <img src={avatar.thumbnail} alt={avatar.name} className="h-24 w-full object-cover" />
                <div className="p-3">
                  <p className="font-semibold text-white">{avatar.name}</p>
                  <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">{avatar.gender}</p>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="mt-5 rounded-2xl border border-dashed border-violet-300/25 bg-white/[0.045] p-4">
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
    </div>
  );
}

export default function SessionPage({ params }: SessionPageProps) {
  const { id: sessionId } = React.use(params as any) as { id: string };
  const threadRef = useRef<HTMLDivElement | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const videoProgressRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [inputMode, setInputMode] = useState<InputMode>("voice");
  const [textInput, setTextInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [finalDurationEstimate, setFinalDurationEstimate] = useState<number | null>(null);
  const [avatars, setAvatars] = useState<AvatarOption[]>([]);
  const [isLoadingAvatars, setIsLoadingAvatars] = useState(false);
  const [avatarErrorMessage, setAvatarErrorMessage] = useState<string | null>(null);
  const [hostAvatarType, setHostAvatarType] = useState<AvatarSource>("preset");
  const [guestAvatarType, setGuestAvatarType] = useState<AvatarSource>("preset");
  const [hostPresetId, setHostPresetId] = useState("");
  const [guestPresetId, setGuestPresetId] = useState("");
  const [hostUploadedImageUrl, setHostUploadedImageUrl] = useState("");
  const [guestUploadedImageUrl, setGuestUploadedImageUrl] = useState("");
  const [hostUploadedFileName, setHostUploadedFileName] = useState("");
  const [guestUploadedFileName, setGuestUploadedFileName] = useState("");
  const [isUploadingHostAvatar, setIsUploadingHostAvatar] = useState(false);
  const [isUploadingGuestAvatar, setIsUploadingGuestAvatar] = useState(false);
  const [backgroundStyle, setBackgroundStyle] = useState<BackgroundStyle>("auto");
  const [videoStatus, setVideoStatus] = useState<VideoGenerationStatus>("idle");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoErrorMessage, setVideoErrorMessage] = useState<string | null>(null);
  const [videoProgressStage, setVideoProgressStage] = useState<string>(videoProgressStages[0]);
  const [videoProgressPercent, setVideoProgressPercent] = useState(0);
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);

  const fetchSessionData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsLoading(true);
      }

      try {
        const response = (await getSession(sessionId)) as SessionResponsePayload;
        const nextSession = normalizeSession(response, sessionId);
        if (!nextSession) {
          throw new Error(getErrorMessage(response));
        }

        setSession(nextSession);
        setErrorMessage(null);
      } catch (error) {
        setErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Could not load this session right now."
        );
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [sessionId]
  );

  const hostAvatarOptions = useMemo(() => {
    const maleAvatars = avatars.filter((avatar) => avatar.gender.toLowerCase() === "male");
    return maleAvatars.length ? maleAvatars : [...fallbackHostAvatars];
  }, [avatars]);

  const guestAvatarOptions = useMemo(() => {
    const femaleAvatars = avatars.filter((avatar) => avatar.gender.toLowerCase() === "female");
    return femaleAvatars.length ? femaleAvatars : [...fallbackGuestAvatars];
  }, [avatars]);

  const selectedHostAvatarValue = hostAvatarType === "preset" ? hostPresetId : hostUploadedImageUrl;
  const selectedGuestAvatarValue = guestAvatarType === "preset" ? guestPresetId : guestUploadedImageUrl;
  const isUploadingAvatar = isUploadingHostAvatar || isUploadingGuestAvatar;
  const activeBackground = useMemo(
    () => backgroundOptions.find((option) => option.id === backgroundStyle) ?? backgroundOptions[0],
    [backgroundStyle]
  );

  const stopVideoProgress = useCallback(() => {
    if (videoProgressRef.current) {
      clearInterval(videoProgressRef.current);
      videoProgressRef.current = null;
    }
  }, []);

  const fetchAvatarOptions = useCallback(async () => {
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

  const fetchExistingVideo = useCallback(async (episodeId: string, silent = false) => {
    try {
      const response = (await getVideoStatus(episodeId)) as VideoResponse;
      const nextVideoUrl = typeof response.video_url === "string" ? response.video_url : "";
      const nextStatus = normalizeVideoStatus(response.status);

      if (nextVideoUrl) {
        setVideoUrl(nextVideoUrl);
      }

      if (nextStatus !== "idle") {
        setVideoStatus(nextStatus);
      }

      if (nextStatus === "done" || nextStatus === "error") {
        setVideoProgressPercent(nextStatus === "done" ? 100 : 0);
        setVideoProgressStage(nextStatus === "done" ? "complete" : "error");
        setIsGeneratingVideo(false);
        stopVideoProgress();
      }
    } catch (error) {
      if (!silent) {
        setVideoErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Could not load the generated video right now."
        );
      }
    }
  }, [stopVideoProgress]);

  const fetchVideoProgressState = useCallback(async (episodeId: string, silent = false) => {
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
  }, []);

  function cleanupRecordingResources() {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    recordedChunksRef.current = [];
  }

  useEffect(() => {
    void fetchSessionData();
    void fetchAvatarOptions();

    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }

      cleanupRecordingResources();
      stopVideoProgress();

      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
      }
    };
  }, [fetchAvatarOptions, fetchSessionData, stopVideoProgress]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [session?.turns.length, session?.final_audio_url]);

  useEffect(() => {
    if (!hostPresetId && hostAvatarOptions[0]) {
      setHostPresetId(hostAvatarOptions[0].id);
    }

    if (!guestPresetId && guestAvatarOptions[0]) {
      setGuestPresetId(guestAvatarOptions[0].id);
    }
  }, [guestAvatarOptions, guestPresetId, hostAvatarOptions, hostPresetId]);

  useEffect(() => {
    if (session?.episode_id) {
      void fetchExistingVideo(session.episode_id, true);
    }
  }, [fetchExistingVideo, session?.episode_id]);

  useEffect(() => {
    if (videoStatus === "generating" && session?.episode_id && !videoProgressRef.current) {
      void fetchExistingVideo(session.episode_id, true);
      void fetchVideoProgressState(session.episode_id, true);
      videoProgressRef.current = setInterval(() => {
        void fetchExistingVideo(session.episode_id as string, true);
        void fetchVideoProgressState(session.episode_id as string, true);
      }, 5000);
    }

    if (videoStatus !== "generating") {
      stopVideoProgress();
    }
  }, [fetchExistingVideo, fetchVideoProgressState, session?.episode_id, stopVideoProgress, videoStatus]);

  const turnCount = session?.turns.length ?? 0;
  const modeLabel = getModeLabel(session?.mode ?? "voice_chat");
  const isEnded = session?.status === "ended";

  function playAudio(url: string) {
    if (!url) {
      return;
    }

    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
    }

    const audio = new Audio(url);
    currentAudioRef.current = audio;
    void audio.play().catch(() => {
      setErrorMessage("Audio playback was blocked by the browser. Use the play button again to retry.");
    });
  }

  async function startRecording() {
    setErrorMessage(null);

    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMessage("This browser does not support microphone recording for voice mode.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getPreferredRecordingMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.start();
      streamRef.current = stream;
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Microphone access was denied or unavailable."
      );
      cleanupRecordingResources();
    }
  }

  async function stopMediaRecorder(recorder: MediaRecorder): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const handleStop = () => {
        cleanup();
        resolve(new Blob(recordedChunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      };

      const handleError = () => {
        cleanup();
        reject(new Error("Microphone recording failed."));
      };

      const cleanup = () => {
        recorder.removeEventListener("stop", handleStop);
        recorder.removeEventListener("error", handleError);
      };

      recorder.addEventListener("stop", handleStop);
      recorder.addEventListener("error", handleError);

      try {
        if (recorder.state === "inactive") {
          handleStop();
          return;
        }

        recorder.requestData();
        recorder.stop();
      } catch (error) {
        cleanup();
        reject(
          error instanceof Error ? error : new Error("Could not stop microphone recording.")
        );
      }
    });
  }

  async function stopRecordingAndSend() {
    setIsRecording(false);
    setIsProcessing(true);

    const recorder = mediaRecorderRef.current;

    try {
      if (!recorder) {
        throw new Error("Recording is not available right now.");
      }

      const recordedBlob = await stopMediaRecorder(recorder);
      cleanupRecordingResources();

      if (!recordedBlob.size) {
        throw new Error("No audio was captured. Please try recording again.");
      }

      const mimeType = recordedBlob.type || recorder.mimeType || getPreferredRecordingMimeType();
      const extension = mimeType.includes("webm") ? "webm" : "mp4";
      const audioFile = new File([recordedBlob], `recording.${extension}`, {
        type: mimeType || `audio/${extension}`,
      });
      const response = (await respondToSession(sessionId, audioFile)) as SessionRespondResponse;

      if (!response?.ai_text || !response.ai_audio_url) {
        throw new Error(getErrorMessage(response));
      }

      await fetchSessionData(true);
      playAudio(response.ai_audio_url);
    } catch (error) {
      cleanupRecordingResources();
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not send your recording right now."
      );
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleRecordButton() {
    if (isProcessing || isEnding || isEnded) {
      return;
    }

    if (isRecording) {
      await stopRecordingAndSend();
      return;
    }

    await startRecording();
  }

  async function handleTextSubmit() {
    if (!textInput.trim() || isProcessing || isEnding || isEnded) {
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);

    try {
      const response = (await respondToSessionText(sessionId, textInput.trim())) as SessionRespondResponse;
      if (!response?.ai_text || !response.ai_audio_url) {
        throw new Error(getErrorMessage(response));
      }

      setTextInput("");
      await fetchSessionData(true);
      playAudio(response.ai_audio_url);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not send your response right now."
      );
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleEndSession() {
    if (isEnding || isProcessing || !session || isEnded) {
      return;
    }

    setErrorMessage(null);
    setIsEnding(true);

    try {
      const response = (await endSession(sessionId)) as SessionEndResponse;
      if (!response?.final_audio_url) {
        throw new Error(getErrorMessage(response));
      }

      setFinalDurationEstimate(typeof response.duration_estimate === "number" ? response.duration_estimate : null);
      setSession((current) =>
        current
          ? {
              ...current,
              status: "ended",
              final_audio_url: response.final_audio_url ?? current.final_audio_url,
              episode_id: response.episode_id ?? current.episode_id,
            }
          : current
      );
      await fetchSessionData(true);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not end the session right now."
      );
    } finally {
      setIsEnding(false);
    }
  }

  async function handleAvatarUpload(role: "host" | "guest", event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setAvatarErrorMessage(null);
    setVideoErrorMessage(null);

    if (role === "host") {
      setIsUploadingHostAvatar(true);
    } else {
      setIsUploadingGuestAvatar(true);
    }

    try {
      const response = await uploadAvatar(file);
      if (!response?.image_url) {
        throw new Error("Avatar upload did not return an image URL.");
      }

      if (role === "host") {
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
      if (role === "host") {
        setIsUploadingHostAvatar(false);
      } else {
        setIsUploadingGuestAvatar(false);
      }
    }
  }

  async function handleCreateVideo() {
    if (!session?.episode_id) {
      setVideoErrorMessage("This session is still missing an episode link for video generation.");
      return;
    }

    if (!selectedHostAvatarValue || !selectedGuestAvatarValue) {
      setVideoErrorMessage("Please choose or upload both HOST and GUEST avatars before generating video.");
      return;
    }

    setVideoErrorMessage(null);
    setAvatarErrorMessage(null);
    setVideoStatus("generating");
    setVideoProgressStage(videoProgressStages[0]);
    setVideoProgressPercent(0);
    setIsGeneratingVideo(true);
    stopVideoProgress();
    void fetchVideoProgressState(session.episode_id, true);

    try {
      const payload: CreateVideoInput = {
        episode_id: session.episode_id,
        background_style: backgroundStyle,
        host_avatar_type: hostAvatarType,
        host_avatar_value: selectedHostAvatarValue,
        guest_avatar_type: guestAvatarType,
        guest_avatar_value: selectedGuestAvatarValue,
        host_engine: "gtts",
        host_voice: "com",
        guest_engine: "gtts",
        guest_voice: "co.uk",
      };

      const response = await createVideo(payload);
      if (!response?.video_url) {
        throw new Error(getErrorMessage(response));
      }

      setVideoUrl(response.video_url);
      setVideoStatus("done");
      setVideoProgressStage("complete");
      setVideoProgressPercent(100);
      setIsGeneratingVideo(false);
      stopVideoProgress();
      await fetchExistingVideo(session.episode_id, true);
    } catch (error) {
      setVideoStatus("error");
      setVideoProgressStage("error");
      setVideoProgressPercent(0);
      setVideoErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not generate the video podcast right now."
      );
      setIsGeneratingVideo(false);
      stopVideoProgress();
    }
  }

  if (isLoading && !session) {
    return (
      <main className="cinematic-page">
        <div className="mx-auto flex min-h-[calc(100vh-6rem)] max-w-3xl items-center justify-center">
          <div className="premium-loader flex items-center gap-3 text-zinc-200">
            <span className="status-pulse" aria-hidden="true" />
            <span>Loading conversation...</span>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="cinematic-page px-4 py-6 sm:px-6 lg:px-8">
      <div className="cinematic-wide flex min-h-[calc(100vh-3rem)] max-w-6xl flex-col gap-4">
        <div>
          <Link
            href="/dashboard"
            className="premium-button-secondary px-4 py-2.5 text-sm"
          >
            <span aria-hidden="true">?</span>
            <span>Back to Dashboard</span>
          </Link>
        </div>

        <section className="premium-hero px-5 py-5 sm:px-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-violet-300/80">Live Session</p>
              <h1 className="mt-2 text-2xl font-bold text-white sm:text-3xl">
                {session?.topic || `Session ${sessionId}`}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="premium-chip border-violet-300/25 bg-violet-500/10 text-violet-100">
                {modeLabel}
              </span>
              <span className="premium-chip px-3 py-1.5 text-sm normal-case tracking-normal text-zinc-300">
                {turnCount} turns
              </span>
              <button
                type="button"
                onClick={handleEndSession}
                disabled={isEnding || isProcessing || isEnded}
                className="premium-button px-4 py-2.5 text-sm"
              >
                {isEnding ? "Ending..." : "End Session"}
              </button>
            </div>
          </div>
        </section>

        {errorMessage ? (
          <div className="premium-panel border-rose-300/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
            {errorMessage}
          </div>
        ) : null}

        <section className="studio-console flex min-h-0 flex-1 flex-col overflow-hidden">
          <div ref={threadRef} className="max-h-[52vh] flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
            {session?.turns.length ? (
              session.turns.map((turn, index) => {
                const isUser = turn.role === "user";

                return (
                  <div
                    key={`${turn.role}-${index}`}
                    className={`flex ${isUser ? "justify-end" : "justify-start"} transition-all duration-300`}
                  >
                    <div
                      className={`max-w-[85%] rounded-3xl px-4 py-3 shadow-lg ${
                        isUser
                          ? "rounded-br-md border border-white/10 bg-white/[0.07] text-zinc-100"
                          : "rounded-bl-md border border-violet-300/20 bg-violet-500/18 text-violet-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${isUser ? "text-zinc-400" : "text-violet-200/80"}`}>
                          {getAssistantLabel(session?.mode ?? "voice_chat", turn.role)}
                        </p>
                        {!isUser && turn.audio_url ? (
                          <button
                            type="button"
                            onClick={() => playAudio(turn.audio_url)}
                            className="rounded-full border border-violet-300/20 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/20"
                          >
                            Play
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 sm:text-base">{turn.content}</p>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="flex h-full items-center justify-center text-center text-zinc-500">
                Waiting for the conversation to begin...
              </div>
            )}
          </div>

          <div className="border-t border-white/10 bg-slate-950/80 px-4 py-5 sm:px-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-2xl border border-white/10 bg-slate-950/75 p-1 shadow-inner shadow-black/30">
                <button
                  type="button"
                  disabled={isProcessing || isRecording || isEnded}
                  onClick={() => setInputMode("voice")}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    inputMode === "voice"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-zinc-100"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  Voice
                </button>
                <button
                  type="button"
                  disabled={isProcessing || isRecording || isEnded}
                  onClick={() => setInputMode("text")}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    inputMode === "text"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-zinc-100"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  Text
                </button>
              </div>

              {isProcessing ? (
                <div className="flex items-center gap-2 text-sm text-zinc-300">
                  <span className="status-pulse" aria-hidden="true" />
                  <span>AI is thinking...</span>
                </div>
              ) : isRecording ? (
                <p className="text-sm font-medium text-rose-300">Recording... tap to stop</p>
              ) : null}
            </div>

            {inputMode === "voice" ? (
              <div className="flex flex-col items-center gap-4">
                <button
                  type="button"
                  onClick={handleRecordButton}
                  disabled={isProcessing || isEnding || isEnded}
                  className={`flex h-24 w-24 items-center justify-center rounded-full border-4 text-2xl font-bold text-white shadow-2xl transition ${
                    isRecording
                      ? "border-rose-300 bg-rose-500 shadow-[0_0_40px_rgba(244,63,94,0.35)]"
                      : "border-violet-300/25 bg-violet-600 shadow-violet-950/35 hover:-translate-y-1 hover:bg-violet-500"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {isRecording ? "\u25A0" : "\u25CF"}
                </button>
                <p className="text-center text-sm text-zinc-400">
                  {isRecording
                    ? "Recording... tap to stop"
                    : "Tap the record button to answer with your voice."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <textarea
                  value={textInput}
                  onChange={(event) => setTextInput(event.target.value)}
                  placeholder="Type your response here..."
                  disabled={isProcessing || isEnding || isEnded}
                  rows={4}
                  className="premium-input w-full text-sm disabled:cursor-not-allowed disabled:opacity-60"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleTextSubmit}
                    disabled={!textInput.trim() || isProcessing || isEnding || isEnded}
                    className="premium-button px-5 py-3 text-sm"
                  >
                    Send Response
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {session?.final_audio_url ? (
          <section className="studio-console p-6">
            <p className="text-sm uppercase tracking-[0.2em] text-violet-300/80">🎬 Turn into Video Podcast</p>
            <h2 className="mt-3 text-2xl font-bold text-white">Your conversation has been saved as audio ✅</h2>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-300">
              Want to add avatars and make it a video?
            </p>
            <audio controls src={session.final_audio_url} className="mt-5 w-full rounded-2xl border border-white/10 bg-slate-950/80 p-3">
              Your browser does not support the audio element.
            </audio>
            {finalDurationEstimate !== null ? (
              <p className="mt-3 text-sm text-zinc-400">Estimated duration: {finalDurationEstimate} seconds</p>
            ) : null}

            {isLoadingAvatars ? (
              <div className="premium-loader mt-5 flex items-center gap-3 px-4 py-3 text-zinc-300">
                <span className="status-pulse" aria-hidden="true" />
                <span>Loading preset avatars...</span>
              </div>
            ) : (
              <div className="mt-6 grid gap-5 xl:grid-cols-2">
                <SessionAvatarPickerCard
                  title="HOST Avatar"
                  avatarType={hostAvatarType}
                  onAvatarTypeChange={setHostAvatarType}
                  avatars={hostAvatarOptions}
                  selectedPresetId={hostPresetId}
                  onPresetSelect={setHostPresetId}
                  uploadedImageUrl={hostUploadedImageUrl}
                  uploadedFileName={hostUploadedFileName}
                  isUploading={isUploadingHostAvatar}
                  onUpload={(event) => void handleAvatarUpload("host", event)}
                />
                <SessionAvatarPickerCard
                  title="GUEST Avatar"
                  avatarType={guestAvatarType}
                  onAvatarTypeChange={setGuestAvatarType}
                  avatars={guestAvatarOptions}
                  selectedPresetId={guestPresetId}
                  onPresetSelect={setGuestPresetId}
                  uploadedImageUrl={guestUploadedImageUrl}
                  uploadedFileName={guestUploadedFileName}
                  isUploading={isUploadingGuestAvatar}
                  onUpload={(event) => void handleAvatarUpload("guest", event)}
                />
              </div>
            )}

            <div className="studio-panel mt-6 p-5">
              <p className="text-sm font-semibold uppercase tracking-[0.22em] text-violet-300/80">Background</p>
              <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {backgroundOptions.map((option) => {
                  const selected = backgroundStyle === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setBackgroundStyle(option.id)}
                      className={`rounded-3xl border p-3 text-left transition ${
                        selected
                          ? "border-violet-300 bg-violet-500/12 shadow-[0_16px_40px_rgba(76,29,149,0.28)]"
                          : "border-white/10 bg-white/[0.045] hover:border-violet-500/30 hover:bg-white/[0.07]"
                      }`}
                    >
                      <BackgroundPreview style={option.id} />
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
                  );
                })}
              </div>
              <p className="mt-4 text-sm text-zinc-400">
                AI will build a {activeBackground.label.toLowerCase()} backdrop around{" "}
                <span className="font-semibold text-zinc-100">"{session.topic}"</span>.
              </p>
            </div>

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
                disabled={!session.episode_id || isLoadingAvatars || isUploadingAvatar || isGeneratingVideo}
                className="premium-button px-5 py-3 text-sm"
              >
                {isGeneratingVideo ? (
                  <span className="status-pulse" aria-hidden="true" />
                ) : null}
                <span>{isGeneratingVideo ? "Generating Video..." : "\uD83C\uDFAC Generate Video Podcast"}</span>
              </button>

              {(isGeneratingVideo || videoStatus === "generating") ? (
                <div className="premium-panel min-w-[260px] border-violet-300/20 bg-violet-500/10 px-4 py-3 text-sm font-medium text-violet-100">
                  <div className="flex items-center justify-between gap-4">
                    <span>{videoProgressStage}</span>
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-200/90">
                      {videoProgressPercent}%
                    </span>
                  </div>
                  <div className="progress-track mt-3 h-2.5">
                    <div
                      className="progress-fill"
                      style={{ width: `${videoProgressPercent}%` }}
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {videoUrl ? (
              <div className="media-frame mt-8 border-emerald-300/20 bg-emerald-500/5 p-5">
                <p className="text-sm uppercase tracking-[0.2em] text-emerald-300/80">Video Ready</p>
                <h3 className="mt-3 text-2xl font-bold text-white">Your video podcast is ready!</h3>
                <p className="mt-3 text-sm leading-6 text-zinc-300">
                  The final render includes a themed background, HOST on the left, and GUEST on the right.
                </p>
                <video controls width="100%" className="mt-5 w-full rounded-3xl border border-white/10 bg-slate-950/80">
                  <source src={videoUrl} type="video/mp4" />
                </video>
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/dashboard"
                className="premium-button-secondary px-5 py-3 text-sm"
              >
                {"\uD83C\uDFE0"} Back to Dashboard
              </Link>


            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}





