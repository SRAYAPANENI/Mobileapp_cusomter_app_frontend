import { SLIDES } from '@/components/intro/content';
import { WelcomeSlides } from '@/components/intro/welcome-slides';
import { replayTour } from '@/services/intro';
import { router } from 'expo-router';
import React from 'react';

// "How it works" in Help & Support: the welcome slides again, then home with
// the icon tour.
export default function HowItWorksScreen() {
  return (
    <WelcomeSlides
      slides={SLIDES}
      onDone={() => {
        replayTour();
        router.dismissTo('/(tabs)/home' as any);
      }}
    />
  );
}
