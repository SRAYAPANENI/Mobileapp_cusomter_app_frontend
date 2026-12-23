import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentName, SkoFyApi } from '@/services/api';
import { DEFAULT_AGENT_NAME } from '@/services/agentName';
import * as Haptics from 'expo-haptics';
import { Pencil } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { AgentOrb } from './agent-orb';

const MAX_NAME = 20;

// What they call their agent (docs/AI_CUSTOMER_AGENT_DESIGN.md §19): Rez until
// they choose. Checked by the server before it's kept — providers see it with
// the customer's own first name, e.g. "Sam's Rez (AI)", when it answers them.
// The server says exactly how (seen_as), by the same rule as the chat.
export function AgentNameCard({ disabled }: { disabled?: boolean }) {
  const [name, setName] = useState<AgentName | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { SkoFyApi.agent.name().then(setName).catch(() => {}); }, []);

  const save = async (next: string | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      setName(await SkoFyApi.agent.setName(next));
      setEditing(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err: any) {
      setError(err?.message ?? 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!name) return null;
  const trimmed = text.trim();
  const seenAs = editing && trimmed
    ? (name.owner ? `${name.owner}'s ${trimmed} (AI)` : `${trimmed} (AI)`)
    : name.seen_as || `${name.name} (AI)`;
  return (
    <View style={s.card}>
      <View style={s.head}>
        <AgentOrb size={34} mood="idle" rings={false} />
        <View style={{ flex: 1 }}>
          <ThemedText style={s.muted}>Your AI agent&apos;s name</ThemedText>
          {!editing && <ThemedText style={s.name}>{name.name}</ThemedText>}
        </View>
        {!editing && (
          <TouchableOpacity style={s.edit} disabled={disabled} accessibilityRole="button"
            accessibilityLabel="Rename your agent"
            onPress={() => { setText(name.custom ? name.name : ''); setError(null); setEditing(true); }}>
            <Pencil size={14} color="#111827" />
            <ThemedText style={s.editText}>Rename</ThemedText>
          </TouchableOpacity>
        )}
      </View>

      {editing && (
        <>
          <TextInput value={text} onChangeText={(t) => { setText(t); setError(null); }} maxLength={MAX_NAME}
            placeholder={DEFAULT_AGENT_NAME} placeholderTextColor="#9CA3AF" style={s.input} autoFocus
            autoCapitalize="words" autoCorrect={false} returnKeyType="done" editable={!saving}
            onSubmitEditing={() => trimmed && save(trimmed)} accessibilityLabel="Your agent's name" />
          <View style={s.row}>
            <TouchableOpacity style={[s.primary, (!trimmed || saving) && s.off]} disabled={!trimmed || saving}
              onPress={() => save(trimmed)} accessibilityRole="button">
              {saving ? <ActivityIndicator color="#fff" /> : <ThemedText style={s.primaryText}>Save</ThemedText>}
            </TouchableOpacity>
            <TouchableOpacity style={s.secondary} disabled={saving} onPress={() => setEditing(false)}
              accessibilityRole="button">
              <ThemedText style={s.secondaryText}>Cancel</ThemedText>
            </TouchableOpacity>
          </View>
          {name.custom && (
            <TouchableOpacity disabled={saving} onPress={() => save(null)} accessibilityRole="button">
              <ThemedText style={s.link}>Reset to {DEFAULT_AGENT_NAME}</ThemedText>
            </TouchableOpacity>
          )}
        </>
      )}
      {error && <ThemedText style={s.error}>{error}</ThemedText>}
      <ThemedText style={s.hint}>
        Providers always see it labeled as AI: “{seenAs}”.
      </ThemedText>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 10, marginBottom: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  head: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  name: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  edit: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB',
  },
  editText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  input: {
    borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, fontFamily: Fonts.poppins, color: '#111827',
  },
  row: { flexDirection: 'row', gap: 8 },
  primary: { flex: 1, backgroundColor: '#111827', borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  primaryText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#fff' },
  secondary: { flex: 1, borderRadius: 12, paddingVertical: 11, alignItems: 'center', borderWidth: 1, borderColor: '#E5E7EB' },
  secondaryText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  off: { opacity: 0.5 },
  link: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#2563EB' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF' },
  error: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#DC2626' },
});
