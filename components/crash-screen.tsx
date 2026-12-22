/**
 * What a screen that crashed shows instead of closing the app
 * (docs/ERROR_HANDLING.md): the app's own look, a way to try again and a way
 * home. Exported as the root layout's ErrorBoundary (app/_layout.tsx), so it
 * catches any screen. Self-contained on purpose — plain Text, the theme's
 * constants, no context or provider — so it still draws when what crashed
 * was one of those. The crash is reported (services/errorReporting.ts).
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { RotateCcw } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Fonts } from '@/constants/theme';
import { reportError } from '@/services/errorReporting';

const HOME = '/(tabs)/home';

export default function CrashScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const t = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const [busy, setBusy] = useState(false);

  useEffect(() => { reportError(error, 'crash', false); }, [error]);

  const again = async (home: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      if (home) router.replace(HOME as any);
      await retry();
    } catch {
      // Still broken: they stay here, and can try the other way.
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[s.page, { backgroundColor: t.card }]}>
      <View style={s.body}>
        <Image source={require('@/assets/images/logo-mark.png')} style={s.logo} contentFit="contain" />
        <Text style={[s.title, { color: t.textPrimary }]}>Something went wrong</Text>
        <Text style={[s.text, { color: t.textSecondary }]}>
          This screen ran into a problem. We've been told about it. Try again, or head back home — nothing you
          saved is lost.
        </Text>
        {__DEV__ && <Text style={[s.dev, { color: t.textSecondary }]} numberOfLines={6}>{String(error?.message ?? error)}</Text>}
      </View>
      <View style={s.buttons}>
        <Pressable onPress={() => again(false)} disabled={busy} accessibilityRole="button"
          style={({ pressed }) => [s.button, { backgroundColor: t.brand, opacity: pressed || busy ? 0.8 : 1 }]}>
          {busy ? <ActivityIndicator color="#000" /> : <RotateCcw size={18} color="#000" />}
          <Text style={s.buttonText}>Try again</Text>
        </Pressable>
        <Pressable onPress={() => again(true)} disabled={busy} accessibilityRole="button"
          style={({ pressed }) => [s.button, s.secondary, { borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={[s.buttonText, { color: t.textPrimary }]}>Go to home</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 24, paddingBottom: 16 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  logo: { width: 72, height: 72, marginBottom: 8 },
  title: { fontSize: 22, lineHeight: 30, fontFamily: Fonts.poppinsBold, textAlign: 'center' },
  text: { fontSize: 14.5, lineHeight: 21, fontFamily: Fonts.poppins, textAlign: 'center', maxWidth: 320 },
  dev: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppins, textAlign: 'center', marginTop: 8 },
  buttons: { gap: 10 },
  button: {
    height: 54, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  secondary: { borderWidth: 1.5 },
  buttonText: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.poppinsBold, color: '#000' },
});
