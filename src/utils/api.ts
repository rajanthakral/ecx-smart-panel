import {
  BoardLayout,
  BoardTheme,
  CanvasBackground,
  CloudPhotoItem,
  RemoteCommandType,
  RemotePanelState,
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
): Promise<{
  token: string;
  teacher: TeacherProfile;
  decks: TeacherDeck[];
  remote?: RemotePanelState | null;
}> {
  return apiFetch('/api/teachers/login', {
    method: 'POST',
    body: JSON.stringify({ teacherId, passcode }),
  });
}

export async function changeMyPasscode(
  token: string,
  oldPasscode: string,
  newPasscode: string
): Promise<{ ok: boolean }> {
  return apiFetch('/api/teachers/change-passcode', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ oldPasscode, newPasscode }),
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

export async function adminAddTeacher(
  token: string,
  payload: {
    name: string;
    subject: string;
    passcode: string;
    accentColor: string;
    boardTheme: BoardTheme;
    defaultLayout?: BoardLayout;
    canvasBg?: CanvasBackground;
    isAdmin?: boolean;
  }
): Promise<{ teacher: TeacherProfile; teachers: TeacherProfile[] }> {
  return apiFetch('/api/admin/teachers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export async function adminRemoveTeacher(
  token: string,
  teacherId: string
): Promise<{ teachers: TeacherProfile[] }> {
  return apiFetch(`/api/admin/teachers/${encodeURIComponent(teacherId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function adminResetTeacherPasscode(
  token: string,
  teacherId: string,
  newPasscode: string
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/admin/teachers/${encodeURIComponent(teacherId)}/passcode`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ newPasscode }),
  });
}

export async function adminListPhotos(token: string): Promise<{
  items: CloudPhotoItem[];
  totalBytes: number;
  storage: CloudStatus['photoStorage'];
}> {
  return apiFetch('/api/admin/photos', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function adminDeletePhoto(
  token: string,
  payload: { url?: string; publicId?: string | null }
): Promise<{ ok: boolean }> {
  return apiFetch('/api/admin/photos/delete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export async function adminCleanupUnusedPhotos(token: string): Promise<{
  ok: boolean;
  deletedCount: number;
  items: CloudPhotoItem[];
  totalBytes: number;
  storage: CloudStatus['photoStorage'];
}> {
  return apiFetch('/api/admin/photos/cleanup-unused', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function adminDeletePhotosBatch(
  token: string,
  payload: {
    items?: Array<{ url?: string; publicId?: string | null }>;
    deleteAll?: boolean;
  }
): Promise<{
  ok: boolean;
  deletedCount: number;
  items: CloudPhotoItem[];
  totalBytes: number;
  storage: CloudStatus['photoStorage'];
}> {
  return apiFetch('/api/admin/photos/delete-batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export async function fetchMyWorkspace(token: string): Promise<{
  teacher: TeacherProfile;
  decks: TeacherDeck[];
  remote?: RemotePanelState | null;
}> {
  return apiFetch('/api/teachers/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function saveTeacherDeck(
  token: string,
  deck: TeacherDeck
): Promise<{ version?: number; deck: TeacherDeck; decks: TeacherDeck[] }> {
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

export async function pushDeckLiveToPanel(
  token: string,
  deckId: string
): Promise<{ ok: boolean; deckTitle: string }> {
  return apiFetch('/api/panel/push-live', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ deckId }),
  });
}

export async function sendRemotePanelCommand(
  token: string,
  payload: {
    action: RemoteCommandType;
    deckId?: string;
    questionIndex?: number;
  }
): Promise<{ ok: boolean; version: number; remote: RemotePanelState; deck: TeacherDeck }> {
  return apiFetch('/api/panel/remote', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export async function reportSmartPanelState(
  token: string,
  state: {
    deckId: string;
    deckTitle: string;
    questionIndex: number;
    totalQuestions: number;
    timerRunning: boolean;
    isChecked: boolean;
    panelUnlocked: boolean;
  }
): Promise<{ ok: boolean }> {
  return apiFetch('/api/panel/report-state', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(state),
  });
}

export async function pollPanelSync(
  token: string,
  deckId: string,
  since: number
): Promise<{
  changed: boolean;
  version: number;
  teacher?: TeacherProfile;
  deck?: TeacherDeck | null;
  remote?: RemotePanelState | null;
}> {
  return apiFetch(
    `/api/panel/sync?deckId=${encodeURIComponent(deckId)}&since=${since}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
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
