import { Popup, PopupCard } from '@/components/popup';
import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { useButtonRowFit } from '@/hooks/use-button-row-fit';
import { AgentPatience, AgentSettings, SkoFyApi } from '@/services/api';
import { Sparkles } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

const MAX_WISHES = 500;
const RATINGS: { value: number | null; label: string }[] = [
  { value: null, label: 'Any' },
  { value: 4, label: '4.0★ +' },
  { value: 4.5, label: '4.5★ +' },
];

// Presets: how long it waits for better applicants (app/domain/customer_agent.py PATIENCE_WINDOWS).
const PATIENCE: { value: AgentPatience; title: string; detail: string }[] = [
  { value: 'FAST', title: 'Fastest', detail: 'Picks quickly. Good for urgent jobs.' },
  { value: 'BALANCED', title: 'Balanced', detail: 'Waits a little for better people, then picks.' },
  { value: 'BEST', title: 'Best match', detail: 'Waits longest for the strongest applicant.' },
];

interface Props {
  visible: boolean;
  onClose: () => void;
  /** After a save: the settings as kept. */
  onSaved?: (settings: AgentSettings) => void;
  onMessage: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

// The customer's hiring agent (docs/AI_CUSTOMER_AGENT_DESIGN.md §6): on or
// off, what matters to them in their own words, and a minimum rating. It
// suggests whom to hire; it never hires or pays on its own.
export function AgentSettingsSheet({ visible, onClose, onSaved, onMessage }: Props) {
  const fit = useButtonRowFit();
  const [loaded, setLoaded] = useState(false);
  // Couldn't read their settings: nothing may be saved, or the defaults on
  // screen would overwrite what they set before.
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [enabled, setEnabled] = useState(false);
  const [wishes, setWishes] = useState('');
  const [minRating, setMinRating] = useState<number | null>(null);
  const [patience, setPatience] = useState<AgentPatience>('BALANCED');
  const [byProfession, setByProfession] = useState<Record<string, 'OFF' | 'SUGGEST'>>({});
  const [professions, setProfessions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setLoaded(false);
    setLoadFailed(false);
    setRefusal(null);
    SkoFyApi.agent.getSettings()
      .then((s) => {
        setEnabled(s.enabled);
        setWishes(s.wishes ?? '');
        setMinRating(s.min_rating);
        setPatience(s.patience ?? 'BALANCED');
        setByProfession(s.by_profession ?? {});
        setProfessions(s.professions ?? []);
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoaded(true));
  }, [visible, attempt]);

  const save = async () => {
    setSaving(true);
    setRefusal(null);
    try {
      const kept = await SkoFyApi.agent.updateSettings({
        enabled, wishes: wishes.trim() || null, min_rating: minRating, patience, by_profession: byProfession,
      });
      onSaved?.(kept);
      onMessage('success', kept.enabled ? 'Your agent is on' : 'Your agent is off',
        kept.enabled
          ? "It will look at your applicants and suggest whom to hire. You'll get a notification; hiring is still your tap."
          : "It won't suggest anyone. You can turn it on again any time.");
      onClose();
    } catch (err: any) {
      // A wish it can't act on (e.g. choosing by gender) comes back as the reason.
      if (err?.error_code === 'BAD_REQUEST') setRefusal(err.message);
      else onMessage('error', 'Not saved', err?.message ?? 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // "Best match" also asks for 4.5★ and up, unless the customer chose a bar already.
  const choosePatience = (value: AgentPatience) => {
    setPatience(value);
    if (value === 'BEST' && minRating == null) setMinRating(4.5);
  };
  const toggleProfession = (name: string, on: boolean) => setByProfession((prev) => {
    const next = { ...prev };
    if (on) delete next[name]; else next[name] = 'OFF';
    return next;
  });

  return (
    <Popup closeOn={saving ? 'none' : 'back'} visible={visible} transparent animationType="fade" onClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={s.overlay}>
        <PopupCard style={s.sheet}>
          <ScrollView style={s.scroll} contentContainerStyle={s.scrollBody} keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
          <View style={s.row}>
            <View style={s.badge}><Sparkles size={16} color="#111827" /></View>
            <ThemedText style={s.title}>Your hiring agent</ThemedText>
          </View>
          <ThemedText style={s.muted}>
            Busy? Your agent weighs each applicant as they come in and tells you who looks right, and why. You
            still hire with one tap.
          </ThemedText>

          {!loaded ? (
            <ActivityIndicator color="#FFCE48" style={{ marginVertical: 24 }} />
          ) : loadFailed ? (
            <View style={s.failed}>
              <ThemedText style={s.muted}>{"We couldn't load your agent's settings. Check your connection and try again."}</ThemedText>
              <TouchableOpacity style={s.retry} onPress={() => setAttempt((n) => n + 1)} accessibilityRole="button">
                <ThemedText style={s.secondaryText}>Try again</ThemedText>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={[s.row, s.toggleRow]}>
                <ThemedText style={s.toggleLabel}>Suggest whom to hire</ThemedText>
                <Switch value={enabled} onValueChange={setEnabled} disabled={saving}
                  trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
                  accessibilityLabel="Suggest whom to hire" />
              </View>

              <ThemedText style={s.label}>How should it choose?</ThemedText>
              {PATIENCE.map((p) => {
                const on = patience === p.value;
                return (
                  <TouchableOpacity key={p.value} style={[s.preset, on && s.presetOn]} onPress={() => choosePatience(p.value)}
                    disabled={saving} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <View style={[s.radio, on && s.radioOn]}>{on && <View style={s.radioDot} />}</View>
                    <View style={{ flex: 1 }}>
                      <ThemedText style={s.presetTitle}>{p.title}</ThemedText>
                      <ThemedText style={s.hint}>{p.detail}</ThemedText>
                    </View>
                  </TouchableOpacity>
                );
              })}

              <ThemedText style={s.label}>What matters to you</ThemedText>
              <TextInput style={[s.input, s.wishes, refusal && s.inputError]} multiline value={wishes}
                onChangeText={(t) => { setWishes(t); setRefusal(null); }} maxLength={MAX_WISHES}
                placeholder="e.g. Speed matters more than price. I like people who explain what they're doing."
                placeholderTextColor="#9CA3AF" editable={!saving} textAlignVertical="top" />
              <View style={s.between}>
                <ThemedText style={[s.hint, refusal && s.error]} numberOfLines={3}>
                  {refusal ?? 'About the work, timing, price or how they communicate.'}
                </ThemedText>
                <ThemedText style={s.hint}>{wishes.length}/{MAX_WISHES}</ThemedText>
              </View>

              <ThemedText style={s.label}>Lowest rating to suggest</ThemedText>
              <View style={s.row}>
                {RATINGS.map((r) => (
                  <TouchableOpacity key={r.label} style={[s.chip, minRating === r.value && s.chipOn]}
                    onPress={() => setMinRating(r.value)} disabled={saving}
                    accessibilityRole="radio" accessibilityState={{ selected: minRating === r.value }}>
                    <ThemedText style={s.chipText}>{r.label}</ThemedText>
                  </TouchableOpacity>
                ))}
              </View>
              <ThemedText style={s.hint}>New providers without reviews are still considered.</ThemedText>

              {professions.length > 0 && (
                <>
                  <ThemedText style={s.label}>Use it for</ThemedText>
                  {professions.map((name) => {
                    const on = byProfession[name] !== 'OFF';
                    return (
                      <View key={name} style={[s.row, s.toggleRow]}>
                        <ThemedText style={s.professionName} numberOfLines={1}>{name}</ThemedText>
                        <Switch value={on} onValueChange={(v) => toggleProfession(name, v)} disabled={saving || !enabled}
                          trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
                          accessibilityLabel={`Use the agent for ${name}`} />
                      </View>
                    );
                  })}
                  <ThemedText style={s.hint}>Turned off: you choose yourself for that kind of job.</ThemedText>
                </>
              )}
            </>
          )}
          </ScrollView>

          <View style={[s.row, fit.row, { marginTop: 6 }]}>
            <TouchableOpacity style={[s.secondary, fit.button]} onPress={onClose} disabled={saving}>
              <ThemedText onTextLayout={fit.onLabelLayout} style={s.secondaryText}>Cancel</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity style={[[s.primary, (!loaded || loadFailed || saving) && { opacity: 0.5 }], fit.button]}
              disabled={!loaded || loadFailed || saving} onPress={save}>
              {saving ? <ActivityIndicator color="#111827" />
                : <ThemedText onTextLayout={fit.onLabelLayout} style={s.primaryText}>Save</ThemedText>}
            </TouchableOpacity>
          </View>
        </PopupCard>
      </KeyboardAvoidingView>
    </Popup>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, padding: 20, gap: 10, maxHeight: '90%' },
  scroll: { flexGrow: 0 },
  scrollBody: { gap: 10 },
  preset: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#E5E7EB' },
  presetOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  presetTitle: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#9CA3AF', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: '#111827' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#111827' },
  professionName: { flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  badge: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#FFCE48', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.poppinsBold, color: '#111827' },
  toggleRow: { justifyContent: 'space-between', paddingVertical: 4 },
  toggleLabel: { flex: 1, fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  label: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#374151', marginTop: 4 },
  muted: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF', flexShrink: 1 },
  error: { color: '#DC2626' },
  failed: { gap: 12, paddingVertical: 12 },
  retry: { alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#F3F4F6' },
  chip: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: '#E5E7EB' },
  chipOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  chipText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  input: {
    borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827',
  },
  wishes: { minHeight: 84, maxHeight: 140 },
  inputError: { borderColor: '#DC2626' },
  secondary: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: '#F3F4F6' },
  secondaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  primary: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
