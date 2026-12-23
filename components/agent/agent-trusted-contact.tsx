import { useSpeak } from '@/services/agentName';
import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { US_PHONE_INPUT_MAX, UsPhonePrefix, formatUsPhone, isUsPhone, usPhoneDigits } from '@/components/us-phone-prefix';
import { Fonts } from '@/constants/theme';
import { AgentAutonomy, AgentTestText, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { BadgeCheck, Clock3, DoorClosed, FlaskConical, KeyRound, RefreshCw } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import type { AutonomyDraft } from './agent-autonomy-form';

// Someone at home (docs/AI_CUSTOMER_AGENT_DESIGN.md §14). The agent never
// answers a job's code; a person the customer trusts is texted it when the
// provider arrives. Adding them sends one text asking — they count once they
// reply YES (no links, no codes to read back: both look like scams). Asking
// happens straight away; removing them and "text them every code" wait for
// Save like the rest.

type Step = 'show' | 'waiting' | 'enter';

// While waiting for their YES, look again this often (a push says so too).
const WAITING_POLL_MS = 15000;

const firstOf = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || '';

export function AgentTrustedContact({ a, disabled }: { a: AutonomyDraft; disabled?: boolean }) {
  const speak = useSpeak();
  const { autonomy, draft, set, adoptContact } = a;
  const same = !!autonomy?.contact_phone && draft?.contactPhone === autonomy.contact_phone;
  const agreed = same && !!autonomy?.contact_agreed;
  const waiting = same && !agreed && !!autonomy?.contact_pending;
  const [changing, setChanging] = useState(false);
  const step: Step = changing ? 'enter' : agreed ? 'show' : waiting ? 'waiting' : 'enter';

  // A number saved before people had to agree is filled in, one tap from asking.
  const [name, setName] = useState(() => (agreed || waiting ? '' : autonomy?.contact_name ?? ''));
  const [digits, setDigits] = useState(() => (agreed || waiting ? '' : usPhoneDigits(autonomy?.contact_phone ?? '')));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [testTexts, setTestTexts] = useState<AgentTestText[]>([]);

  const loadTestTexts = useCallback(async () => {
    if (!autonomy?.test_texts) return;
    try { setTestTexts(await SkoFyApi.agent.testTexts()); } catch { /* a test aid: nothing to tell */ }
  }, [autonomy?.test_texts]);
  useEffect(() => { loadTestTexts(); }, [loadTestTexts]);

  // Waiting for their YES: see it arrive without leaving the screen.
  useEffect(() => {
    if (step !== 'waiting') return;
    const timer = setInterval(async () => {
      try {
        const now = await SkoFyApi.agent.getAutonomy();
        if (now.contact_agreed) adoptContact(now);
      } catch { /* next time */ }
    }, WAITING_POLL_MS);
    return () => clearInterval(timer);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!autonomy || !draft) return null;

  const kept = (now: AgentAutonomy) => {
    adoptContact(now);
    setChanging(false);
    setProblem(null);
    loadTestTexts();
  };

  const ask = async (who = name, number = digits) => {
    if (!who.trim()) { setProblem('Please enter their name.'); return; }
    if (!isUsPhone(number)) { setProblem('Enter their 10-digit US mobile number.'); return; }
    setBusy(true); setProblem(null);
    try {
      kept(await SkoFyApi.agent.askContact(who.trim(), `+1${number}`));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err: any) {
      setProblem(err?.message ?? 'Message not sent. Please try again.');
    } finally { setBusy(false); }
  };

  const playReply = async (body: string) => {
    setBusy(true); setProblem(null);
    try { kept(await SkoFyApi.agent.testReply(body)); } catch (err: any) {
      setProblem(err?.message ?? 'Message not sent. Please try again.');
    } finally { setBusy(false); }
  };

  const change = () => { setName(''); setDigits(''); setProblem(null); setChanging(true); };

  const remove = () => {
    Haptics.selectionAsync().catch(() => {});
    set({ contactName: '', contactPhone: '', textCodes: false });
    setName(''); setDigits(''); setChanging(false);
  };

  const first = firstOf(draft.contactName) || 'them';
  const savedNumber = formatUsPhone(usPhoneDigits(draft.contactPhone));

  return (
    <View style={s.card}>
      <View style={s.head}>
        <KeyRound size={18} color="#111827" />
        <View style={{ flex: 1 }}>
          <ThemedText style={s.title}>Trusted contact</ThemedText>
          <ThemedText style={s.muted}>
            {speak("Your agent never gives a provider the start code itself, because the code confirms that someone you trust is present. When the provider arrives, your contact receives the code by text and gives it to them in person.")}
          </ThemedText>
        </View>
      </View>

      {step === 'show' && (
        <View style={s.person}>
          <View style={s.avatar}><ThemedText style={s.avatarText}>{(draft.contactName || '?').slice(0, 1).toUpperCase()}</ThemedText></View>
          <View style={{ flex: 1 }}>
            <ThemedText style={s.personName} numberOfLines={1}>{draft.contactName}</ThemedText>
            <View style={s.stateRow}>
              <BadgeCheck size={13} color="#15803D" />
              <ThemedText style={s.agreed}>{savedNumber} · Confirmed</ThemedText>
            </View>
          </View>
          <TouchableOpacity onPress={change} disabled={disabled} hitSlop={8} accessibilityRole="button">
            <ThemedText style={s.link}>Change</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity onPress={remove} disabled={disabled} hitSlop={8} accessibilityRole="button">
            <ThemedText style={[s.link, s.linkDanger]}>Remove</ThemedText>
          </TouchableOpacity>
        </View>
      )}

      {step === 'waiting' && (
        <View style={s.form}>
          <View style={s.person}>
            <View style={[s.avatar, s.avatarWaiting]}><Clock3 size={16} color="#B45309" /></View>
            <View style={{ flex: 1 }}>
              <ThemedText style={s.personName} numberOfLines={1}>{draft.contactName}</ThemedText>
              <ThemedText style={s.waiting}>{savedNumber} · Awaiting reply</ThemedText>
            </View>
          </View>
          <ThemedText style={s.body}>
            {`We've sent ${first} a text. They'll be added once they reply YES, and we'll notify you.`}
          </ThemedText>
          <View style={s.row}>
            <TouchableOpacity onPress={() => ask(draft.contactName, usPhoneDigits(draft.contactPhone))} disabled={busy || disabled} hitSlop={8}>
              <ThemedText style={s.link}>Resend</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity onPress={change} disabled={busy || disabled} hitSlop={8}>
              <ThemedText style={s.link}>Choose someone else</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity onPress={remove} disabled={busy || disabled} hitSlop={8}>
              <ThemedText style={[s.link, s.linkDanger]}>Remove</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {step === 'enter' && (
        <View style={s.form}>
          <TextInput style={s.input} value={name} onChangeText={(t) => { setName(t); setProblem(null); }}
            placeholder="Their name" placeholderTextColor="#9CA3AF" maxLength={80} editable={!disabled && !busy}
            autoCapitalize="words" accessibilityLabel="Their name" />
          <View style={s.phoneRow}>
            <UsPhonePrefix style={s.prefix} textStyle={s.prefixText} />
            <TextInput style={[s.input, { flex: 1 }]} value={formatUsPhone(digits)}
              onChangeText={(t) => { setDigits(usPhoneDigits(t)); setProblem(null); }}
              placeholder="(555) 123-4567" placeholderTextColor="#9CA3AF" keyboardType="phone-pad"
              autoComplete="tel-national" textContentType="telephoneNumber" maxLength={US_PHONE_INPUT_MAX}
              editable={!disabled && !busy} accessibilityLabel="Their mobile number" />
          </View>
          <TouchableOpacity style={[s.button, (disabled || busy) && s.buttonOff]} onPress={() => ask()} disabled={disabled || busy}
            accessibilityRole="button">
            {busy ? <ActivityIndicator color="#111827" /> : <ThemedText style={s.buttonText}>Send request by text</ThemedText>}
          </TouchableOpacity>
          <ThemedText style={s.hint}>
            {"They'll receive one text explaining who is asking, and can reply YES to agree. We won't text them again until a provider arrives."}
          </ThemedText>
          {changing && (
            <TouchableOpacity onPress={() => { setChanging(false); setProblem(null); }} hitSlop={8}>
              <ThemedText style={s.link}>Keep {first}</ThemedText>
            </TouchableOpacity>
          )}
        </View>
      )}

      {!!problem && <ThemedText style={s.error}>{problem}</ThemedText>}

      <View style={[s.switchRow, s.divider]}>
        <ThemedText style={[s.title, { flex: 1 }]}>{`Text ${agreed ? first : 'them'} the code for every job`}</ThemedText>
        <Switch value={draft.textCodes} onValueChange={(v) => set({ textCodes: v })} disabled={disabled || !agreed}
          trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Text them the code for every job" />
      </View>
      <ThemedText style={s.hint}>
        {agreed ? "Or choose for each job individually, from its card." : 'Available once they reply YES.'}
      </ThemedText>

      <View style={[s.switchRow, s.divider]}>
        <DoorClosed size={18} color="#111827" />
        <ThemedText style={[s.title, { flex: 1 }]}>Allow outdoor work and deliveries when nobody is home</ThemedText>
        <Switch value={draft.nobodyHome} onValueChange={(v) => set({ nobodyHome: v })} disabled={disabled}
          trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
          accessibilityLabel="Nobody will be home for outdoor work and deliveries" />
      </View>
      <ThemedText style={s.hint}>
        {draft.nobodyHome
          ? "Jobs such as lawn care, window cleaning and deliveries start with Nobody will be home turned on. No code is needed: the provider photographs their arrival and the finished work, and you have 24 hours to review before payment is released. You can change this on any job until the provider arrives. Work inside your home still requires you or your trusted contact."
          : "For work that doesn't require anyone to let the provider in, turn on Nobody will be home for that job, or here for every eligible job. The provider's photos replace the start code."}
      </ThemedText>
      {autonomy.test_texts && (
        <TestTexts texts={testTexts} onRefresh={loadTestTexts} waiting={step === 'waiting'} busy={busy} onReply={playReply} />
      )}
    </View>
  );
}

/** A test server sends no texts: what the person would have got, and a stand-in
 *  for their reply, so the whole flow can be played from this phone. */
function TestTexts({ texts, onRefresh, waiting, busy, onReply }: {
  texts: AgentTestText[]; onRefresh: () => void; waiting: boolean; busy: boolean; onReply: (body: string) => void;
}) {
  return (
    <View style={s.test}>
      <View style={s.testHead}>
        <FlaskConical size={14} color="#6D28D9" />
        <ThemedText style={s.testTitle}>{"Test server — texts aren't sent"}</ThemedText>
        <TouchableOpacity onPress={onRefresh} hitSlop={10} accessibilityRole="button" accessibilityLabel="Refresh texts">
          <RefreshCw size={14} color="#6D28D9" />
        </TouchableOpacity>
      </View>
      {texts.length === 0
        ? <ThemedText style={s.testBody}>Texts your contact would receive appear here.</ThemedText>
        : texts.slice(0, 4).map((t) => (
          <View key={`${t.at}-${t.from_them ? 'in' : 'out'}`} style={[s.bubble, t.from_them && s.bubbleThem]}>
            <ThemedText style={s.testMeta}>
              {t.from_them ? 'They replied' : `To ${formatUsPhone(usPhoneDigits(t.to))}`} · {new Date(t.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </ThemedText>
            <ThemedText style={s.testBody}>{t.body}</ThemedText>
          </View>
        ))}
      {waiting && (
        <View style={s.row}>
          <TouchableOpacity style={s.testButton} onPress={() => onReply('YES')} disabled={busy}>
            <ThemedText style={s.testButtonText}>Reply YES as them</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity style={s.testButton} onPress={() => onReply('STOP')} disabled={busy}>
            <ThemedText style={s.testButtonText}>Reply STOP</ThemedText>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  title: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  body: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#374151' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF' },
  error: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#DC2626' },
  form: { gap: 10 },
  input: {
    borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827',
  },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  prefix: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10 },
  prefixText: { fontSize: 14, lineHeight: 19, color: '#111827' },
  button: { backgroundColor: '#FFCE48', borderRadius: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', minHeight: 46 },
  buttonOff: { opacity: 0.6 },
  buttonText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  link: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  linkDanger: { color: '#DC2626' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F9FAFB', borderRadius: 14, padding: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  avatarWaiting: { backgroundColor: '#FFFBEB' },
  avatarText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  personName: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  agreed: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#15803D' },
  waiting: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#B45309' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 10 },
  test: { backgroundColor: '#F5F3FF', borderRadius: 12, padding: 10, gap: 8 },
  testHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  testTitle: { flex: 1, fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#6D28D9' },
  bubble: { gap: 2, backgroundColor: '#fff', borderRadius: 10, padding: 8, marginRight: 24 },
  bubbleThem: { backgroundColor: '#EDE9FE', marginRight: 0, marginLeft: 24 },
  testMeta: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsMedium, color: '#7C3AED' },
  testBody: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#4C1D95' },
  testButton: { flex: 1, borderRadius: 10, paddingVertical: 9, alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDD6FE' },
  testButtonText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#6D28D9' },
});
