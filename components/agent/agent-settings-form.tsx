import { useSpeak } from '@/services/agentName';
import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentPatience, AgentProfessionMode, AgentSettings, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Check, ChevronDown, ChevronUp, Hand, Plus, RefreshCw, Search, X, Zap } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { PATIENCE_DETAIL, PATIENCE_LABEL } from './agent-format';
import type { AutonomyDraft } from './agent-autonomy-form';
import { AgentReviewSheet } from './agent-review-sheet';

const MAX_WISHES = 500;
const RATINGS: { value: number | null; label: string }[] = [
  { value: null, label: 'Any' },
  { value: 4, label: '4.0★ +' },
  { value: 4.5, label: '4.5★ +' },
];
const PATIENCES: AgentPatience[] = ['FAST', 'BALANCED', 'BEST'];
const MODES: { value: AgentProfessionMode; label: string }[] = [
  { value: 'OFF', label: 'Off' }, { value: 'SUGGEST', label: 'Suggest' }, { value: 'HIRE', label: 'Book for me' },
];
type MainMode = 'SUGGEST' | 'HIRE';

interface DraftProps {
  settings: AgentSettings;
  /** Open jobs it's working on — what a change will re-check. */
  openJobs: number;
  onSaved: (kept: AgentSettings) => void;
  onMessage: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

type Draft = Pick<AgentSettings, 'enabled' | 'wishes' | 'min_rating' | 'patience' | 'by_profession'> & { default_mode: MainMode };

const draftOf = (s: AgentSettings): Draft => ({
  enabled: s.enabled, wishes: s.wishes ?? '', min_rating: s.min_rating, patience: s.patience ?? 'BALANCED',
  by_profession: s.by_profession ?? {}, default_mode: s.default_mode ?? 'SUGGEST',
});

const same = (a: Draft, b: Draft) => a.enabled === b.enabled && (a.wishes ?? '').trim() === (b.wishes ?? '').trim()
  && a.min_rating === b.min_rating && a.patience === b.patience && a.default_mode === b.default_mode
  && JSON.stringify(a.by_profession) === JSON.stringify(b.by_profession);

/** Whether it books anywhere: the main choice, or a kind of job set to. */
export const booksAnywhere = (d: Pick<Draft, 'default_mode' | 'by_profession'>) =>
  d.default_mode === 'HIRE' || Object.values(d.by_profession).includes('HIRE');

export type AgentDraft = ReturnType<typeof useAgentDraft>;

// The settings being edited, held until "Save": saving mid-way re-checks every
// open job by the new rules, and the save bar says so before the customer
// commits to it. A hook, so the screen can pin the bar where it's always seen.
export function useAgentDraft({ settings, openJobs, onSaved, onMessage }: DraftProps) {
  const speak = useSpeak();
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
      if (!kept.enabled) onMessage('info', speak('Your agent is off'), "It will no longer suggest providers. You can turn it back on at any time.");
      else if (!settings.enabled) onMessage('success', speak('Your agent is on'), "It's now reviewing your open jobs. We'll notify you as soon as it has a recommendation.");
      else if (openJobs > 0) onMessage('success', 'Saved', `Your ${openJobs} open job${openJobs === 1 ? ' is' : 's are'} being re-evaluated with the new settings.`);
      else onMessage('success', 'Saved', 'These settings will apply to your future jobs.');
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

// How the agent chooses (docs/AI_CUSTOMER_AGENT_DESIGN.md §13): on or off;
// one main choice — suggest, or book for me — for every kind of job; its
// limits right under it; then how it weighs people; then, folded away, the
// kinds of job set differently. Each job can also be paused or given its own
// patience and limit, from its card.
export function AgentSettingsForm({ d, handsOffAvailable = false, limitsSlot, homeSlot }: {
  d: AgentDraft; handsOffAvailable?: boolean;
  /** Someone at home / nobody home, alone: shown in place of the limits while it only suggests. */
  homeSlot?: React.ReactNode;
  /** The spending limits, shown under the main choice while it books anywhere. */
  limitsSlot?: React.ReactNode;
}) {
  const { draft, set, saving, refusal, settings } = d;
  // Kinds added here from the whole list, before any job of theirs was posted:
  // shown until left, and kept by the server once set differently.
  const [added, setAdded] = useState<string[]>([]);
  const professions = useMemo(() => {
    const own = settings.professions ?? [];
    return [...own, ...added.filter((p) => !own.includes(p))];
  }, [settings.professions, added]);
  const [showKinds, setShowKinds] = useState(false);
  const modeOf = (name: string): AgentProfessionMode => draft.by_profession[name] ?? draft.default_mode;
  const different = professions.filter((p) => draft.by_profession[p] && draft.by_profession[p] !== draft.default_mode).length;

  const choosePatience = (value: AgentPatience) => {
    Haptics.selectionAsync().catch(() => {});
    // "Best match" also asks for 4.5★ and up, unless a bar is already chosen.
    set(value === 'BEST' && draft.min_rating == null ? { patience: value, min_rating: 4.5 } : { patience: value });
  };
  const chooseMain = (mode: MainMode) => {
    if (mode === draft.default_mode) return;
    Haptics.selectionAsync().catch(() => {});
    // Kinds of job set the same as the new main choice just follow it now.
    const next = Object.fromEntries(Object.entries(draft.by_profession).filter(([, m]) => m !== mode));
    set({ default_mode: mode, by_profession: next });
  };
  const setMode = (name: string, mode: AgentProfessionMode) => {
    Haptics.selectionAsync().catch(() => {});
    const next = { ...draft.by_profession };
    // The same as the main choice: it just follows it.
    if (mode === draft.default_mode) delete next[name]; else next[name] = mode;
    set({ by_profession: next });
  };
  const modes = handsOffAvailable ? MODES : MODES.filter((m) => m.value !== 'HIRE');

  return (
    <View style={s.wrap}>
      <View style={s.card}>
        <View style={s.switchRow}>
          <View style={{ flex: 1 }}>
            <ThemedText style={s.cardTitle}>Your hiring agent</ThemedText>
            <ThemedText style={s.muted}>Reviews applicants as they arrive and identifies the best fit for each job.</ThemedText>
          </View>
          <Switch value={draft.enabled} onValueChange={(v) => set({ enabled: v })} disabled={saving}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Your hiring agent" />
        </View>
      </View>

      {draft.enabled && handsOffAvailable && (
        <>
          <ThemedText style={s.section}>What should it do?</ThemedText>
          <View style={s.card} accessibilityRole="radiogroup">
            <MainChoice on={draft.default_mode === 'SUGGEST'} disabled={saving} onPress={() => chooseMain('SUGGEST')}
              icon={<Hand size={18} color="#111827" />} title="Suggest"
              text="Recommends the best applicant and explains why. You confirm by tapping Hire." />
            <MainChoice on={draft.default_mode === 'HIRE'} disabled={saving} onPress={() => chooseMain('HIRE')} divider
              icon={<Zap size={18} color="#111827" />} title="Book for me"
              text="Hires the best applicant and pays with your saved card, always within your limits. You can undo a booking within your undo window." />
          </View>
          <ThemedText style={s.hint}>Applies to all job types. You can set exceptions for specific job types below.</ThemedText>
          {booksAnywhere(draft) ? limitsSlot : homeSlot}
        </>
      )}
      {draft.enabled && !handsOffAvailable && (
        <ThemedText style={s.hint}>It recommends whom to hire, but never hires or pays without your approval.</ThemedText>
      )}

      {/* Off: nothing below does anything, so it isn't shown — what was set is
          kept and comes back when it's turned on again. */}
      {draft.enabled && (
        <>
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
            placeholder="e.g. Speed matters more to me than price. I prefer providers who explain their work."
            placeholderTextColor="#9CA3AF" textAlignVertical="top" accessibilityLabel="What matters to you" />
          <View style={s.between}>
            <ThemedText style={[s.hint, refusal && s.error]} numberOfLines={3}>
              {refusal ?? 'Describe what matters most: quality, timing, price or communication.'}
            </ThemedText>
            <ThemedText style={[s.hint, s.counter]} numberOfLines={1}>{(draft.wishes ?? '').length}/{MAX_WISHES}</ThemedText>
          </View>
        </View>

        <ThemedText style={s.section}>Minimum provider rating</ThemedText>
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
        </>
      )}

      {draft.enabled && (
        <View style={[s.card, { marginTop: 10 }]}>
          <TouchableOpacity style={s.switchRow} onPress={() => setShowKinds((v) => !v)} accessibilityRole="button"
            accessibilityState={{ expanded: showKinds }}>
            <View style={{ flex: 1 }}>
              <ThemedText style={s.cardTitle}>Settings by job type</ThemedText>
              <ThemedText style={s.muted}>
                {different ? `${different} with custom settings` : 'All job types use your main setting'}
              </ThemedText>
            </View>
            {showKinds ? <ChevronUp size={18} color="#6B7280" /> : <ChevronDown size={18} color="#6B7280" />}
          </TouchableOpacity>
          {showKinds && (
            <>
              <ThemedText style={[s.hint, s.kindsHint]}>
                {professions.length
                  ? 'Job types you have posted. Any other job type uses your main setting. Choose Off to handle hiring yourself.'
                  : 'All job types use your main setting. Add a job type to customize it. Choose Off to handle hiring yourself.'}
              </ThemedText>
              {professions.map((name) => {
                const mode = modeOf(name);
                const own = !!draft.by_profession[name];
                return (
                  <View key={name} style={[s.modeRow, s.divider]}>
                    <View style={s.kindHead}>
                      <ThemedText style={s.profession} numberOfLines={1}>{name}</ThemedText>
                      {own && <ThemedText style={s.differs}>Custom</ThemedText>}
                    </View>
                    <View style={s.segment} accessibilityRole="radiogroup" accessibilityLabel={`The agent for ${name}`}>
                      {modes.map((m) => {
                        const on = mode === m.value;
                        return (
                          <TouchableOpacity key={m.value} style={[s.seg, on && s.segOn, on && m.value === 'HIRE' && s.segHire]}
                            disabled={saving} onPress={() => !on && setMode(name, m.value)}
                            accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${name}: ${m.label}`}>
                            <ThemedText style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{m.label}</ThemedText>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
              <AddKind
                shown={professions}
                disabled={saving}
                onAdd={(name) => {
                  Haptics.selectionAsync().catch(() => {});
                  setAdded((prev) => [...prev, name]);
                }}
              />
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** "+ Add another kind of job": any profession, found by typing — so a kind
 * can be set before the first job of it is posted. */
function AddKind({ shown, disabled, onAdd }: { shown: string[]; disabled?: boolean; onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open || all) return;
    let live = true;
    setFailed(false);
    SkoFyApi.skills.professions()
      .then((list) => { if (live) setAll([...list].sort((a, b) => a.localeCompare(b))); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, all]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const left = (all ?? []).filter((p) => !shown.includes(p));
    return (q ? left.filter((p) => p.toLowerCase().includes(q)) : left).slice(0, 8);
  }, [all, shown, query]);

  const close = () => { setOpen(false); setQuery(''); };

  if (!open) {
    return (
      <TouchableOpacity style={[s.addKind, s.divider]} onPress={() => setOpen(true)} disabled={disabled}
        accessibilityRole="button" accessibilityLabel="Add a job type">
        <Plus size={16} color="#111827" />
        <ThemedText style={s.addKindText}>Add a job type</ThemedText>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[s.modeRow, s.divider]}>
      <View style={s.searchRow}>
        <Search size={16} color="#9CA3AF" />
        <TextInput
          style={s.searchInput}
          placeholder="Search, e.g. Plumber or Babysitter"
          placeholderTextColor="#9CA3AF"
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
        />
        <TouchableOpacity onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close search">
          <X size={16} color="#6B7280" />
        </TouchableOpacity>
      </View>
      {failed ? (
        <TouchableOpacity onPress={() => { setFailed(false); setAll(null); }} style={s.searchNote}>
          <ThemedText style={s.muted}>Couldn’t load job types. Tap to try again.</ThemedText>
        </TouchableOpacity>
      ) : !all ? (
        <ActivityIndicator color="#6B7280" style={s.searchNote} />
      ) : matches.length === 0 ? (
        <ThemedText style={[s.muted, s.searchNote]}>
          {query.trim() ? 'No matching job types.' : 'All job types are already listed.'}
        </ThemedText>
      ) : (
        matches.map((name) => (
          <TouchableOpacity key={name} style={s.match} onPress={() => { onAdd(name); close(); }}
            accessibilityRole="button" accessibilityLabel={`Add ${name}`}>
            <ThemedText style={s.profession} numberOfLines={1}>{name}</ThemedText>
            <Plus size={16} color="#6B7280" />
          </TouchableOpacity>
        ))
      )}
    </View>
  );
}

function MainChoice({ on, title, text, icon, onPress, disabled, divider }: {
  on: boolean; title: string; text: string; icon: React.ReactNode; onPress: () => void; disabled?: boolean; divider?: boolean;
}) {
  return (
    <TouchableOpacity style={[s.preset, divider && s.divider]} onPress={onPress} disabled={disabled}
      accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${title}. ${text}`}>
      <View style={[s.radio, on && s.radioOn]}>{on && <View style={s.radioDot} />}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={s.choiceHead}>
          {icon}
          <ThemedText style={s.presetTitle}>{title}</ThemedText>
        </View>
        <ThemedText style={s.muted}>{text}</ThemedText>
      </View>
    </TouchableOpacity>
  );
}

/** Pinned at the bottom of the screen while there are unsaved changes. */
export function AgentSaveBar({ d, a }: { d: AgentDraft; a?: AutonomyDraft }) {
  const speak = useSpeak();
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  if (!d.dirty && !a?.dirty) return null;
  // Book for me about to start for the first time, or with limits filled in
  // for them: everything it will do alone is reviewed first (§21).
  const needsReview = !!a?.autonomy?.available && booksAnywhere(d.draft)
    && (!!a.suggested || !booksAnywhere(draftOf(d.settings)));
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
          d.notify('success', 'Saved', speak('Your agent\u2019s spending limits have been updated.'));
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
            ? `Saving will re-evaluate ${openJobs} open job${openJobs === 1 ? '' : 's'}. Existing recommendations remain until they are confirmed or replaced.`
            : 'You have unsaved changes.'}
        </ThemedText>
      </View>
      <View style={s.saveActions}>
        <TouchableOpacity style={s.discard} onPress={undoAll} disabled={saving} accessibilityRole="button">
          <ThemedText style={s.discardText}>Discard</ThemedText>
        </TouchableOpacity>
        <TouchableOpacity style={s.save} onPress={needsReview ? () => { if (a?.check()) setReviewing(true); } : saveAll}
          disabled={saving}
          accessibilityRole="button">
          {saving ? <ActivityIndicator size="small" color="#111827" /> : (
            <>
              <Check size={16} color="#111827" />
              <ThemedText style={s.saveBtnText}>{d.wishesChanged ? 'Check & save' : 'Save'}</ThemedText>
            </>
          )}
        </TouchableOpacity>
      </View>
      {a && (
        <AgentReviewSheet visible={reviewing} mainMode={d.draft.default_mode} byProfession={d.draft.by_profession} a={a}
          onClose={() => setReviewing(false)}
          onConfirm={() => { setReviewing(false); saveAll(); }} />
      )}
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
  choiceHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kindsHint: { marginLeft: 0, paddingBottom: 10 },
  kindHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  differs: {
    fontSize: 10.5, lineHeight: 14, fontFamily: Fonts.poppinsSemiBold, color: '#92400E', backgroundColor: '#FEF3C7',
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: 'hidden',
  },
  modeRow: { paddingVertical: 12, gap: 8 },
  addKind: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  addKindText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44,
    borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#fff',
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 14, fontFamily: Fonts.poppins, color: '#111827' },
  searchNote: { paddingVertical: 10 },
  match: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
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
