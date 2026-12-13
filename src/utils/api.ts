import {
  BoardLayout,
  BoardTheme,
  CanvasBackground,
  TeacherDeck,
  TeacherProfile,
  UnlockedSession,
} from '../types';

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchTeachers(): Promise<TeacherProfile[]> {
  const data = await apiFetch<{ teachers: TeacherProfile[] }>('/api/teachers');
  return data.teachers;
}

export async function loginTeacher(
  teacherId: string,
  passcode: string
): Promise<{ token: string; teacher: TeacherProfile; decks: TeacherDeck[] }> {
  return apiFetch('/api/teachers/login', {
    method: 'POST',
    body: JSON.stringify({ teacherId, passcode }),
  });
}

export async function registerTeacher(payload: {
  name: string;
  subject: string;
  passcode: string;
  accentColor: string;
  boardTheme: BoardTheme;
  defaultLayout: BoardLayout;
  canvasBg: CanvasBackground;
  greeting: string;
}): Promise<{ token: string; teacher: TeacherProfile; decks: TeacherDeck[] }> {
  return apiFetch('/api/teachers/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateTeacherProfile(
  token: string,
  patch: Partial<TeacherProfile>
): Promise<{ teacher: TeacherProfile }> {
  return apiFetch('/api/teachers/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(patch),
  });
}

export async function saveTeacherDeck(
  token: string,
  deck: TeacherDeck
): Promise<{ deck: TeacherDeck; decks: TeacherDeck[] }> {
  return apiFetch('/api/decks/save', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ deck }),
  });
}

export async function deleteTeacherDeck(
  token: string,
  deckId: string
): Promise<{ decks: TeacherDeck[] }> {
  return apiFetch(`/api/decks/${encodeURIComponent(deckId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function generateUnlockCode(
  token: string,
  deckId: string
): Promise<{ code: string; expiresAt: number; ttlSeconds: number; deckTitle: string }> {
  return apiFetch('/api/unlock/generate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ deckId }),
  });
}

export async function verifyUnlockCode(code: string): Promise<UnlockedSession> {
  return apiFetch('/api/unlock/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export interface CloudStatus {
  ok: boolean;
  googleSheet: {
    configured: boolean;
    sheetId: string | null;
    lastSyncOk: boolean | null;
    lastSyncAt: string | null;
    lastSyncError: string | null;
    lastRestoreAt: string | null;
  };
  photoStorage: {
    provider: 'cloudinary' | 'local';
    configured: boolean;
    cloudName: string | null;
    folder: string;
  };
}

export async function fetchCloudStatus(): Promise<CloudStatus> {
  return apiFetch<CloudStatus>('/api/cloud/status');
}

export async function triggerManualSync(): Promise<CloudStatus> {
  return apiFetch<CloudStatus>('/api/cloud/sync-now', { method: 'POST' });
}
