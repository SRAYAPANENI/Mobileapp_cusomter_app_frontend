import { Tabs, usePathname } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { HapticTab } from '@/components/haptic-tab';
import { SLIDES, TOUR } from '@/components/intro/content';
import { IconTour } from '@/components/intro/icon-tour';
import { WelcomeSlides } from '@/components/intro/welcome-slides';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { markSeen, useIntro } from '@/services/intro';

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const onHome = usePathname() === '/home';

  // First sign-in: the welcome slides come before home, so its location and
  // notification questions come after them (docs/INTRO_DESIGN.md).
  const { ready, seen } = useIntro();
  if (!ready) return <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />;
  if (!seen('welcome')) return <WelcomeSlides slides={SLIDES} onDone={() => markSeen('welcome')} />;

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme ?? 'light'].tint,
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarStyle: { display: 'none' },
      }}>
      <Tabs.Screen
        name="home"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="house.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: 'Explore',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="paperplane.fill" color={color} />,
        }}
      />
    </Tabs>
    <IconTour steps={TOUR} active={onHome} />
    </View>
  );
}
