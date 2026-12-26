import { DatePickerModal } from '@/components/date-picker-modal';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TimePickerModal } from '@/components/time-picker-modal';
import { fromParts, hasPassed, isPickable } from '@/services/schedule-slots';
import { Colors, Fonts } from '@/constants/theme';
import { usePostRequirement } from '@/context/PostRequirementContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { router } from 'expo-router';
import { usePostStepBack } from '@/hooks/use-post-step-back';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Clock3,
  Plus,
  Search,
  X,
  Zap
} from 'lucide-react-native';
import { SkoFyApi } from '@/services/api';
import { JobSkill, PRICING_RULES } from '@/services/job-shape';
import { groupPricing, groupSkills } from '@/services/skill-groups';
import { CatalogSkill, ProfessionMatch, searchProfessions, SKILLS_SHOWN } from '@/services/profession-search';
import React, { useEffect, useMemo, useState } from 'react';
import { Dimensions, FlatList, Platform, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { TextInput } from '@/components/scaled-text';
import { KeyboardAvoidingView, useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';
import { fitBottom, padBottom, useBottomInset } from '@/hooks/use-bottom-inset';
import AnimatedLogoMark from '@/components/animated-logo-mark';

import { Popup, SheetBottomFill } from '@/components/popup';
const { width } = Dimensions.get('window');

// Offline fallback when the backend is unreachable — real list always comes from GET /skills/professions
const FALLBACK_PROFESSIONS = [
  'AC Technician', 'Electrician', 'Plumber', 'Carpenter', 'Painter', 'House Cleaning',
];

// Offline fallback when backend is unreachable — real list always comes from GET /skills?profession=X
const SKILL_DATABASE: Record<string, string[]> = {
  'AC Technician': ['Gas Refilling', 'Leak Repair', 'Cooling Fix', 'Filter Cleaning', 'AC Installation', 'Outer Unit Service'],
  'Electrician': ['Wiring', 'Switchboard Repair', 'Short Circuit Fix', 'Lighting Installation', 'Fan Repair', 'Panel Upgrade'],
  'Plumber': ['Pipe Leak Fix', 'Tap Repair', 'Drain Cleaning', 'Toilet Repair', 'Water Heater Install'],
  'Carpenter': ['Furniture Assembly', 'Cabinet Installation', 'Door Installation', 'Wood Repair', 'Trim Work'],
  'Painter': ['Interior Painting', 'Exterior Painting', 'Wallpaper Removal', 'Drywall Repair'],
  'House Cleaning': ['Deep Cleaning', 'Move-in Cleaning', 'Carpet Cleaning', 'Window Cleaning', 'Regular Sweeping'],
};

export default function VerifyProblemScreen() {
  const bottomInset = useBottomInset();
  // The bar's height always — not 0 while the keyboard is up (useBottomInset):
  // inside a full-screen popup that cut the last result off at the bottom.
  // As the checkout and cancel sheets do.
  const navInset = useSafeAreaInsets().bottom;
  // The profession list shows whole rows only: every row as tall as the
  // tallest (text size included), and as many as fit above the keyboard. Cut
  // to whatever height was left, the last row lost its second line.
  const keyboardHeight = useKeyboardState((k) => (k.isVisible ? k.height : 0));
  const { height: windowHeight } = useWindowDimensions();
  const [rowHeight, setRowHeight] = useState(0);
  const [sheetTopHeight, setSheetTopHeight] = useState(0);
  // Under the keyboard the bar is covered: just a small gap there.
  const sheetBottomPad = keyboardHeight > 0 ? 12 : Math.max(navInset, Platform.OS === 'ios' ? 40 : 24) + 12;
  const PROFESSION_ROWS = 4;
  const professionRows = rowHeight && sheetTopHeight
    ? Math.max(1, Math.min(PROFESSION_ROWS, Math.floor(
      // The sheet's 85% of the space above the keyboard, less its top
      // padding, title and search, its bottom, and a little to spare.
      ((windowHeight - keyboardHeight) * 0.85 - 24 - sheetTopHeight - sheetBottomPad - 8) / rowHeight)))
    : 0;
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const { data, updateData } = usePostRequirement();
  // Back (arrow or Android's) is step 1, with the draft kept.
  const goBack = usePostStepBack('/post-requirement/step1');

  // Modal States
  const [showProfessionModal, setShowProfessionModal] = useState(false);
  const [showSkillsModal, setShowSkillsModal] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');

  // Professions — fetched live from the backend (single source of truth)
  const [allProfessions, setAllProfessions] = useState<string[]>(FALLBACK_PROFESSIONS);

  useEffect(() => {
    let cancelled = false;
    SkoFyApi.skills.professions()
      .then((list) => {
        if (!cancelled && Array.isArray(list) && list.length > 0) setAllProfessions(list);
      })
      .catch((err) => {
        console.error('Failed to fetch professions list:', err);
      });
    return () => { cancelled = true; };
  }, []);

  // Backend skills for current profession
  const [backendSkills, setBackendSkills] = useState<JobSkill[]>([]);
  // While they load, the picker says nothing rather than "couldn't load".
  const [skillsLoading, setSkillsLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!data.profession) {
      setBackendSkills([]);
      return;
    }
    setSkillsLoading(true);
    SkoFyApi.skills.list(data.profession)
      .then((list: any) => {
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setBackendSkills(list.map((s: any) => ({ id: s.id, name: s.name, pricing: s.pricing ?? null, venues: s.venues ?? null })));
        } else if (!cancelled) {
          setBackendSkills([]);
        }
      })
      .catch((err) => {
        console.error('Failed to fetch skills list:', err);
        if (!cancelled) setBackendSkills([]);
      })
      .finally(() => { if (!cancelled) setSkillsLoading(false); });
    return () => { cancelled = true; };
  }, [data.profession]);

  // Names chosen while the list couldn't load get their real ids, and the
  // AI's suggestions (names of real skills, best first) become a choice. Only
  // what costs nothing extra is chosen for the customer: the main skill, and
  // — for quoted work, one quote either way — the other quoted ones. Priced
  // up front, each extra skill adds to the price and narrows who can take
  // it, so those stay suggestions to tap.
  useEffect(() => {
    if (backendSkills.length === 0) return;
    const named = (name: string) => backendSkills.find(s => s.name.toLowerCase() === name.toLowerCase());
    let chosen = data.skills.map(named).filter((s): s is JobSkill => !!s);
    if (data.aiSkillsPending) {
      const suggested = data.aiSkills.map(named).filter((s): s is JobSkill => !!s);
      if (chosen.length === 0 && suggested.length > 0) {
        chosen = suggested[0].pricing === 'QUOTE'
          ? groupSkills(suggested.filter(s => s.pricing === 'QUOTE'))[0].skills
          : [suggested[0]];
      }
    }
    const ids = chosen.map(s => s.id);
    if (!data.aiSkillsPending && ids.join() === data.skill_ids.join()) return;
    updateData({ skills: chosen.map(s => s.name), skill_ids: ids, skill_id: ids[0] ?? null, aiSkillsPending: false });
  }, [backendSkills]);

  // Merged skill list — backend skills take priority, fallback to local names with empty id
  const displaySkills = useMemo(() =>
    backendSkills.length > 0
      ? backendSkills
      : (SKILL_DATABASE[data.profession] || []).map(name => ({ id: '', name })),
    [backendSkills, data.profession]
  );

  const problemText = data.problemSummary.trim() || data.description.trim();

  // Every skill with its profession, read the first time the picker opens —
  // so typing a skill ("appointment companion") finds its profession too.
  const [catalogSkills, setCatalogSkills] = useState<CatalogSkill[]>([]);
  const catalogAsked = React.useRef(false);
  useEffect(() => {
    if (!showProfessionModal || catalogAsked.current) return;
    catalogAsked.current = true;
    SkoFyApi.skills.list()
      .then((list: any) => {
        if (Array.isArray(list)) {
          setCatalogSkills(list.map((s: any) => ({ id: s.id, name: s.name, profession: s.profession })));
        }
      })
      .catch(() => { catalogAsked.current = false; });   // offline: professions alone, asked again next time
  }, [showProfessionModal]);

  const professionMatches = useMemo(
    () => searchProfessions(searchQuery, allProfessions, catalogSkills),
    [searchQuery, allProfessions, catalogSkills],
  );

  // Closed however it's closed, it opens fresh next time: no old search, list from the top.
  const closeProfessionPicker = () => {
    setShowProfessionModal(false);
    setSearchQuery('');
  };

  // A profession picked — and, if it was found through one skill, that skill with it.
  const chooseProfession = (match: ProfessionMatch) => {
    const only = match.skills.length === 1 ? match.skills[0] : null;
    updateData(only
      ? { profession: match.profession, skills: [only.name], skill_id: only.id, skill_ids: [only.id], aiSkills: [], aiSkillsPending: false }
      : { profession: match.profession, skills: [], skill_id: null, skill_ids: [], aiSkills: [], aiSkillsPending: false });
    closeProfessionPicker();
  };

  const toggleSkill = (skillName: string, skillId?: string) => {
    const currentSkills = [...data.skills];
    const currentSkillIds = [...data.skill_ids];
    const index = currentSkills.indexOf(skillName);
    let newSkillId = data.skill_id;

    if (index > -1) {
      currentSkills.splice(index, 1);
      if (skillId) {
        const idIndex = currentSkillIds.indexOf(skillId);
        if (idIndex > -1) currentSkillIds.splice(idIndex, 1);
      }
      // If deselecting the current primary skill, pick the next remaining one
      if (skillId && data.skill_id === skillId) {
        newSkillId = currentSkillIds[0] ?? null;
      }
    } else {
      currentSkills.push(skillName);
      if (skillId && !currentSkillIds.includes(skillId)) currentSkillIds.push(skillId);
      // First selected skill (with a real UUID) becomes the primary skill_id
      if (skillId && !data.skill_id) newSkillId = skillId;
    }
    updateData({ skills: currentSkills, skill_id: newSkillId, skill_ids: currentSkillIds });
  };

  // A picked time that the date no longer leaves ahead of now (e.g. 9 AM,
  // then the date changed to today at 1 PM) is cleared, not kept.
  const timeStillAhead = (dateISO: string | null) =>
    data.time === 'Select Time'
    || isPickable(fromParts(dateISO, { hour: data.timeHour, minute: data.timeMinute, period: data.timePeriod as 'AM' | 'PM' }), new Date());

  // Urgent needs its deadline and Book Slot its time. Normal has none: as
  // soon as a provider can. It used to go on (and post) without one.
  const [timeProblem, setTimeProblem] = useState<string | null>(null);
  // Booked by the hour, night or day: its dates are chosen on the next screen.
  // The chosen skills can make several jobs (services/skill-groups.ts): the
  // time here is for those with none of their own.
  const picked = data.skill_ids.map((id) => backendSkills.find((s) => s.id === id)).filter((s): s is JobSkill => !!s);
  const jobs = data.jobKind === 'PICKUP_DROPOFF' ? [] : groupSkills(picked);
  const hasOwnDates = (g: (typeof jobs)[number]) => {
    const pricing = groupPricing(g);
    return !!pricing && PRICING_RULES[pricing].howLong !== 'ONCE';
  };
  const someDatesNext = jobs.some(hasOwnDates);
  const datesNext = jobs.length > 0 && jobs.every(hasOwnDates);
  const needsTime = data.jobType !== 'Normal' && !datesNext;
  const goToSummary = () => {
    // Without one, the job went out under whichever skill came first.
    if (!skillsLoading && backendSkills.length > 0 && picked.length === 0) {
      setShowSkillsModal(true);
      return;
    }
    if (needsTime && data.time === 'Select Time') {
      setTimeProblem(data.jobType === 'Urgent' ? 'Set your deadline to continue.' : 'Pick a time to continue.');
      setShowTimePicker(true);
      return;
    }
    if (needsTime && hasPassed(
      fromParts(data.dateISO, { hour: data.timeHour, minute: data.timeMinute, period: data.timePeriod as 'AM' | 'PM' }), new Date())) {
      updateData({ time: 'Select Time' });
      setTimeProblem('That time has passed — pick a later one.');
      setShowTimePicker(true);
      return;
    }
    router.replace('/post-requirement/summary');
  };

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1 }}
      >
        <ScrollView keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={goBack}
            >
              <ArrowLeft size={24} color={themeColors.text} />
            </TouchableOpacity>

            <AnimatedLogoMark size={60} />
          </View>

          {/* Title Section */}
          <Animated.View entering={FadeInUp.delay(100)} style={styles.titleSection}>
            {/* "Understood" only when the AI did read it; without it (skipped
                or failed) the customer is just filling in the rest. */}
            <ThemedText style={styles.title}>
              {data.problemSummary.trim() ? 'We Understood Your Problem' : 'A Few More Details'}
            </ThemedText>
            <ThemedText style={styles.subtitle}>You can edit anything before posting.</ThemedText>
          </Animated.View>

          {/* The problem: the AI's summary, else the customer's own words. */}
          {!!problemText && (
            <Animated.View entering={FadeInUp.delay(200)} style={styles.problemBox}>
              <ThemedText style={styles.problemLabel}>
                {data.problemSummary.trim() ? 'Detected Problem' : 'Your Problem'}
              </ThemedText>
              <ThemedText style={styles.problemText} numberOfLines={6}>
                {problemText}
              </ThemedText>
            </Animated.View>
          )}

          {/* Suggested Profession */}
          <Animated.View entering={FadeInUp.delay(300)} style={styles.section}>
            <View style={styles.sectionHeader}>
              <ThemedText style={styles.sectionTitle}>Suggested Profession</ThemedText>
              <TouchableOpacity onPress={() => setShowProfessionModal(true)}>
                <ThemedText style={styles.editLink}>Change</ThemedText>
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
              {data.profession ? (
                <View style={[styles.chip, { backgroundColor: themeColors.brand, borderColor: themeColors.brand }]}>
                  <ThemedText style={[styles.chipText, { color: '#000', fontFamily: Fonts.poppinsBold }]}>
                    {data.profession}
                  </ThemedText>
                </View>
              ) : (
                <TouchableOpacity style={styles.skillChip} onPress={() => setShowProfessionModal(true)}>
                  <Plus size={14} color={themeColors.textSecondary} />
                  <ThemedText style={styles.skillChipText}>Choose a profession</ThemedText>
                </TouchableOpacity>
              )}
            </ScrollView>
          </Animated.View>

          {/* Suggested Skills */}
          <Animated.View entering={FadeInUp.delay(400)} style={styles.section}>
            <View style={styles.sectionHeader}>
              <ThemedText style={styles.sectionTitle}>Suggested Skills</ThemedText>
              <TouchableOpacity onPress={() => setShowSkillsModal(true)}>
                <ThemedText style={styles.editLink}>Edit List</ThemedText>
              </TouchableOpacity>
            </View>
            <View style={styles.chipsRowWrap}>
              {data.skills.map((skillName) => {
                const match = displaySkills.find(s => s.name === skillName);
                return (
                  <TouchableOpacity
                    key={skillName}
                    onPress={() => toggleSkill(skillName, match?.id)}
                    style={[styles.skillChip, { backgroundColor: themeColors.inputFilled, borderColor: themeColors.brand }]}
                  >
                    <CheckCircle2 size={14} color={themeColors.brand} />
                    <ThemedText style={[styles.skillChipText, { color: themeColors.brand, fontFamily: Fonts.poppinsBold }]}>
                      {skillName}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
              {[...displaySkills]
                .filter(s => !data.skills.includes(s.name))
                // What the AI suggested first.
                .sort((x, y) => Number(data.aiSkills.includes(y.name)) - Number(data.aiSkills.includes(x.name)))
                .slice(0, 3).map((skill) => (
                <TouchableOpacity
                  key={skill.name}
                  onPress={() => toggleSkill(skill.name, skill.id)}
                  style={styles.skillChip}
                >
                  <Plus size={14} color={themeColors.textSecondary} />
                  <ThemedText style={styles.skillChipText}>{skill.name}</ThemedText>
                </TouchableOpacity>
              ))}
            </View>
          </Animated.View>

          {/* Job Type */}
          <Animated.View entering={FadeInUp.delay(500)} style={styles.section}>
            <ThemedText style={[styles.sectionTitle, styles.sectionTitleSpaced]}>Job Type</ThemedText>
            <View style={styles.jobTypeRow}>
              {[
                { label: 'Urgent', icon: Zap },
                { label: 'Normal', icon: CheckCircle2 },
                { label: 'Book Slot', icon: Clock3 },
              ].map((type) => (
                <TouchableOpacity
                  key={type.label}
                  onPress={() => { setTimeProblem(null); updateData({ jobType: type.label as any }); }}
                  style={[
                    styles.jobTypeCard,
                    data.jobType === type.label && { backgroundColor: '#FFFBEB', borderColor: themeColors.brand }
                  ]}
                >
                  <type.icon size={18} color={data.jobType === type.label ? themeColors.brand : themeColors.textSecondary} />
                  <ThemedText style={[styles.jobTypeText, data.jobType === type.label && { color: '#000', fontFamily: Fonts.poppinsBold }]}>
                    {type.label}
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>
          </Animated.View>

          {/* Schedule - visible for Book Slot (when the work should happen)
              and Urgent (the deadline providers need to respond/arrive by) */}
          {needsTime && (
            <Animated.View entering={FadeIn.duration(400)} style={styles.section}>
              <ThemedText style={styles.sectionTitle}>
                {data.jobType === 'Urgent' ? 'Set Your Deadline' : 'Schedule Your Slot'}
              </ThemedText>
              <ThemedText style={styles.scheduleSubtitle}>
                {data.jobType === 'Urgent'
                  ? "By when do you need this done? Providers will see a countdown to this time."
                  : 'Pick the date and time you want the provider to arrive.'}
              </ThemedText>
              <View style={styles.scheduleRow}>
                <TouchableOpacity
                  style={styles.schedulePicker}
                  onPress={() => setShowDatePicker(true)}
                >
                  <CalendarIcon size={18} color={themeColors.brand} />
                  <ThemedText style={styles.scheduleText}>{data.date}</ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.schedulePicker, !!timeProblem && { borderColor: '#EF4444' }]}
                  onPress={() => setShowTimePicker(true)}
                >
                  <Clock size={18} color={themeColors.brand} />
                  <ThemedText style={styles.scheduleText}>
                    {data.time === 'Select Time' ? 'Time' : data.time.split(' - ')[0]}
                  </ThemedText>
                </TouchableOpacity>
              </View>
              {!!timeProblem && <ThemedText style={styles.timeProblem}>{timeProblem}</ThemedText>}
            </Animated.View>
          )}
          {datesNext ? (
            <ThemedText style={[styles.scheduleSubtitle, { marginTop: 8 }]}>
              You’ll choose when it starts and ends on the next screen.
            </ThemedText>
          ) : someDatesNext ? (
            <ThemedText style={[styles.scheduleSubtitle, { marginTop: 8 }]}>
              These are booked in different ways, so they can’t be one job — you’ll choose the one you need on the next screen.
            </ThemedText>
          ) : data.jobType === 'Normal' && (
            <ThemedText style={[styles.scheduleSubtitle, { marginTop: 8 }]}>
              No set time — a provider starts as soon as they can. Choose Book Slot for a certain time.
            </ThemedText>
          )}

        </ScrollView>

        {/* Footer Button */}
        <View style={fitBottom(styles.footer, bottomInset)}>
          <TouchableOpacity
            style={[styles.summaryButton, { backgroundColor: themeColors.brand }, !data.profession && { opacity: 0.5 }]}
            disabled={!data.profession}
            onPress={goToSummary}
          >
            <ThemedText style={styles.summaryButtonText}>View Job Summary</ThemedText>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* Profession Selection Modal */}
      <Popup closeOn="outside" statusBarTranslucent navigationBarTranslucent visible={showProfessionModal} animationType="slide" transparent onClose={closeProfessionPicker}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding" automaticOffset>
          <View onStartShouldSetResponder={() => true}
            style={[styles.modalContent, { paddingBottom: sheetBottomPad }]}>
            <View onLayout={(e) => setSheetTopHeight(Math.ceil(e.nativeEvent.layout.height))}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Select Profession</ThemedText>
              <TouchableOpacity onPress={closeProfessionPicker} accessibilityLabel="Close" hitSlop={8}>
                <X size={24} color={themeColors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBar}>
              <Search size={20} color={themeColors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search profession..."
                placeholderTextColor={themeColors.textMuted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </View>
            </View>

            <FlatList keyboardShouldPersistTaps="handled"
              data={professionMatches}
              keyExtractor={item => item.profession}
              renderItem={({ item, index }) => (
                <TouchableOpacity
                  style={styles.listItem}
                  // The first row's height sizes the list to whole rows. Only
                  // read, never fed back into the rows' size — that loop made
                  // them grow a pixel at a time — and ignored under a pixel,
                  // so rounding can't keep re-rendering it.
                  onLayout={index === 0 ? (e) => {
                    const h = e.nativeEvent.layout.height;
                    setRowHeight((old) => (Math.abs(h - old) > 1 ? h : old));
                  } : undefined}
                  onPress={() => chooseProfession(item)}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <ThemedText style={styles.listItemText}>{item.profession}</ThemedText>
                    {item.skills.length > 0 && (
                      <ThemedText style={styles.listItemMatch} numberOfLines={1}>
                        {item.skills.slice(0, SKILLS_SHOWN).map(s => s.name).join(', ')}
                        {item.skills.length > SKILLS_SHOWN ? ` and ${item.skills.length - SKILLS_SHOWN} more` : ''}
                      </ThemedText>
                    )}
                  </View>
                  <ChevronRight size={18} color={themeColors.border} />
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <View style={styles.noMatch}>
                  <Search size={28} color={themeColors.textMuted} />
                  <ThemedText style={styles.noMatchTitle}>Nothing found for “{searchQuery.trim()}”</ThemedText>
                  <ThemedText style={styles.noMatchText}>
                    Try a shorter or different word — the kind of work, like “cleaning”, “tutor” or “repair”.
                  </ThemedText>
                </View>
              }
              // Whole rows: as many as fit (professionRows), never a row cut in half.
              // ("Nothing found" isn't a row: it sizes itself.)
              style={{ maxHeight: professionMatches.length && professionRows ? professionRows * rowHeight : 300 }}
              showsVerticalScrollIndicator
            />
            <SheetBottomFill color={themeColors.modalBackground} />
          </View>
        </KeyboardAvoidingView>
      </Popup>

      {/* Skills Selection Modal */}
      <Popup closeOn="outside" statusBarTranslucent navigationBarTranslucent visible={showSkillsModal} animationType="slide" transparent onClose={() => setShowSkillsModal(false)}>
        <View style={styles.modalOverlay}>
          <View onStartShouldSetResponder={() => true} style={padBottom(styles.modalContent, bottomInset)}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Edit Skills</ThemedText>
              <TouchableOpacity onPress={() => setShowSkillsModal(false)}>
                <X size={24} color={themeColors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ThemedText style={styles.modalSubtitle}>{data.skills.length === 0 ? `Choose at least one skill for ${data.profession}` : `Select required skills for ${data.profession}`}</ThemedText>

            {displaySkills.length === 0 && !skillsLoading && (
              <View style={styles.noMatch}>
                <ThemedText style={styles.noMatchTitle}>No skills to choose from yet</ThemedText>
                <ThemedText style={styles.noMatchText}>
                  Couldn’t load the skills for {data.profession}. Check your connection, or choose the profession again.
                </ThemedText>
              </View>
            )}
            {/* Scrolls, so a long list never pushes "Update Skills" off a small screen. */}
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
            <View style={styles.modalChipsContainer}>
              {displaySkills.map(skill => {
                const isSelected = data.skills.includes(skill.name);
                return (
                  <TouchableOpacity
                    key={skill.name}
                    style={[styles.modalSkillChip, isSelected && { backgroundColor: themeColors.brand, borderColor: themeColors.brand }]}
                    onPress={() => toggleSkill(skill.name, skill.id)}
                  >
                    <ThemedText style={[styles.modalSkillChipText, isSelected && { color: '#000', fontFamily: Fonts.poppinsBold }]}>
                      {skill.name}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>
            </ScrollView>

            <TouchableOpacity
              style={[styles.doneButton, { backgroundColor: themeColors.brand }]}
              onPress={() => setShowSkillsModal(false)}
            >
              <ThemedText style={styles.doneButtonText}>Update Skills</ThemedText>
            </TouchableOpacity>
            <SheetBottomFill color={themeColors.modalBackground} />
          </View>
        </View>
      </Popup>

      <DatePickerModal
        visible={showDatePicker}
        onClose={() => setShowDatePicker(false)}
        selectedDateLabel={data.date}
        onSelect={(label, iso) => {
          updateData({ date: label, dateISO: iso, ...(timeStillAhead(iso) ? {} : { time: 'Select Time' }) });
          setShowDatePicker(false);
        }}
      />

      <TimePickerModal
        visible={showTimePicker}
        onClose={() => setShowTimePicker(false)}
        title={data.jobType === 'Urgent' ? 'Set your deadline' : 'Pick a time'}
        initialHour={data.timeHour}
        initialMinute={data.timeMinute}
        initialPeriod={data.timePeriod}
        initialSet={data.time !== 'Select Time'}
        selectedDateISO={data.dateISO ?? null}
        onConfirm={(label, hour, minute, period, day) => {
          // The sheet can move the day (Today / Tomorrow / "Tomorrow 9 AM").
          updateData({ time: label, timeHour: hour, timeMinute: minute, timePeriod: period, date: day.label, dateISO: day.iso });
          setTimeProblem(null);
          setShowTimePicker(false);
        }}
      />

    </ThemedView>
  );
}

function makeStyles(t: typeof Colors.light) { return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.card,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 100,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  backButton: {
    position: 'absolute',
    left: 0,
    padding: 8,
  },
  titleSection: {
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  problemBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#FFCE48',
    borderStyle: 'dashed',
    marginBottom: 24,
  },
  problemLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
    marginBottom: 8,
  },
  problemText: {
    fontSize: 15,
    fontFamily: Fonts.poppins,
    color: t.textPrimary,
    lineHeight: 22,
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  // A title with no sectionHeader around it — the same space below.
  sectionTitleSpaced: {
    marginBottom: 12,
  },
  timeProblem: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#EF4444', marginTop: 8 },
  scheduleSubtitle: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    marginTop: 2,
    marginBottom: 8,
  },
  editLink: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsBold,
    color: '#FFCE48',
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 25,
    backgroundColor: t.textPrimary,
    borderWidth: 1,
    borderColor: t.textPrimary,
  },
  chipText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsBold,
    color: '#fff',
  },
  chipsRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: t.card,
    borderWidth: 1,
    borderColor: t.border,
  },
  skillChipText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  jobTypeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  jobTypeCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 72,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.card,
  },
  jobTypeText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
    textAlign: 'center',
  },
  scheduleRow: {
    flexDirection: 'row',
    gap: 12,
  },
  schedulePicker: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: t.surface,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.inputFilled,
  },
  scheduleText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  footer: {
    padding: 24,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
    backgroundColor: t.card,
  },
  summaryButton: {
    height: 60,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#FFCE48',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  summaryButtonText: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: t.modalBackground,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 24,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  modalSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    marginBottom: 20,
  },
  // Calendar Styles
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  calendarMonthText: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  dayNamesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  dayName: {
    width: (width - 80) / 7,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsBold,
    color: t.textMuted,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
  },
  dayCell: {
    width: (width - 48) / 7,
    height: (width - 48) / 7,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  dayText: {
    fontSize: 15,
    lineHeight: 21,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  // Time Styles
  timePickerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    height: 250,
    gap: 12,
  },
  pickerColumn: {
    flex: 1,
    alignItems: 'center',
  },
  pickerLabel: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsBold,
    color: t.textMuted,
    marginBottom: 12,
    textTransform: 'uppercase',
  },
  columnScroll: {
    width: '100%',
  },
  columnFixed: {
    width: '100%',
    gap: 8,
  },
  pickerItem: {
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  pickerItemText: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: t.inputFilled,
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 56,
    marginBottom: 16,
    gap: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
    fontFamily: Fonts.poppins,
    color: t.textPrimary,
  },
  listItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: t.inputFilled,
  },
  listItemText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  // The skill a search found this profession through.
  listItemMatch: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.poppins,
    color: t.textMuted,
  },
  noMatch: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 28,
    paddingHorizontal: 12,
  },
  noMatchTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
    textAlign: 'center',
  },
  noMatchText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppins,
    color: t.textMuted,
    textAlign: 'center',
  },
  modalChipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    // The button's own top margin is the space to it: 32 here as well left a
    // gap of nearly 50 under the last skill.
    marginBottom: 8,
  },
  modalSkillChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
  },
  modalSkillChipText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  // Space above it, none below: the sheet's own padding is the gap under it
  // (a margin here too left an empty band at the bottom).
  doneButton: {
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 16,
  },
  doneButtonText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  }
}); }
