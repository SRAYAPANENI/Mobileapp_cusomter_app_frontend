import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentPatience, AgentProfessionMode, AgentSettings, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Check, RefreshCw } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { PATIENCE_DETAIL, PATIENCE_LABEL } from './agent-format';
import type { AutonomyDraft } from './agent-autonomy-form';

const MAX_WISHES = 500;
const RATINGS: { value: number | null; label: string }[] = [
  { value: null, label: 'Any' },
  { value: 4, label: '4.0★ +' },
  { value: 4.5, label: '4.5★ +' },
];
const PATIENCES: AgentPatience[] = ['FAST', 'BALANCED', 'BEST'];
const MODES: { value: AgentProfessionMode; label: string }[] = [
  { value: 'OFF', label: 'Off' }, { value: 'SUGGEST', label: 'Suggest' }, { value: 'HIRE', label: 'Hands-off' },
];

interface DraftProps {
  settings: AgentSettings;
  /** Open jobs it's working on — what a change will re-check. */
  openJobs: number;
  onSaved: (kept: AgentSettings) => void;
  onMessage: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

type Draft = Pick<AgentSettings, 'enabled' | 'wishes' | 'min_rating' | 'patience' | 'by_profession'>;

const draftOf = (s: AgentSettings): Draft => ({
  enabled: s.enabled, wishes: s.wishes ?? '', min_rating: s.min_rating, patience: s.patience ?? 'BALANCED',
  by_profession: s.by_profession ?? {},
});

const same = (a: Draft, b: Draft) => a.enabled === b.enabled && (a.wishes ?? '').trim() === (b.wishes ?? '').trim()
  && a.min_rating === b.min_rating && a.patience === b.patience
  && JSON.stringify(a.by_profession) === JSON.stringify(b.by_profession);

export type AgentDraft = ReturnType<typeof useAgentDraft>;

// The settings being edited, held until "Save": saving mid-way re-checks every
// open job by the new rules, and the save bar says so before the customer
// commits to it. A hook, so the screen can pin the bar where it's always seen.
export function useAgentDraft({ settings, openJobs, onSaved, onMessage }: DraftProps) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings));
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => { setDraft(draftOf(settings)); setRefusal(null); }, [settings]);

  const saved = useMemo(() => draftOf(settings), [settings]);
  const dirty = !same(draft, saved);
  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setRefusal(null); };

  const undo = () => { setDraft(saved); setRefusal(null); };
  const wishesChanged = (draft.wishes ?? '').trim() !== (saved.wishes ?? '').trim() && !!(draft.wishes ?? '').trim();

  const save = async () => {
    setSaving(true);
    setRefusal(null);
    try {
      const kept = await SkoFyApi.agent.updateSettings({
        ...draft, wishes: (draft.wishes ?? '').trim() || null,
      } as AgentSettings);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSaved(kept);
      if (!kept.enabled) onMessage('info', 'Your agent is off', "It won't suggest anyone. Turn it on again any time.");
      else if (!settings.enabled) onMessage('success', 'Your agent is on', "It's looking at your open jobs now. You'll get a notification when it has a pick.");
      else if (openJobs > 0) onMessage('success', 'Saved', `Re-checking ${openJobs} open job${openJobs === 1 ? '' : 's'} with your new settings.`);
      else onMessage('success', 'Saved', 'Your next jobs will use these settings.');
    } catch (err: any) {
      // A wish it can't act on (e.g. choosing by gender) comes back as the reason.
      if (err?.error_code === 'BAD_REQUEST') setRefusal(err.message);
      else onMessage('error', 'Not saved', err?.message ?? 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return { settings, openJobs, draft, set, dirty, saving, refusal, undo, save, wishesChanged, notify: onMessage };
}

// How the agent chooses, for every job (each job can also have its own
// patience, or be paused, from its card).
export function AgentSettingsForm({ d, handsOffAvailable = false, bookSlot }: {
  d: AgentDraft; handsOffAvailable?: boolean;
  /** "Let it book for me" and its limits, right under the main switch. */
  bookSlot?: React.ReactNode;
}) {
  const { draft, set, saving, refusal, settings } = d;
  const professions = settings.professions ?? [];

  const choosePatience = (value: AgentPatience) => {
    Haptics.selectionAsync().catch(() => {});
    // "Best match" also asks for 4.5★ and up, unless a bar is already chosen.
    set(value === 'BEST' && draft.min_rating == null ? { patience: value, min_rating: 4.5 } : { patience: value });
  };
  const toggleProfession = (name: string, on: boolean) => setMode(name, on ? 'SUGGEST' : 'OFF');
  const setMode = (name: string, mode: AgentProfessionMode) => {
    Haptics.selectionAsync().catch(() => {});
    const next = { ...draft.by_profession };
    // Suggest is the default: not kept.
    if (mode === 'SUGGEST') delete next[name]; else next[name] = mode;
    set({ by_profession: next });
  };

  return (
    <View style={s.wrap}>
      <View style={s.card}>
        <View style={s.switchRow}>
          <View style={{ flex: 1 }}>
            <ThemedText style={s.cardTitle}>Your hiring agent</ThemedText>
            <ThemedText style={s.muted}>
              {handsOffAvailable
                ? 'It suggests whom to hire — or, for kinds of job you set to Hands-off, books them within your limits.'
                : 'It suggests whom to hire. It never hires or pays without your tap.'}
            </ThemedText>
          </View>
          <Switch value={draft.enabled} onValueChange={(v) => set({ enabled: v })} disabled={saving}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Suggest whom to hire" />
        </View>
      </View>

      {bookSlot}

      <ThemedText style={s.section}>How patient should it be?</ThemedText>
      <View style={s.card}>
        {PATIENCES.map((p, i) => {
          const on = draft.patience === p;
          return (
            <TouchableOpacity key={p} style={[s.preset, i > 0 && s.divider]} onPress={() => choosePatience(p)}
              disabled={saving} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <View style={[s.radio, on && s.radioOn]}>{on && <View style={s.radioDot} />}</View>
              <View style={{ flex: 1 }}>
                <ThemedText style={s.presetTitle}>{PATIENCE_LABEL[p]}</ThemedText>
                <ThemedText style={s.muted}>{PATIENCE_DETAIL[p]}</ThemedText>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <ThemedText style={s.section}>What matters to you</ThemedText>
      <View style={s.card}>
        <TextInput style={[s.input, refusal && s.inputError]} multiline value={draft.wishes ?? ''}
          onChangeText={(t) => set({ wishes: t })} maxLength={MAX_WISHES} editable={!saving}
          placeholder="e.g. Speed matters more than price. I like people who explain what they're doing."
          placeholderTextColor="#9CA3AF" textAlignVertical="top" accessibilityLabel="What matters to you" />
        <View style={s.between}>
          <ThemedText style={[s.hint, refusal && s.error]} numberOfLines={3}>
            {refusal ?? 'About the work, timing, price or how they communicate.'}
          </ThemedText>
          <ThemedText style={[s.hint, s.counter]} numberOfLines={1}>{(draft.wishes ?? '').length}/{MAX_WISHES}</ThemedText>
        </View>
      </View>

      <ThemedText style={s.section}>Lowest rating to suggest</ThemedText>
      <View style={s.chips}>
        {RATINGS.map((r) => {
          const on = draft.min_rating === r.value;
          return (
            <TouchableOpacity key={r.label} style={[s.chip, on && s.chipOn]} onPress={() => set({ min_rating: r.value })}
              disabled={saving} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <ThemedText style={s.chipText}>{r.label}</ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>
      <ThemedText style={s.hint}>New providers without reviews are still considered.</ThemedText>

      {professions.length > 0 && (
        <>
          <ThemedText style={s.section}>Use it for</ThemedText>
          <View style={s.card}>
            {professions.map((name, i) => {
              const mode: AgentProfessionMode = draft.by_profession[name] ?? 'SUGGEST';
              if (!handsOffAvailable) {
                return (
                  <View key={name} style={[s.switchRow, i > 0 && s.divider]}>
                    <ThemedText style={s.profession} numberOfLines={1}>{name}</ThemedText>
                    <Switch value={mode !== 'OFF'} onValueChange={(v) => toggleProfession(name, v)}
                      disabled={saving || !draft.enabled} trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
                      accessibilityLabel={`Use the agent for ${name}`} />
                  </View>
                );
              }
              return (
                <View key={name} style={[s.modeRow, i > 0 && s.divider]}>
                  <ThemedText style={s.profession} numberOfLines={1}>{name}</ThemedText>
                  <View style={s.segment} accessibilityRole="radiogroup" accessibilityLabel={`The agent for ${name}`}>
                    {MODES.map((m) => {
                      const on = mode === m.value;
                      return (
                        <TouchableOpacity key={m.value} style={[s.seg, on && s.segOn, on && m.value === 'HIRE' && s.segHire]}
                          disabled={saving || !draft.enabled} onPress={() => !on && setMode(name, m.value)}
                          accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${name}: ${m.label}`}>
                          <ThemedText style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{m.label}</ThemedText>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
          <ThemedText style={s.hint}>
            {handsOffAvailable
              ? 'Off: you choose yourself. Suggest: it picks, you tap Hire. Hands-off: it books and pays within your limits, with an undo window.'
              : 'Turned off: you choose yourself for that kind of job.'}
          </ThemedText>
        </>
      )}

    </View>
  );
}

/** Pinned at the bottom of the screen while there are unsaved changes. */
export function AgentSaveBar({ d, a }: { d: AgentDraft; a?: AutonomyDraft }) {
  const [busy, setBusy] = useState(false);
  if (!d.dirty && !a?.dirty) return null;
  const { draft, openJobs } = d;
  const saving = d.saving || busy;
  const undoAll = () => { d.undo(); a?.undo(); };
  const saveAll = async () => {
    setBusy(true);
    try {
      if (a?.dirty) {
        try { await a.save(); } catch { return; }      // the reason shows under its section
        if (!d.dirty) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          d.notify('success', 'Saved', 'Your agent\u2019s limits are updated.');
        }
      }
      if (d.dirty) await d.save();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Animated.View entering={FadeInDown} exiting={FadeOutDown} style={s.saveBar}>
      <View style={s.saveInfo}>
        <RefreshCw size={16} color="#FFCE48" />
        <ThemedText style={s.saveText} numberOfLines={3}>
          {d.dirty && draft.enabled && openJobs > 0
            ? `Saving re-checks ${openJobs} open job${openJobs === 1 ? '' : 's'}. A pick made before stays until it's confirmed or replaced.`
            : 'Your changes aren\u2019t saved yet.'}
        </ThemedText>
      </View>
      <View style={s.saveActions}>
        <TouchableOpacity style={s.discard} onPress={undoAll} disabled={saving} accessibilityRole="button">
          <ThemedText style={s.discardText}>Undo</ThemedText>
        </TouchableOpacity>
        <TouchableOpacity style={s.save} onPress={saveAll} disabled={saving} accessibilityRole="button">
          {saving ? <ActivityIndicator size="small" color="#111827" /> : (
            <>
              <Check size={16} color="#111827" />
              <ThemedText style={s.saveBtnText}>{d.wishesChanged ? 'Check & save' : 'Save'}</ThemedText>
            </>
          )}
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 10 },
  card: {
    backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 4,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  cardTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  section: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280', marginTop: 10, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 0.4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  preset: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  presetTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#9CA3AF', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: '#111827' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FFCE48' },
  input: {
    minHeight: 90, maxHeight: 160, marginTop: 10, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827',
  },
  inputError: { borderColor: '#DC2626' },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 8 },
  counter: { flexShrink: 0 },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF', flexShrink: 1, marginLeft: 4 },
  error: { color: '#DC2626' },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, paddingVertical: 11, borderRadius: 14, alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  chipOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  chipText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  profession: { flex: 1, fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827' },
  modeRow: { paddingVertical: 12, gap: 8 },
  segment: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 12, padding: 3, gap: 3 },
  seg: { flex: 1, minHeight: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segHire: { backgroundColor: '#FFCE48' },
  segText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#6B7280' },
  segTextOn: { fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  saveBar: {
    backgroundColor: '#111827', borderRadius: 18, padding: 14, gap: 12,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 10,
  },
  saveInfo: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  saveText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#E5E7EB' },
  saveActions: { flexDirection: 'row', gap: 10 },
  discard: { flex: 1, minHeight: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#374151' },
  discardText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#F9FAFB' },
  save: { flex: 2, minHeight: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, backgroundColor: '#FFCE48' },
  saveBtnText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
