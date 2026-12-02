import { useAppAlert } from '@/components/app-alert';
import { ThemedText } from '@/components/themed-text';
import { Colors, Fonts } from '@/constants/theme';
import { liftBottom, useBottomInset } from '@/hooks/use-bottom-inset';
import { useCareJob } from '@/hooks/use-care-job';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SkoFyApi } from '@/services/api';
import { callTapAllowed } from '@/services/callManager';
import { openDirections } from '@/services/directions';
import { GOOGLE_PLACES_API_KEY } from '@/services/google-places';
import {
  closeHostTripSocket, openHostTripSocket, shareHostPosition, shareHostTrip, type HostTripFigures,
} from '@/services/host-trip-socket';
import { RouteFollower, haversineKm, type Progress } from '@/services/route';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, LocateFixed, MapPin, MessageSquare, Navigation, Phone, Radio } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StatusBar, StyleSheet, TouchableOpacity, View } from 'react-native';

let MapView: any;
let Marker: any;
let Polyline: any;
let PROVIDER_GOOGLE: any;

if (Platform.OS !== 'web') {
  try {
    const maps = require('react-native-maps');
    MapView = maps.default;
    Marker = maps.Marker;
    Polyline = maps.Polyline;
    PROVIDER_GOOGLE = maps.PROVIDER_GOOGLE;
  } catch {}
}

const ANIM_TICK_MS = 50;
const GPS_ANIM_WINDOW_MS = 4000;
// A little inside the provider's own "arrived" distance: GPS drifts.
const ARRIVED_KM = 0.12;
// Arrived, then this far away again (a GPS jump that "arrived" them early, or
// they drove past): still on the way — sharing and directions come back.
const LEFT_KM = 0.3;
// Shared from this long before they're due (the drop-off or visit, or the
// pick-up) — the server's rule too (skofy-backend app/domain/host_trip.py
// PUSH_WITHIN). Looking at the way the day before shares nothing.
const SHARE_FROM_HOURS = 3;

/** When sharing may start: SHARE_FROM_HOURS before they're due. null: no time known. */
function shareFromOf(job: any): Date | null {
  const due = job?.status === 'ACCEPTED' ? job?.scheduled_at : job?.shape?.ends_at;
  const at = due ? new Date(due) : null;
  return at && !Number.isNaN(at.getTime()) ? new Date(at.getTime() - SHARE_FROM_HOURS * 3_600_000) : null;
}

type LatLng = { latitude: number; longitude: number };

/** Miles to a tenth — once, so this screen and the provider's show one number. */
const tenths = (mi: number) => Math.round(mi * 10) / 10;

// The customer's way to the provider's place, inside the app — the mirror of
// the provider's navigate-to-site. While it's open the provider sees them
// coming (services/host-trip-socket.ts; skofy-backend app/domain/host_trip.py):
// only from this screen, only until they arrive, and the server only accepts
// it while they're meant to be going there (booked and paid, before check-in,
// then to collect what's in care).
export default function NavigateToHostScreen() {
  const bottomInset = useBottomInset();
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const appAlert = useAppAlert();

  const { jobId, lat, lng, title, providerName, address } = useLocalSearchParams<{
    jobId: string; lat: string; lng: string; title?: string; providerName?: string; address?: string;
  }>();
  const who = providerName || 'Your provider';

  const destination: LatLng | null = React.useMemo(
    () => (lat && lng && Number.isFinite(parseFloat(lat)) && Number.isFinite(parseFloat(lng))
      ? { latitude: parseFloat(lat), longitude: parseFloat(lng) } : null),
    [lat, lng],
  );

  const mapRef = useRef<any>(null);
  const animFromRef = useRef<LatLng | null>(null);
  const animToRef = useRef<LatLng | null>(null);
  const animStartTimeRef = useRef(0);
  const currentPosRef = useRef<LatLng | null>(null);
  const headingRef = useRef(0);
  const followerRef = useRef<RouteFollower | null>(null);
  if (!followerRef.current) followerRef.current = new RouteFollower(GOOGLE_PLACES_API_KEY);
  const isFollowingRef = useRef(false);
  const lastFollowTickRef = useRef(0);

  const [myLoc, setMyLoc] = useState<LatLng | null>(null);
  const [gpsLoc, setGpsLoc] = useState<LatLng | null>(null);
  const [routeCoords, setRouteCoords] = useState<LatLng[]>([]);
  const [etaText, setEtaText] = useState('—');
  const [distanceText, setDistanceText] = useState('—');
  const [arrived, setArrived] = useState(false);
  const [mapError, setMapError] = useState(!MapView);
  const [isFollowing, setIsFollowing] = useState(false);
  const [noPermission, setNoPermission] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const framedRef = useRef(false);
  // At the place: its code, shown here (check-in, or hand-back at pick-up).
  const care = useCareJob(jobId, arrived);
  // The trip is over (checked in, collected, cancelled): sharing stops.
  const [over, setOver] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  // Collecting what's in care (hand-back), not dropping it off (check-in).
  const collecting = care.job?.status === 'IN_PROGRESS';
  // From the job (reloaded every 10 s): undefined until it's in, null if no time is known.
  const [shareFrom, setShareFrom] = useState<Date | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const windowOpen = shareFrom === null || (shareFrom !== undefined && now >= shareFrom.getTime());
  const sharingOn = !!jobId && !arrived && !over && windowOpen;

  // Sharing runs while this screen is open and they're on their way.
  useEffect(() => {
    if (!sharingOn) { closeHostTripSocket(); return; }
    void openHostTripSocket(jobId);
    return () => closeHostTripSocket();
  }, [jobId, sharingOn]);
  useEffect(() => () => { followerRef.current?.stop(); closeHostTripSocket(); }, []);

  // Their own position.
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let gone = false;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (gone) return;
      if (status !== 'granted') { setNoPermission(true); return; }
      const place = (fix: Location.LocationObject | null) => {
        if (!fix || gone) return;
        const at = { latitude: fix.coords.latitude, longitude: fix.coords.longitude };
        animFromRef.current = currentPosRef.current ?? at;
        animToRef.current = at;
        animStartTimeRef.current = Date.now();
        if (!currentPosRef.current) { currentPosRef.current = at; setMyLoc(at); }
        setGpsLoc(at);
      };
      // Where the phone last was, at once (a precise fix can take a while
      // indoors), then the precise one — the map shows them straight away.
      place(await Location.getLastKnownPositionAsync({ maxAge: 120_000 }).catch(() => null));
      if (gone) return;
      place(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null));
      if (gone) return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 5 },
        (loc) => {
          const next = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
          animFromRef.current = currentPosRef.current ?? next;
          animToRef.current = next;
          animStartTimeRef.current = Date.now();
          if (loc.coords.heading != null && loc.coords.heading >= 0) headingRef.current = loc.coords.heading;
          setGpsLoc(next);
        },
      );
      if (gone) sub.remove();
    })();
    return () => { gone = true; sub?.remove(); };
  }, []);

  // Smooth marker between GPS fixes.
  useEffect(() => {
    const interval = setInterval(() => {
      if (!animToRef.current) return;
      if (!animFromRef.current) {
        currentPosRef.current = animToRef.current;
        setMyLoc(animToRef.current);
        return;
      }
      const p = Math.min(1, (Date.now() - animStartTimeRef.current) / GPS_ANIM_WINDOW_MS);
      // Still: nothing to redraw (this ran 20 times a second for nothing).
      const at = currentPosRef.current;
      if (p >= 1 && at && at.latitude === animToRef.current.latitude && at.longitude === animToRef.current.longitude) return;
      const point = {
        latitude: animFromRef.current.latitude + (animToRef.current.latitude - animFromRef.current.latitude) * p,
        longitude: animFromRef.current.longitude + (animToRef.current.longitude - animFromRef.current.longitude) * p,
      };
      currentPosRef.current = point;
      setMyLoc(point);
    }, ANIM_TICK_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!isFollowingRef.current || !myLoc || !mapRef.current) return;
    const now = Date.now();
    if (now - lastFollowTickRef.current < 100) return;
    lastFollowTickRef.current = now;
    mapRef.current.animateToRegion({ ...myLoc, latitudeDelta: 0.003, longitudeDelta: 0.003 }, 80);
  }, [myLoc]);

  // Both in view, once: when the map is ready and they're known — whichever
  // comes last (the first fix often lands after the map). Already close, two
  // nearly equal points zoomed the map out to the whole region: street level.
  useEffect(() => {
    if (framedRef.current || !mapReady || !myLoc || !destination || !mapRef.current) return;
    framedRef.current = true;
    if (haversineKm(myLoc, destination) < 0.3) {
      mapRef.current.animateToRegion({ ...destination, latitudeDelta: 0.006, longitudeDelta: 0.006 }, 400);
    } else {
      mapRef.current.fitToCoordinates([myLoc, destination], {
        edgePadding: { top: 80, right: 60, bottom: 300, left: 60 }, animated: true,
      });
    }
  }, [mapReady, myLoc, destination]);

  // What's left, from each fix — and shared, so the provider sees the same.
  const lastTripRef = useRef<HostTripFigures | null>(null);
  const sentRouteRef = useRef<{ encoded: string; at: number } | null>(null);
  const shareTrip = (left: Progress) => {
    if (!jobId || !destination) return;
    const trip: HostTripFigures = {
      eta_min: left.durationMins,
      distance_mi: tenths(left.distanceMi),
      dest_lat: destination.latitude,
      dest_lng: destination.longitude,
    };
    const road = followerRef.current?.road;
    const sent = sentRouteRef.current;
    if (road?.encoded && (!sent || sent.encoded !== road.encoded || Date.now() - sent.at > 30_000)) {
      trip.route = road.encoded;
      trip.route_mins = road.durationMins;
      sentRouteRef.current = { encoded: road.encoded, at: Date.now() };
    }
    lastTripRef.current = { ...trip, route: undefined, route_mins: undefined };
    shareHostTrip(jobId, trip);
  };

  useEffect(() => {
    if (!gpsLoc || !destination) return;
    // Done: no more directions (each one is a paid Google request).
    if (over) { followerRef.current!.stop(); setRouteCoords([]); return; }
    if (sharingOn) shareHostPosition(gpsLoc.latitude, gpsLoc.longitude, headingRef.current);
    const km = haversineKm(gpsLoc, destination);
    if (arrived) {
      if (km < LEFT_KM) return;
      setArrived(false);   // left again: back on the way (below)
    } else if (km < ARRIVED_KM) {
      // Here: one last "0 min left", so the provider sees "arrived" rather than
      // "stopped sharing" — then sharing ends (the socket closes after this).
      if (sharingOn) {
        shareHostTrip(jobId, { eta_min: 0, distance_mi: 0, dest_lat: destination.latitude, dest_lng: destination.longitude });
      }
      // A route answer still on its way must not redraw the line or send
      // the provider "N min away" after "arrived".
      followerRef.current!.stop();
      setRouteCoords([]);
      setArrived(true);
      return;
    }
    followerRef.current!.follow(gpsLoc, destination, (left) => {
      setRouteCoords(left.road ? left.coords : []);
      setDistanceText(`${tenths(left.distanceMi).toFixed(1)} mi`);
      setEtaText(`${left.durationMins} min${left.durationMins === 1 ? '' : 's'}`);
      if (sharingOn) shareTrip(left);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsLoc, destination, arrived, over]);

  // Standing still (a red light): the figures again every few seconds, so
  // the provider's view doesn't think they've stopped sharing.
  useEffect(() => {
    if (!sharingOn) return;
    const beat = setInterval(() => {
      const last = lastTripRef.current;
      const here = currentPosRef.current;
      if (here) shareHostPosition(here.latitude, here.longitude, headingRef.current);
      if (!last) return;
      const road = followerRef.current?.road;
      const sent = sentRouteRef.current;
      if (road?.encoded && (!sent || Date.now() - sent.at > 30_000)) {
        sentRouteRef.current = { encoded: road.encoded, at: Date.now() };
        shareHostTrip(jobId, { ...last, route: road.encoded, route_mins: road.durationMins });
      } else {
        shareHostTrip(jobId, last);
      }
    }, 5_000);
    return () => clearInterval(beat);
  }, [jobId, sharingOn]);

  // The trip ends when the server stops giving the address: checked in,
  // collected, or cancelled.
  useEffect(() => {
    if (!jobId) return;
    let live = true;
    const check = async () => {
      try {
        const job: any = await SkoFyApi.jobs.get(jobId);
        if (!live) return;
        if (job?.status === 'CANCELLED' || (job?.host_lat == null && !job?.host_address)) {
          setOver(true);
          setCancelled(job?.status === 'CANCELLED');
        }
        setShareFrom(shareFromOf(job));
        setNow(Date.now());
      } catch {
        // offline for a moment: keep going
      }
    };
    void check();
    const timer = setInterval(check, 10_000);
    return () => { live = false; clearInterval(timer); };
  }, [jobId]);

  const openChat = (autoCall: boolean) => {
    if (!jobId || (autoCall && !callTapAllowed())) return;
    router.push({
      pathname: '/chat' as any,
      params: { jobId, name: who, ...(autoCall ? { autoCall: 'true' } : {}) },
    });
  };

  const openExternalMaps = () => {
    openDirections(address ?? null, destination?.latitude, destination?.longitude)
      .catch(() => appAlert.show('error', 'No maps app', 'We couldn’t open directions on this phone.'));
  };

  const handleLocate = () => {
    isFollowingRef.current = true;
    setIsFollowing(true);
    if (myLoc && mapRef.current) {
      mapRef.current.animateToRegion({ ...myLoc, latitudeDelta: 0.003, longitudeDelta: 0.003 }, 600);
    }
  };
  const handleMapDrag = () => {
    if (isFollowingRef.current) {
      isFollowingRef.current = false;
      setIsFollowing(false);
    }
  };

  const fromText = shareFrom
    ? shareFrom.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
    : '';
  const status = over
    ? cancelled ? 'This booking was cancelled — no need to go.' : 'This trip is done — no directions needed now.'
    : arrived
      ? care.code
        ? `You're here. Read ${who} your code to ${collecting ? 'collect' : 'check in'}.`
        : `You're here. ${who} starts the ${collecting ? 'hand-back' : 'check-in'} — your code shows below.`
      : noPermission
        ? 'Allow location to see the way and let them know you’re coming.'
        : !myLoc
          ? 'Getting your location…'
          : sharingOn
            ? `Sharing your location with ${who} until you arrive.`
            : shareFrom
              ? `Not shared yet — ${who} sees you coming from ${fromText}, ${SHARE_FROM_HOURS} hours before you're due.`
              : 'Checking your booking…';

  return (
    <View style={styles.container}>
      <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />

      {mapError || !destination ? (
        <View style={styles.fallback}>
          <MapPin size={48} color="#9CA3AF" />
          <ThemedText style={styles.fallbackText}>
            {!destination ? 'The address isn’t available right now.' : 'Map unavailable on this device.'}
          </ThemedText>
          {(destination || address) && (
            <TouchableOpacity style={styles.externalBtn} onPress={openExternalMaps}>
              <Navigation size={16} color="#fff" />
              <ThemedText style={styles.externalBtnText}>Open in Maps App</ThemedText>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <MapView
          // No Google toolbar: tapping a pin must not send people out to Google Maps.
          toolbarEnabled={false}
          ref={mapRef}
          style={StyleSheet.absoluteFillObject}
          provider={PROVIDER_GOOGLE}
          initialRegion={{ ...destination, latitudeDelta: 0.05, longitudeDelta: 0.05 }}
          showsUserLocation={false}
          showsMyLocationButton={false}
          onPanDrag={handleMapDrag}
          onMapReady={() => setMapReady(true)}
          onError={() => setMapError(true)}
        >
          {routeCoords.length >= 2 && <Polyline coordinates={routeCoords} strokeWidth={5} strokeColor="#4285F4" />}
          {myLoc && (
            <Marker
              coordinate={myLoc}
              image={require('@/assets/images/provider-marker.png')}
              anchor={{ x: 0.5, y: 0.5 }}
              rotation={headingRef.current}
              flat
            />
          )}
          <Marker
            coordinate={destination}
            title={`${who}'s place`}
            image={require('@/assets/images/destination-pin.png')}
            anchor={{ x: 0.5, y: 1.0 }}
          />
        </MapView>
      )}

      <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
        <ChevronLeft size={24} color="#000" />
      </TouchableOpacity>

      {!mapError && destination && (
        <TouchableOpacity
          style={liftBottom([styles.locateBtn, isFollowing && styles.locateBtnActive], bottomInset)}
          onPress={handleLocate}
          accessibilityLabel="Follow my position"
        >
          <LocateFixed size={20} color={isFollowing ? '#fff' : '#000'} />
        </TouchableOpacity>
      )}

      {appAlert.element}

      {!mapError && destination && (
        <View style={liftBottom(styles.panel, bottomInset)}>
          <View style={styles.etaRow}>
            <View>
              <ThemedText style={styles.arrivingLabel}>{over || arrived ? 'Your trip' : 'Arriving in'}</ThemedText>
              <ThemedText style={[styles.etaText, arrived && !over && styles.etaTextArrived]}>
                {over ? (cancelled ? 'Cancelled' : 'Done') : arrived ? 'Arrived' : myLoc ? etaText : '—'}
              </ThemedText>
            </View>
            {!over && (
              <View style={[styles.distanceBadge, arrived && styles.distanceBadgeArrived]}>
                <ThemedText style={[styles.distanceText, arrived && styles.distanceTextArrived]}>
                  {arrived ? 'You’re here' : myLoc ? distanceText : '—'}
                </ThemedText>
              </View>
            )}
          </View>

          <View style={styles.sharingRow}>
            <Radio size={14} color={sharingOn && myLoc && !noPermission ? '#16A34A' : '#9CA3AF'} />
            <ThemedText style={styles.sharingText}>{status}</ThemedText>
          </View>

          {!!jobId && (
            <View style={styles.contactRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={styles.contactLabel}>{title || 'Provider'}</ThemedText>
                <ThemedText style={styles.contactName} numberOfLines={1}>{who}</ThemedText>
              </View>
              <TouchableOpacity style={[styles.contactBtn, { backgroundColor: '#DCFCE7' }]} onPress={() => openChat(true)}
                accessibilityRole="button" accessibilityLabel={`Call ${who}`}>
                <Phone size={18} color="#16A34A" />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.contactBtn, { backgroundColor: '#DBEAFE' }]} onPress={() => openChat(false)}
                accessibilityRole="button" accessibilityLabel={`Chat with ${who}`}>
                <MessageSquare size={18} color="#2563EB" />
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.divider} />

          {arrived && !over ? (
            // The code to read out, right here — it used to send them back to look for it.
            <View style={styles.codeBox}>
              <ThemedText style={styles.codeLabel}>
                {collecting ? `Your hand-back code — read it to ${who}` : `Your check-in code — read it to ${who}`}
              </ThemedText>
              {care.code ? (
                <ThemedText style={styles.codeText} accessibilityLabel={`Code ${care.code.split('').join(' ')}`}>{care.code}</ThemedText>
              ) : (
                // The code is made when they start check-in at their door (and
                // appears here on its own, within seconds).
                <ThemedText style={styles.codeWait}>
                  {care.job
                    ? `Your code appears here as soon as ${who} starts the ${collecting ? 'hand-back' : 'check-in'}.`
                    : 'Getting your code…'}
                </ThemedText>
              )}
            </View>
          ) : over ? (
            <TouchableOpacity style={styles.doneBtn} onPress={() => router.back()} activeOpacity={0.85}>
              <ThemedText style={styles.doneBtnText}>Back to the job</ThemedText>
            </TouchableOpacity>
          ) : (
            <View style={styles.panelRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={styles.panelTitle} numberOfLines={1}>{`${who}'s place`}</ThemedText>
                {!!address && <ThemedText style={styles.panelSub} numberOfLines={2}>{address}</ThemedText>}
              </View>
              <TouchableOpacity style={styles.externalBtn} onPress={openExternalMaps}>
                <Navigation size={14} color="#fff" />
                <ThemedText style={styles.externalBtnText}>Maps App</ThemedText>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function makeStyles(t: typeof Colors.light) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: '#F3F4F6' },
    backBtn: {
      position: 'absolute', top: Platform.OS === 'ios' ? 56 : 44, left: 16, zIndex: 10,
      width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center',
      shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, elevation: 4,
    },
    locateBtn: {
      position: 'absolute', bottom: Platform.OS === 'ios' ? 300 : 284, right: 16, zIndex: 10,
      width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center',
      shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, elevation: 6, borderWidth: 1, borderColor: '#E5E7EB',
    },
    locateBtnActive: { backgroundColor: '#4285F4', borderColor: '#4285F4' },
    panel: {
      position: 'absolute', bottom: Platform.OS === 'ios' ? 40 : 24, left: 16, right: 16,
      backgroundColor: t.card, borderRadius: 24, padding: 20,
      shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, elevation: 8,
    },
    etaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    arrivingLabel: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.poppins, color: t.textSecondary },
    etaText: { fontSize: 24, lineHeight: 30, fontFamily: Fonts.poppinsBold, color: t.textPrimary, marginTop: 2 },
    distanceBadge: { backgroundColor: t.inputFilled, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14 },
    distanceText: { fontSize: 15, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: t.textPrimary },
    etaTextArrived: { color: '#16A34A' },
    distanceBadgeArrived: { backgroundColor: '#DCFCE7' },
    distanceTextArrived: { color: '#16A34A' },
    sharingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 14 },
    sharingText: { flex: 1, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppins, color: t.textSecondary },
    divider: { height: 1, backgroundColor: t.inputFilled, marginBottom: 16 },
    panelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
    contactRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
    contactLabel: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppins, color: t.textSecondary },
    contactName: { fontSize: 15, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary },
    contactBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    panelTitle: { fontSize: 15, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: t.textPrimary },
    panelSub: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppins, color: t.textSecondary, marginTop: 2 },
    externalBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#4285F4',
      paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16,
    },
    externalBtnText: { color: '#fff', fontSize: 13, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold },
    doneBtn: {
      backgroundColor: '#FFCE48', height: 52, borderRadius: 16, justifyContent: 'center', alignItems: 'center',
    },
    doneBtnText: { color: '#111827', fontSize: 16, lineHeight: 20, fontFamily: Fonts.poppinsBold },
    codeBox: { alignItems: 'center', gap: 6, paddingVertical: 6 },
    codeLabel: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppins, color: t.textSecondary, textAlign: 'center' },
    codeText: { fontSize: 34, lineHeight: 42, letterSpacing: 8, fontFamily: Fonts.poppinsBold, color: t.textPrimary },
    codeWait: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppins, color: t.textSecondary },
    fallback: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 40 },
    fallbackText: { fontSize: 15, lineHeight: 19, fontFamily: Fonts.poppins, color: '#9CA3AF', textAlign: 'center' },
  });
}
