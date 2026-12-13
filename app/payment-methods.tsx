import { useAppAlert } from '@/components/app-alert';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Fonts } from '@/constants/theme';
import { padBottom, useBottomInset } from '@/hooks/use-bottom-inset';
import { SKOFY_PAYMENT_SHEET_APPEARANCE } from '@/hooks/use-hire-payment';
import { usePullRefresh } from '@/hooks/use-pull-refresh';
import { SavedCard, SavedCards, SkoFyApi } from '@/services/api';
import { useStripe } from '@stripe/stripe-react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronLeft, CreditCard, Lock, Plus } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StatusBar, StyleSheet, TouchableOpacity, View } from 'react-native';

const BRANDS: Record<string, string> = {
  visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover',
  diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay',
};
const brandName = (brand: string) => BRANDS[brand] ?? brand.charAt(0).toUpperCase() + brand.slice(1);
const cardName = (c: SavedCard) => `${brandName(c.brand)} •••• ${c.last4}`;
const expiry = (c: SavedCard) => `${String(c.exp_month).padStart(2, '0')}/${String(c.exp_year).slice(-2)}`;
const listed = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** Testing only (the server on Stripe test keys): save Stripe's test card in
 * one tap, or type one into Stripe's form. Never shown with live keys. */
function chooseTestCard(): Promise<'test-card' | 'card' | 'cancel'> {
  return new Promise((resolve) => {
    Alert.alert(
      'Test mode',
      'Payments are in test mode. Save Stripe’s test card in one tap, or enter one (4242 4242 4242 4242, any future date, any CVC).',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve('cancel') },
        { text: 'Enter a card', onPress: () => resolve('card') },
        { text: 'Add test card', onPress: () => resolve('test-card') },
      ],
      { cancelable: true, onDismiss: () => resolve('cancel') },
    );
  });
}

// Payment methods (docs/MONEY_RULES_DESIGN.md §11): the saved cards Stripe
// keeps for the customer. The default pays while they're away — regular
// bookings, Book for me; a card is added here without paying, or saved the
// first time they pay in the app.
export default function PaymentMethodsScreen() {
  const bottomInset = useBottomInset();
  const appAlert = useAppAlert();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [data, setData] = useState<SavedCards | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback((): Promise<SavedCards | null> => SkoFyApi.payments.cards()
    .then((d) => { setData(d); setFailed(false); return d; })
    .catch(() => { setFailed(true); return null; }), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const refreshControl = usePullRefresh(load);

  const act = async (key: string, run: () => Promise<SavedCards>, failTitle: string) => {
    setBusy(key);
    try {
      setData(await run());
    } catch (err: any) {
      appAlert.show('error', failTitle, err?.message ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const addCard = async () => {
    // The server's say (its test keys), not the app's: only then is the test card accepted.
    if (data?.test_cards) {
      const way = await chooseTestCard();
      if (way === 'cancel') return;
      if (way === 'test-card') return act('add', () => SkoFyApi.payments.addTestCard(), 'Card not added');
    }
    setBusy('add');
    try {
      const setup = await SkoFyApi.payments.startAddingCard();
      const { error: initError } = await initPaymentSheet({
        merchantDisplayName: 'Dodorez',
        customerId: setup.stripe_customer_id,
        customerEphemeralKeySecret: setup.ephemeral_key_secret,
        setupIntentClientSecret: setup.setup_intent_client_secret,
        returnURL: 'skofycustomerapp://stripe-redirect',
        appearance: SKOFY_PAYMENT_SHEET_APPEARANCE,
        primaryButtonLabel: 'Save card',
      });
      if (initError) throw new Error(initError.message);
      const { error } = await presentPaymentSheet();
      if (error) {
        if (error.code !== 'Canceled') appAlert.show('error', 'Card not added', error.message);
        return;
      }
      const now = await load();
      // The only card pays while they're away; otherwise their default still does.
      const only = (now?.cards.length ?? 0) <= 1;
      appAlert.show('success', 'Card saved', only
        ? 'You can use it at checkout, and it pays while you’re away — regular bookings and Book for me.'
        : 'You can pick it at checkout. Tap “Make default” to have it pay while you’re away.', undefined, 3000);
    } catch (err: any) {
      appAlert.show('error', 'Card not added', err?.message ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const confirmRemove = (card: SavedCard) => {
    const others = (data?.cards ?? []).filter((c) => c.id !== card.id && !c.expired);
    const reliesOn = data?.relies_on ?? [];
    let message = 'Payments already made with it aren’t affected.';
    if (card.default && others.length === 0 && reliesOn.length > 0) {
      message = `This card pays for ${listed(reliesOn)} while you’re away. Without a card, you’ll be asked to pay each time.`;
    } else if (card.default && others.length > 0) {
      message = `${cardName(others[0])} will pay instead while you’re away. ${message}`;
    }
    appAlert.show('warning', `Remove ${cardName(card)}?`, message, [
      { text: 'Keep', variant: 'secondary' },
      { text: 'Remove', variant: 'destructive', onPress: () => act(card.id, () => SkoFyApi.payments.removeCard(card.id), 'Card not removed') },
    ]);
  };

  const cards = data?.cards ?? [];
  return (
    <ThemedView style={s.container}>
      <StatusBar barStyle="dark-content" />
      <View style={s.header}>
        <TouchableOpacity style={s.back} onPress={() => router.back()} accessibilityLabel="Back">
          <ChevronLeft size={24} color="#111827" />
        </TouchableOpacity>
        <ThemedText style={s.headerTitle}>Payment methods</ThemedText>
      </View>
      {!data && !failed ? <ActivityIndicator style={{ marginTop: 40 }} color="#111827" /> : (
        <ScrollView refreshControl={refreshControl} contentContainerStyle={padBottom([s.body, { paddingBottom: 24 }], bottomInset)}>
          {failed && !data && (
            <ThemedText style={s.muted}>Couldn’t load your cards. Pull down to try again.</ThemedText>
          )}
          {data && cards.length === 0 && (
            <View style={s.empty}>
              <View style={s.emptyIcon}><CreditCard size={26} color="#111827" /></View>
              <ThemedText style={s.emptyTitle}>No saved cards</ThemedText>
              <ThemedText style={[s.muted, { textAlign: 'center' }]}>
                Add one now, or it’s saved the first time you pay in the app. A saved card lets regular bookings and Book
                for me pay while you’re away.
              </ThemedText>
            </View>
          )}
          {cards.map((card) => (
            <View key={card.id} style={[s.card, card.default && s.cardDefault]}>
              <View style={s.row}>
                <View style={s.brandIcon}><CreditCard size={20} color="#111827" /></View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={s.cardTitle}>{cardName(card)}</ThemedText>
                  <ThemedText style={[s.muted, card.expired && { color: '#B91C1C' }]}>
                    {card.expired ? `Expired ${expiry(card)}` : `Expires ${expiry(card)}`}
                  </ThemedText>
                </View>
                {card.default && (
                  <View style={s.badge}><ThemedText style={s.badgeText}>Default</ThemedText></View>
                )}
              </View>
              {card.default && (
                <ThemedText style={s.muted}>Pays while you’re away — regular bookings and Book for me.</ThemedText>
              )}
              {busy === card.id ? <ActivityIndicator color="#111827" /> : (
                <View style={s.row}>
                  {!card.default && !card.expired && (
                    <TouchableOpacity style={s.secondary} disabled={!!busy}
                      onPress={() => act(card.id, () => SkoFyApi.payments.makeCardDefault(card.id), 'Not changed')}>
                      <ThemedText style={s.secondaryText}>Make default</ThemedText>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={s.secondary} disabled={!!busy} onPress={() => confirmRemove(card)}>
                    <ThemedText style={[s.secondaryText, { color: '#B91C1C' }]}>Remove</ThemedText>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
          {data && (
            <TouchableOpacity style={[s.primary, !!busy && { opacity: 0.6 }]} disabled={!!busy} onPress={addCard}
              accessibilityLabel="Add a card">
              {busy === 'add' ? <ActivityIndicator color="#111827" /> : (
                <>
                  <Plus size={18} color="#111827" />
                  <ThemedText style={s.primaryText}>Add a card</ThemedText>
                </>
              )}
            </TouchableOpacity>
          )}
          <View style={s.secure}>
            <Lock size={13} color="#6B7280" />
            <ThemedText style={[s.muted, { flex: 1 }]}>
              Cards are kept by Stripe, our payment provider. Dodorez never sees or stores your full card number.
            </ThemedText>
          </View>
        </ScrollView>
      )}
      {appAlert.element}
    </ThemedView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 56, paddingHorizontal: 16, paddingBottom: 12 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  headerTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.poppinsBold, color: '#111827' },
  body: { paddingHorizontal: 16, gap: 12 },
  card: { padding: 16, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB', gap: 10 },
  cardDefault: { borderColor: '#FFCE48' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: {
    width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F4F6',
  },
  cardTitle: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.poppinsBold, color: '#111827' },
  muted: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: '#ECFDF5' },
  badgeText: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#059669' },
  secondary: { flex: 1, paddingVertical: 11, borderRadius: 12, alignItems: 'center', backgroundColor: '#F3F4F6' },
  secondaryText: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 14, borderRadius: 14, backgroundColor: '#FFCE48', marginTop: 4,
  },
  primaryText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  empty: {
    alignItems: 'center', gap: 8, padding: 24, borderRadius: 16, backgroundColor: '#FFFFFF',
    borderWidth: 1, borderColor: '#E5E7EB',
  },
  emptyIcon: {
    width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF7D6',
  },
  emptyTitle: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.poppinsBold, color: '#111827' },
  secure: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 4 },
});
