// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** compass.tsx: the route of "Guide me". It keeps the name of the old compass, so saved links still open. */
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import GuideView from '../components/guide/GuideView';
import { readGuideStart } from '../lib/guideRoute';

export default function GuideScreen() {
  const router = useRouter();
  const start = readGuideStart(useLocalSearchParams());
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/map'));
  return (
    <>
      <Stack.Screen options={{ title: GUIDE_BUTTON.guide, headerShown: false }} />
      <GuideView key={JSON.stringify(start)} start={start} focused={useIsFocused()} onClose={close} />
    </>
  );
}
