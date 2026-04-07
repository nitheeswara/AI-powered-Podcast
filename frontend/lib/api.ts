const API_URL = process.env.NEXT_PUBLIC_API_URL;

export type CreateEpisodeInput = {
  topic: string;
  audience: string;
  tone: string;
  duration_minutes: number;
  user_id?: string;
  force_create?: boolean;
  language_code: string;
  language_name: string;
  host_engine?: string;
  host_voice_id: string;
  guest_engine?: string;
  guest_voice_id: string;
};

export type UpdateEpisodeInput = {
  topic?: string;
  audience?: string;
  tone?: string;
  duration_minutes?: number;
};

export type SessionMode = "voice_chat" | "live_guest";

export type SessionTurn = {
  role: "host" | "ai" | "user";
  content: string;
  audio_url: string;
};

export type Session = {
  id: string;
  topic: string;
  mode: SessionMode;
  status: string;
  turns: SessionTurn[];
  final_audio_url: string;
  episode_id?: string;
  created_at?: string | null;
};

export type CreateSessionInput = {
  topic: string;
  mode: string;
};

export type AvatarOption = {
  id: string;
  name: string;
  gender: string;
  thumbnail: string;
  style?: string;
};

export type LanguageVoice = {
  id: string;
  name: string;
  gender: string;
  style?: string;
  description?: string;
};

export type LanguageOption = {
  code: string;
  name: string;
  flag: string;
  engine: string;
  voices: LanguageVoice[];
};

export type PreviewVoiceInput = {
  text: string;
  language_code: string;
  engine: string;
  voice_id: string;
};

export type GenerateEpisodeAudioInput = {
  language_code?: string;
  host_engine?: string;
  host_voice_id?: string;
  guest_engine?: string;
  guest_voice_id?: string;
};

export type ScriptTurnInput = {
  speaker: "HOST" | "GUEST";
  line: string;
};

export type VoiceSampleUploadResponse = {
  file_path?: string;
  file_url?: string;
  filePath?: string;
  fileUrl?: string;
  path?: string;
  sample_path?: string;
  filename?: string;
  success?: boolean;
};

export type VideoProgressResponse = {
  episode_id?: string;
  stage?: string;
  percent?: number;
};

export type CreateVideoInput = {
  episode_id: string;
  background_style?: string;
  host_avatar_type: string;
  host_avatar_value: string;
  guest_avatar_type: string;
  guest_avatar_value: string;
  host_engine: string;
  host_voice: string;
  guest_engine: string;
  guest_voice: string;
};

async function parseJsonResponse<T>(res: Response): Promise<T> {
  return res.json() as Promise<T>;
}

function buildAudioUploadFile(audioBlob: Blob | File): File {
  if (audioBlob instanceof File) {
    return audioBlob;
  }

  const lowerType = audioBlob.type.toLowerCase();
  const extension = lowerType.includes("webm") ? "webm" : lowerType.includes("mp4") ? "mp4" : lowerType.includes("wav") ? "wav" : "mp3";
  const mimeType = audioBlob.type || `audio/${extension}`;

  return new File([audioBlob], `recording.${extension}`, { type: mimeType });
}

export async function createEpisode(data: CreateEpisodeInput) {
  const res = await fetch(`${API_URL}/episodes/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return parseJsonResponse(res);
}

export async function generateEpisode(id: string) {
  const res = await fetch(`${API_URL}/episodes/${id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });

  return parseJsonResponse(res);
}

export async function generateEpisodeScript(id: string) {
  const res = await fetch(`${API_URL}/episodes/${id}/generate-script`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });

  return parseJsonResponse(res);
}

export async function getEpisodeStatus(id: string) {
  const res = await fetch(`${API_URL}/episodes/${id}/status`);
  return parseJsonResponse(res);
}

export async function generateEpisodeAudio(id: string, data: GenerateEpisodeAudioInput) {
  const res = await fetch(`${API_URL}/episodes/${id}/generate-audio`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return parseJsonResponse(res);
}

export async function listEpisodes() {
  const res = await fetch(`${API_URL}/episodes`);
  return parseJsonResponse(res);
}

export async function deleteEpisode(id: string) {
  const res = await fetch(`${API_URL}/episodes/${id}`, {
    method: "DELETE",
  });

  return parseJsonResponse<{ success?: boolean; id?: string }>(res);
}

export async function updateEpisode(id: string, data: UpdateEpisodeInput) {
  const res = await fetch(`${API_URL}/episodes/${id}/update`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return parseJsonResponse(res);
}

export async function updateEpisodeScript(id: string, script_json: ScriptTurnInput[]) {
  const res = await fetch(`${API_URL}/episodes/${id}/update-script`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ script_json }),
  });

  return parseJsonResponse(res);
}

export async function getLanguages() {
  const res = await fetch(`${API_URL}/episodes/languages`);
  return parseJsonResponse<LanguageOption[]>(res);
}

export async function getVoicesForLanguage(code: string) {
  const res = await fetch(`${API_URL}/episodes/languages/${code}/voices`);
  return parseJsonResponse<LanguageVoice[]>(res);
}

export async function previewVoice(data: PreviewVoiceInput) {
  const res = await fetch(`${API_URL}/episodes/preview-voice`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return parseJsonResponse<{ preview_url?: string }>(res);
}

export async function createSession(data: CreateSessionInput) {
  const res = await fetch(`${API_URL}/sessions/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return parseJsonResponse(res);
}

export async function respondWithAudio(sessionId: string, audioBlob: Blob | File) {
  const formData = new FormData();
  const file = buildAudioUploadFile(audioBlob);
  formData.append("audio_file", file, file.name);

  const res = await fetch(`${API_URL}/sessions/${sessionId}/respond`, {
    method: "POST",
    body: formData,
  });

  return parseJsonResponse(res);
}

export async function respondWithText(sessionId: string, userText: string) {
  const res = await fetch(`${API_URL}/sessions/${sessionId}/respond-text`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_text: userText }),
  });

  return parseJsonResponse(res);
}

export async function endSession(sessionId: string) {
  const res = await fetch(`${API_URL}/sessions/${sessionId}/end`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });

  return parseJsonResponse(res);
}

export async function getSession(sessionId: string) {
  const res = await fetch(`${API_URL}/sessions/${sessionId}`);
  return parseJsonResponse(res);
}

export async function listSessions() {
  const res = await fetch(`${API_URL}/sessions`);
  return parseJsonResponse(res);
}

export async function getAvatars() {
  const res = await fetch(`${API_URL}/videos/avatars`);
  return parseJsonResponse<AvatarOption[]>(res);
}

export async function uploadAvatar(file: File) {
  const formData = new FormData();
  formData.append("image_file", file);

  const res = await fetch(`${API_URL}/videos/upload-avatar`, {
    method: "POST",
    body: formData,
  });

  return parseJsonResponse<{ image_url?: string }>(res);
}

export async function uploadVoiceSample(audioBlob: Blob | File) {
  const formData = new FormData();
  const file = buildAudioUploadFile(audioBlob);
  formData.append("audio_file", file, file.name);

  const res = await fetch(`${API_URL}/videos/upload-voice-sample`, {
    method: "POST",
    body: formData,
  });

  return parseJsonResponse<VoiceSampleUploadResponse>(res);
}

export async function createVideo(data: CreateVideoInput) {
  const res = await fetch(`${API_URL}/videos/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return parseJsonResponse<{ video_url?: string; episode_id?: string }>(res);
}

export async function getVideoStatus(episodeId: string) {
  const res = await fetch(`${API_URL}/videos/${episodeId}/status`);
  return parseJsonResponse<{ episode_id?: string; status?: string; video_url?: string }>(res);
}

export async function getVideoProgress(episodeId: string) {
  const res = await fetch(`${API_URL}/videos/${episodeId}/progress`);
  return parseJsonResponse<VideoProgressResponse>(res);
}

export async function respondToSession(id: string, audioFile: Blob | File) {
  return respondWithAudio(id, audioFile);
}

export async function respondToSessionText(id: string, userText: string) {
  return respondWithText(id, userText);
}
