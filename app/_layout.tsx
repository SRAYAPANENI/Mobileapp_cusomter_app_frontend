import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { StripeProvider } from '@stripe/stripe-react-native';
import { useFonts } from 'expo-font';
import { Stack, router, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/services/query-client';
import 'react-native-reanimated';

import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';

import { useColorScheme } from '@/hooks/use-color-scheme';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

// Errors nothing caught, and promises that failed unhandled, are reported;
// a screen that crashes shows the crash screen instead of closing the app
// (docs/ERROR_HANDLING.md).
installErrorReporting();
export { default as ErrorBoundary } from '@/components/crash-screen';

export const unstable_settings = {
  anchor: '(tabs)',
};

import { AppProvider } from '@/context/AppContext';
import { PostRequirementProvider } from '@/context/PostRequirementContext';
import { clearPushForSignOut, initCallManager, registerFcmToken } from '@/services/callManager';
import { startAppConfigSocket } from '@/services/app-config-socket';
import { STRIPE_PUBLISHABLE_KEY, staleSessionCleared, setSessionExpiredHandler, storedAccessToken } from '@/services/api';
import { clearHomeCache } from '@/services/homeCache';
import { NetworkStatusBanner } from '@/components/network-status-banner';
import { ActiveJobStatusBanner } from '@/components/active-job-status-banner';
import AppLockGate from '@/components/app-lock-gate';
import MaintenanceGate from '@/components/maintenance-gate';
import UpdateRequiredGate from '@/components/update-required-gate';
import UpdateAvailableCheck from '@/components/update-available-check';
import SessionExpiredModal from '@/components/session-expired-modal';
import { AlertHost } from '@/components/alert-host';
import { installErrorReporting, setReportScreen } from '@/services/errorReporting';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [loaded, error] = useFonts({
    'Poppins-Regular': Poppins_400Regular,
    'Poppins-Medium': Poppins_500Medium,
    'Poppins-SemiBold': Poppins_600SemiBold,
    'Poppins-Bold': Poppins_700Bold,
  });

  // Tracked via ref (not read directly in the effect below) so the
  // session-expired handler — registered once on mount — always sees the
  // *current* route rather than closing over whatever it was at register time.
  const pathname = usePathname();
  // Which screen a crash report came from.
  useEffect(() => { setReportScreen(pathname); }, [pathname]);
  const pathnameRef = useRef(pathname);
  useEffect(() => { pathnameRef.current = pathname; }, [pathname]);

  const [signedOutVisible, setSignedOutVisible] = useState(false);

  // Hiding this on fontsLoaded alone fires before the actual splash route
  // (app/index.tsx) has laid out and painted a frame — same latent gap fixed
  // on the provider app's splash (loading late / white flash / feels like it
  // skips straight past the animation). Hiding on the rendered tree's own
  // onLayout below waits for real content instead; this effect stays only as
  // a safety net for a font *load error*, where there may be nothing else to
  // layout-trigger the hide.
  useEffect(() => {
    if (error) {
      SplashScreen.hideAsync();
    }
  }, [error]);

  const handleRootLayout = () => {
    SplashScreen.hideAsync();
  };

  useEffect(() => {
    // staleSessionCleared started the instant services/api.ts loaded (well
    // before this effect) — awaiting the shared promise here just orders
    // this effect's own token reads after it, same as every other starter
    // in the app (hooks/use-active-job-status.ts, app/index.tsx).
    staleSessionCleared.then(() => {
      initCallManager();
      startAppConfigSocket();
      storedAccessToken().then(token => {
        if (token) registerFcmToken();
      });
    });
    setSessionExpiredHandler(() => {
      // The login is gone, so this phone must stop ringing for it: Firebase
      // forgets the token (login registers a fresh one) and any ringing stops.
      clearPushForSignOut().catch(() => {});
      // The home-screen cache is keyed to the account that was logged in —
      // a session dying here (token revoked, or the account itself no
      // longer exists) means whatever's cached no longer has a confirmed
      // owner. Cleared outright rather than waiting for the next read's
      // userId check to discard it, so a login right after this doesn't
      // still have a stale file sitting there if something about that
      // check were ever wrong.
      clearHomeCache().catch(() => {});
      // A stale leftover token can 401 a background call (e.g. FCM
      // registration or the app-config socket on launch) while the person
      // is on a screen that never needed a session in the first place —
      // not just /login (the original case this guarded), but /register
      // and /forgot-password too: creating a brand-new account is exactly
      // when a leftover token from a PREVIOUS install/account is most
      // likely to still be sitting in Keychain (it survives an uninstall
      // by design) and most jarring to surface as "Signed out" over, since
      // nothing was ever signed in this launch to begin with. Redirecting
      // there again would also silently wipe anything already typed (a
      // half-filled registration form) — so skip the redirect/alert
      // entirely on any of these. '/' (app/index.tsx, the splash) is in
      // here too: its own 2.5s branding animation is exactly the window
      // the app-config socket and FCM registration resolve in, so a dead
      // leftover token can just as easily surface this before the person
      // has navigated anywhere at all.
      const PRE_AUTH_ROUTES = ['/', '/login', '/register', '/forgot-password'];
      if (!PRE_AUTH_ROUTES.includes(pathnameRef.current)) {
        // Previously a silent, unexplained router.replace() — most jarring
        // when it fires because the user tapped a notification (a call
        // invite, a chat message) and got dumped onto the login screen
        // mid-transition with zero context, looking exactly like a crash.
        // This is the one place that redirect can originate from, so a
        // generic explanation here covers every trigger (a genuinely
        // expired session, or this account's refresh token having been
        // revoked by a newer login elsewhere for the same role).
        // A plain native Alert.alert() looked jarringly out of place next
        // to the rest of the app's branded modals — replaced with
        // SessionExpiredModal below. Navigation happens on its dismiss
        // callback, not immediately, so it doesn't fire while the message
        // is still on screen and the user hasn't actually seen it yet.
        setSignedOutVisible(true);
      }
    });
  }, []);

  if (!loaded && !error) {
    return null;
  }

  return (
    <View style={{ flex: 1 }} onLayout={handleRootLayout}>
      <QueryClientProvider client={queryClient}>
      <KeyboardProvider>
        <StripeProvider publishableKey={STRIPE_PUBLISHABLE_KEY}>
          <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            <AppProvider>
              <PostRequirementProvider>
                <UpdateRequiredGate>
                  <MaintenanceGate>
                    <AppLockGate>
                      <Stack screenOptions={{ headerShown: false }}>
                        <Stack.Screen name="index" />
                        <Stack.Screen name="login" options={{ animation: 'fade' }} />
                        <Stack.Screen name="register" options={{ animation: 'slide_from_right' }} />
                        <Stack.Screen name="forgot-password" options={{ animation: 'slide_from_right' }} />
                        <Stack.Screen name="(tabs)" options={{ animation: 'slide_from_right' }} />
                        <Stack.Screen name="pickup-drop" options={{ animation: 'slide_from_right' }} />
                        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
                      </Stack>
                      <NetworkStatusBanner />
                      <ActiveJobStatusBanner />
                    </AppLockGate>
                  </MaintenanceGate>
                </UpdateRequiredGate>
                {/* The app's dialog for showAlert() calls (components/alert-host.tsx). */}
                <AlertHost />
                <UpdateAvailableCheck />
                <SessionExpiredModal
                  visible={signedOutVisible}
                  onDismiss={() => {
                    setSignedOutVisible(false);
                    router.replace('/login' as any);
                  }}
                />
                {/* "auto" follows the device's actual system theme, not our
                    locked-light useColorScheme — on a dark-mode device that would
                    pick light (white) icons over this app's light backgrounds and
                    make them invisible. Pinned to dark icons to match. */}
                <StatusBar style="dark" />
              </PostRequirementProvider>
            </AppProvider>
          </ThemeProvider>
        </StripeProvider>
      </KeyboardProvider>
      </QueryClientProvider>
    </View>
  );
}

