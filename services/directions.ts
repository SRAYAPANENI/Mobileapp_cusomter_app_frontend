import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';

/** Opens the phone's maps with the way there: the pin when known, the address if not. */
export async function openDirections(address: string | null, lat?: number | null, lng?: number | null): Promise<void> {
  const to = encodeURIComponent(lat != null && lng != null ? `${lat},${lng}` : address ?? '');
  if (!to) return;
  const web = `https://www.google.com/maps/dir/?api=1&destination=${to}`;
  await Linking.openURL(Platform.OS === 'ios' ? `https://maps.apple.com/?daddr=${to}` : web);
}

/** The way to the provider's place: inside the app when the pin is known, so
 * the provider sees them coming (app/navigate-to-host.tsx); the phone's maps
 * with only an address. */
export async function openHostDirections(job: {
  id?: string | number; title?: string | null; host_address?: string | null; host_lat?: number | null; host_lng?: number | null;
  assigned_provider?: { name?: string | null } | null;
}): Promise<void> {
  if (job.id != null && job.host_lat != null && job.host_lng != null) {
    router.push({
      pathname: '/navigate-to-host' as any,
      params: {
        jobId: String(job.id),
        lat: String(job.host_lat),
        lng: String(job.host_lng),
        title: job.title ?? '',
        providerName: job.assigned_provider?.name ?? '',
        address: job.host_address ?? '',
      },
    });
    return;
  }
  await openDirections(job.host_address ?? null, job.host_lat, job.host_lng);
}
