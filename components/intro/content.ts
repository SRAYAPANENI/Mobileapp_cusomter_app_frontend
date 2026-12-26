import { CalendarCheck, Mic, ShieldCheck } from 'lucide-react-native';
import type { TourStep } from './icon-tour';
import type { WelcomeSlide } from './welcome-slides';

// Every word of the introduction, in one place (docs/INTRO_DESIGN.md).

export const SLIDES: WelcomeSlide[] = [
  { icon: Mic, mood: 'hello', title: 'Say what you need', text: 'Talk or type, in your own words. We turn it into a clear job and tell providers near you.' },
  { icon: CalendarCheck, mood: 'think', title: 'Choose who you want', text: 'Compare the ratings of the people who apply, then hire the one you like.' },
  { icon: ShieldCheck, mood: 'safe', title: 'Your payment is protected', text: 'Dodorez holds the money for the work and pays your provider once the job is done.' },
];

export const TOUR: TourStep[] = [
  { id: 'ask', title: 'Tell us what you need', text: 'Tap here and just talk. This is the quickest way to get help.' },
  { id: 'manual', title: 'Prefer to type?', text: 'Fill in the job yourself, step by step.' },
  { id: 'my-jobs', title: 'My Jobs', text: 'See who applied, follow a job, and find your past ones.' },
  { id: 'agent', title: 'Your AI helper', text: 'It can suggest who to hire. You decide how much it does, and it’s fine to leave it off.' },
  { id: 'notifications', title: 'Notifications', text: 'New applicants and job updates show here.' },
  { id: 'profile', title: 'Profile', text: 'Your addresses, payment cards, and Help if you’re ever stuck.' },
];

export const HINTS = {
  applicants: 'These people want your job. Tap one to read their reviews, then Hire the one you like.',
  'start-code': 'Read this code to your provider only when they’re with you. It starts the visit, so don’t send it ahead.',
  chat: 'Agree everything here and pay in the app. That keeps your payment protected if something goes wrong.',
} as const;
