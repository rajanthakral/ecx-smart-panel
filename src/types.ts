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
  teacher: TeacherProfile;
  deck: TeacherDeck;
}
