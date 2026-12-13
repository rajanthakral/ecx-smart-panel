import { Question, SessionSettings } from '../types';

export const DEFAULT_DECK_TITLE = 'Classroom Challenge — Demo Pack';

export const DEFAULT_SETTINGS: SessionSettings = {
  boardTheme: 'dark',
  layout: 'split',
  canvasBg: 'grid',
  autoStartTimerOnNext: false,
  lockOnTimeUp: true,
  pressureTickSound: true,
  soundEffects: true,
  clearBoardOnNext: true,
};

export const DEFAULT_QUESTIONS: Question[] = [
  {
    id: 'q-demo-1',
    title: 'Speed, Distance & Time',
    subject: 'Mathematics',
    prompt:
      'A school bus travels 120 km at a constant speed in 2 hours. If the driver increases the speed by 20 km/h, how long will it take to travel 240 km?',
    correctAnswer: '3 hours',
    hint: 'First find the original speed: Distance ÷ Time = 120 ÷ 2.',
    explanation:
      'Original speed = 120 ÷ 2 = 60 km/h. New speed = 60 + 20 = 80 km/h. Time for 240 km = 240 ÷ 80 = 3 hours.',
    timerSeconds: 45,
    points: 10,
  },
  {
    id: 'q-demo-2',
    title: 'Perimeter of a Composite Shape',
    subject: 'Geometry',
    prompt:
      'A rectangular classroom floor is 14 meters long and 9 meters wide. What is the total perimeter (in meters) around the room?',
    correctAnswer: '46',
    hint: 'Perimeter of a rectangle = 2 × (Length + Width).',
    explanation: 'Perimeter = 2 × (14 + 9) = 2 × 23 = 46 meters.',
    timerSeconds: 30,
    points: 10,
  },
  {
    id: 'q-demo-3',
    title: 'Science — States of Matter & Energy',
    subject: 'Science',
    prompt:
      'During boiling of pure water at sea level (100°C), heat is continuously supplied, yet the thermometer stays at 100°C. Explain where that extra heat energy goes.',
    correctAnswer: 'Latent heat breaks intermolecular bonds to turn liquid water into steam',
    hint: 'Think about "Latent Heat of Vaporization".',
    explanation:
      'The supplied energy is absorbed as latent heat of vaporization to overcome intermolecular attractions and convert liquid water into gas without raising temperature.',
    timerSeconds: 40,
    points: 10,
  },
  {
    id: 'q-demo-4',
    title: 'Board Solve — Algebraic Equation',
    subject: 'Algebra',
    prompt:
      'Solve on the whiteboard step-by-step:\n3(x − 4) + 2x = 23\nFind the value of x and verify your answer.',
    correctAnswer: 'x = 7',
    hint: 'Expand 3(x − 4) first to get 3x − 12.',
    explanation:
      '3x − 12 + 2x = 23  ⇒  5x − 12 = 23  ⇒  5x = 35  ⇒  x = 7. Check: 3(7−4) + 2(7) = 9 + 14 = 23.',
    timerSeconds: 60,
    points: 15,
  },
];
