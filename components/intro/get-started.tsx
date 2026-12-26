import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { SkoFyApi } from '@/services/api';
import { markSeen, useIntro } from '@/services/intro';
import { qk } from '@/services/queries/keys';
import { useSavedAddresses } from '@/services/queries/customer';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { GetStartedCard, StartStep } from './get-started-card';

// A new customer's first steps, on home until their first job is posted (or
// they hide it) — docs/INTRO_DESIGN.md. Never shown to anyone who has posted.
export function GetStarted({ onPostJob, style }: { onPostJob: () => void; style?: StyleProp<ViewStyle> }) {
  const { ready, seen } = useIntro();
  const wanted = ready && !seen('get-started');
  const counts = useQuery({ queryKey: qk.jobs.counts, queryFn: () => SkoFyApi.jobs.getTabCounts(), enabled: wanted });
  const isNew = !!counts.data && Object.values(counts.data).every((n) => n === 0);
  const addresses = useSavedAddresses();
  const cards = useQuery({ queryKey: qk.customer.cards, queryFn: () => SkoFyApi.payments.cards(), enabled: wanted && isNew, staleTime: 0 });
  // A card is saved with Stripe, not through our API: read again on return.
  useRefreshOnFocus(cards);

  if (!wanted || !isNew || !addresses.data) return null;
  const steps: StartStep[] = [
    {
      key: 'address', title: 'Save your address', detail: 'So providers know where to come',
      state: addresses.data.length > 0 ? 'done' : 'todo',
      action: { label: 'Add', onPress: () => router.push({ pathname: '/profile', params: { addAddress: '1' } } as any) },
    },
    {
      key: 'card', title: 'Add a card (optional)', detail: 'Or add it when you hire someone',
      state: (cards.data?.cards.length ?? 0) > 0 ? 'done' : 'todo',
      action: { label: 'Add', onPress: () => router.push('/payment-methods' as any) },
    },
    {
      key: 'job', title: 'Post your first job', detail: 'Posting is free',
      state: 'todo', action: { label: 'Post', onPress: onPostJob },
    },
  ];
  return <GetStartedCard style={style} subtitle="Three quick steps to your first job" steps={steps} onHide={() => markSeen('get-started')} />;
}
