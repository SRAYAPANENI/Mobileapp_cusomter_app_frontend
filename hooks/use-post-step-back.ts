import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * Back on a step of posting a job (app/post-requirement/*).
 *
 * The steps replace one another (Home → one step at a time), so the stack's
 * own back skipped every earlier step and left for Home, dropping the post
 * half-made. Back here goes to the step before, with the draft kept; the
 * header arrow and Android's Back both use it.
 */
export type PostStep = '/post-requirement/step1' | '/post-requirement/step2';

export function goToPostStep(step: PostStep) {
  // `resume`: step 1 keeps the draft instead of starting a new post.
  router.replace(step === '/post-requirement/step1'
    ? ({ pathname: step, params: { resume: '1' } } as any)
    : step);
}

/**
 * `previous`: the step before; none for the first step (back is Home).
 * `leaveInstead`: true when the post is done — back is Home, not a step.
 * `busy`: true while posting — back waits (leaving mid-post lost its result
 * and allowed posting the same job again from the step before).
 */
export function usePostStepBack(
  previous: PostStep | null,
  leaveInstead?: () => boolean,
  busy?: () => boolean,
): () => void {
  const latest = useRef({ previous, leaveInstead, busy });
  latest.current = { previous, leaveInstead, busy };

  const goBack = useCallback(() => {
    const { previous: step, leaveInstead: leave, busy: isBusy } = latest.current;
    if (isBusy?.()) return;
    if (leave?.()) {
      router.dismissTo('/(tabs)/home' as any);
    } else if (step) {
      goToPostStep(step);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/home');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
      return () => sub.remove();
    }, [goBack]),
  );

  return goBack;
}
