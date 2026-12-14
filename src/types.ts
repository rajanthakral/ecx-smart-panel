export interface Question {
  id: string;
  title: string;
  subject: string;
  prompt: string;
  imageDataUrl?: string;
  solutionImageDataUrl?: string;
  correctAnswer: string;
  hint: string;
  explanation: string;
  timerSeconds: number;
  points: number;
}

export type BoardLayout = 'split' | 'annotate' | 'question' | 'whiteboard';
export type BoardTheme = 'dark' | 'light';
export type CanvasBackground = 'blank' | 'grid' | 'dots' | 'ruled';

export interface SessionSettings {
  boardTheme: BoardTheme;
  layout: BoardLayout;
  canvasBg: CanvasBackground;
  autoStartTimerOnNext: boolean;
  lockOnTimeUp: boolean;
  pressureTickSound: boolean;
  soundEffects: boolean;
  clearBoardOnNext: boolean;
}

export interface QuestionAttempt {
  selectedAnswer: string;
  status: 'unanswered' | 'checked';
  isCorrect: boolean | null;
  timeUsedSeconds: number;
  awardedPoints: number;
  hintRevealed: boolean;
}

export interface DeckExport {
  version: number;
  deckTitle: string;
  questions: Question[];
  settings?: Partial<SessionSettings>;
}

export interface TeacherProfile {
  id: string;
  name: string;
  subject: string;
  isAdmin?: boolean;
  accentColor: string;
  boardTheme: BoardTheme;
  defaultLayout: BoardLayout;
  canvasBg: CanvasBackground;
  greeting: string;
}

export interface TeacherDeck {
  id: string;
  title: string;
  updatedAt: number;
  questions: Question[];
}

export interface UnlockedSession {
  panelToken: string;
  version?: number;
  teacher: TeacherProfile;
  deck: TeacherDeck;
  remote?: RemotePanelState | null;
}

export interface CloudPhotoItem {
  id: string;
  publicId: string | null;
  url: string;
  bytes: number;
  createdAt: string;
  provider: 'cloudinary' | 'local';
  inUse: boolean;
}

export type RemoteCommandType =
  | 'jump'
  | 'prev'
  | 'next'
  | 'timer_toggle'
  | 'timer_reset'
  | 'timer_add'
  | 'reveal_answer'
  | 'lock_panel';

export interface RemotePanelState {
  deckId: string;
  deckTitle: string;
  questionIndex: number;
  totalQuestions: number;
  timerRunning: boolean;
  isChecked: boolean;
  panelUnlocked?: boolean;
  commandSeq: number;
  command: RemoteCommandType | null;
  updatedAt: number;
}
