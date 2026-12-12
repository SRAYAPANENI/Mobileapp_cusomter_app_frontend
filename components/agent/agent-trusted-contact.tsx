import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { US_PHONE_INPUT_MAX, UsPhonePrefix, formatUsPhone, isUsPhone, usPhoneDigits } from '@/components/us-phone-prefix';
import { Fonts } from '@/constants/theme';
import { AgentTestText, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { BadgeCheck, FlaskConical, KeyRound, RefreshCw } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import type { AutonomyDraft } from './agent-autonomy-form';

// Someone at home (docs/AI_CUSTOMER_AGENT_DESIGN.md §14). The agent never
// answers a job's code; a person the customer trusts gets a link when it's
// issued and sees the code once they say they're at the door. Their number
// counts only once they've confirmed it: Dodorez texts them a code and the
// customer types in what they read back — sent and confirmed here, straight
// away. Removing them, and "text them every code", wait for Save like the rest.

type Step = 'show' | 'enter' | 'code';

const CODE_DIGITS = 6;

export function AgentTrustedContact({ a, disabled }: { a: AutonomyDraft; disabled?: boolean }) {
  const { autonomy, draft, set, adoptContact } = a;
  const confirmed = !!autonomy?.contact_agreed && !!autonomy.contact_phone
    && draft?.contactPhone === autonomy.contact_phone;
  const [step, setStep] = useState<Step>(confirmed ? 'show' : 'enter');
  // A number saved before it had to be confirmed is filled in, one tap from its code.
  const [name, setName] = useState(() => (confirmed ? '' : autonomy?.contact_name ?? ''));
  const [digits, setDigits] = useState(() => (confirmed ? '' : usPhoneDigits(autonomy?.contact_phone ?? '')));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [testTexts, setTestTexts] = useState<AgentTestText[]>([]);

  const startEntering = useCallback(() => {
    setName(''); setDigits(''); setCode(''); setProblem(null);
    setStep('enter');
  }, []);

  // Confirmed or not from outside the card — Undo after Remove brings them back.
  useEffect(() => {
    setStep((now) => (confirmed ? (now === 'code' ? now : 'show') : (now === 'show' ? 'enter' : now)));
  }, [confirmed]);

  const loadTestTexts = useCallback(async () => {
    if (!autonomy?.test_texts) return;
    try { setTestTexts(await SkoFyApi.agent.testTexts()); } catch { /* a test aid: nothing to tell */ }
  }, [autonomy?.test_texts]);
  useEffect(() => { loadTestTexts(); }, [loadTestTexts]);

  if (!autonomy || !draft) return null;

  const sendCode = async () => {
    if (!name.trim()) { setProblem('Add their name, so they know who is asking.'); return; }
    if (!isUsPhone(digits)) { setProblem('Enter their 10-digit US mobile number.'); return; }
    setBusy(true); setProblem(null);
    try {
      await SkoFyApi.agent.sendContactCode(name.trim(), `+1${digits}`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCode('');
      setStep('code');
      loadTestTexts();
    } catch (err: any) {
      setProblem(err?.message ?? 'Not sent — please try again.');
    } finally { setBusy(false); }
  };

  const confirm = async () => {
    if (code.length !== CODE_DIGITS) { setProblem(`Enter the ${CODE_DIGITS}-digit code they got.`); return; }
    setBusy(true); setProblem(null);
    try {
      adoptContact(await SkoFyApi.agent.confirmContact(code));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setStep('show');
    } catch (err: any) {
      setProblem(err?.message ?? 'Not confirmed — please try again.');
    } finally { setBusy(false); }
  };

  const remove = () => {
    Haptics.selectionAsync().catch(() => {});
    set({ contactName: '', contactPhone: '', textCodes: false });
    startEntering();
  };

  const first = (draft.contactName || name).trim().split(/\s+/)[0] || 'them';

  return (
    <View style={s.card}>
      <View style={s.head}>
        <KeyRound size={18} color="#111827" />
        <View style={{ flex: 1 }}>
          <ThemedText style={s.title}>Someone at home</ThemedText>
          <ThemedText style={s.muted}>
            {"Your agent never answers a job's code — it proves someone you trust is there. When the provider arrives, they get a link: once they say they're at the door, it shows them the code and tells you."}
          </ThemedText>
        </View>
      </View>

      {step === 'show' && confirmed && (
        <View style={s.person}>
          <View style={s.avatar}><ThemedText style={s.avatarText}>{(draft.contactName || '?').slice(0, 1).toUpperCase()}</ThemedText></View>
          <View style={{ flex: 1 }}>
            <ThemedText style={s.personName} numberOfLines={1}>{draft.contactName}</ThemedText>
            <View style={s.confirmedRow}>
              <BadgeCheck size={13} color="#15803D" />
              <ThemedText style={s.confirmed}>{formatUsPhone(usPhoneDigits(draft.contactPhone))} · Confirmed</ThemedText>
            </View>
          </View>
          <TouchableOpacity onPress={startEntering} disabled={disabled} hitSlop={8} accessibilityRole="button">
            <ThemedText style={s.link}>Change</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity onPress={remove} disabled={disabled} hitSlop={8} accessibilityRole="button">
            <ThemedText style={[s.link, s.linkDanger]}>Remove</ThemedText>
          </TouchableOpacity>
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
          {!!autonomy.contact_phone && !autonomy.contact_agreed && usPhoneDigits(autonomy.contact_phone) === digits && (
            <ThemedText style={s.warn}>Confirm this number to use it — they get a code to read back to you.</ThemedText>
          )}
          <TouchableOpacity style={[s.button, (disabled || busy) && s.buttonOff]} onPress={sendCode} disabled={disabled || busy}
            accessibilityRole="button">
            {busy ? <ActivityIndicator color="#111827" /> : <ThemedText style={s.buttonText}>Text them a code</ThemedText>}
          </TouchableOpacity>
          <ThemedText style={s.hint}>
            {"They get one text asking if it's OK, with a code to read back to you. Nothing else until a provider arrives."}
          </ThemedText>
          {confirmed && (
            <TouchableOpacity onPress={() => { setStep('show'); setProblem(null); }} hitSlop={8}>
              <ThemedText style={s.link}>Keep {draft.contactName.split(/\s+/)[0]}</ThemedText>
            </TouchableOpacity>
          )}
        </View>
      )}

      {step === 'code' && (
        <View style={s.form}>
          <ThemedText style={s.body}>
            We texted {formatUsPhone(digits)} a {CODE_DIGITS}-digit code. Ask {name.trim().split(/\s+/)[0] || 'them'} to read it to you.
          </ThemedText>
          <TextInput style={[s.input, s.codeInput]} value={code}
            onChangeText={(t) => { setCode(t.replace(/\D/g, '').slice(0, CODE_DIGITS)); setProblem(null); }}
            placeholder="••••••" placeholderTextColor="#D1D5DB" keyboardType="number-pad" maxLength={CODE_DIGITS}
            autoComplete="off" textContentType="oneTimeCode" editable={!busy} accessibilityLabel="Their code" />
          <TouchableOpacity style={[s.button, busy && s.buttonOff]} onPress={confirm} disabled={busy} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#111827" /> : <ThemedText style={s.buttonText}>Confirm {name.trim().split(/\s+/)[0] || 'them'}</ThemedText>}
          </TouchableOpacity>
          <View style={s.row}>
            <TouchableOpacity onPress={sendCode} disabled={busy} hitSlop={8}><ThemedText style={s.link}>Send again</ThemedText></TouchableOpacity>
            <TouchableOpacity onPress={() => { setStep('enter'); setProblem(null); }} disabled={busy} hitSlop={8}>
              <ThemedText style={s.link}>Change number</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {!!problem && <ThemedText style={s.error}>{problem}</ThemedText>}

      <View style={[s.switchRow, s.divider]}>
        <ThemedText style={[s.title, { flex: 1 }]}>{`Text ${confirmed ? first : 'them'} every job's code`}</ThemedText>
        <Switch value={draft.textCodes} onValueChange={(v) => set({ textCodes: v })} disabled={disabled || !confirmed}
          trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Text them every job's code" />
      </View>
      <ThemedText style={s.hint}>
        {confirmed ? "Or choose job by job, from each job's card." : 'Confirm their number first.'}
      </ThemedText>

      {autonomy.test_texts && <TestTexts texts={testTexts} onRefresh={loadTestTexts} />}
    </View>
  );
}

/** A test server sends no texts: what the person would have got, links tappable,
 *  so the whole flow can be played from this phone. */
function TestTexts({ texts, onRefresh }: { texts: AgentTestText[]; onRefresh: () => void }) {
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
        ? <ThemedText style={s.testBody}>What your person would get shows up here.</ThemedText>
        : texts.slice(0, 3).map((t) => (
          <View key={t.at} style={s.testText}>
            <ThemedText style={s.testMeta}>To {formatUsPhone(usPhoneDigits(t.to))} · {new Date(t.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</ThemedText>
            <ThemedText style={s.testBody}>
              {t.body.split(/(https?:\/\/\S+)/).map((part, i) => (/^https?:\/\//.test(part)
                ? <ThemedText key={i} style={s.testLink} onPress={() => Linking.openURL(part)}>{part}</ThemedText>
                : part))}
            </ThemedText>
          </View>
        ))}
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
  body: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppins, color: '#374151' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF' },
  warn: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#B45309' },
  error: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#DC2626' },
  form: { gap: 10 },
  input: {
    borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827',
  },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  prefix: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10 },
  prefixText: { fontSize: 14, lineHeight: 19, color: '#111827' },
  codeInput: { fontSize: 22, lineHeight: 28, letterSpacing: 8, textAlign: 'center', fontFamily: Fonts.poppinsSemiBold },
  button: { backgroundColor: '#FFCE48', borderRadius: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', minHeight: 46 },
  buttonOff: { opacity: 0.6 },
  buttonText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  link: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  linkDanger: { color: '#DC2626' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F9FAFB', borderRadius: 14, padding: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  personName: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  confirmedRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  confirmed: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#15803D' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 10 },
  test: { backgroundColor: '#F5F3FF', borderRadius: 12, padding: 10, gap: 8 },
  testHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  testTitle: { flex: 1, fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#6D28D9' },
  testText: { gap: 2 },
  testMeta: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsMedium, color: '#7C3AED' },
  testBody: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#4C1D95' },
  testLink: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB', textDecorationLine: 'underline' },
});
