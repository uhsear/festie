// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** compass.tsx: the route of "Guide me". It keeps the name of the old compass, so saved links still open. */
import { Fragment } from 'react';
import { Platform } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useNavigation, useRoute } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import GuideView from '../components/guide/GuideView';
import { readGuideStart } from '../lib/guideRoute';

/**
 * Over the set sheet, iOS shows this screen as a page sheet that starts below the status bar. The insets of the root would
 * leave an empty band there, so the guide measures its own.
 */
const OwnInsets = Platform.OS === 'ios' ? SafeAreaProvider : Fragment;

export default function GuideScreen() {
  const navigation = useNavigation();
  const { key } = useRoute();
  const params = useLocalSearchParams();
  const start = readGuideStart(params);
  // The crew can change while another screen covers the guide. So this names its own route: a plain "back" closes the top one.
  const close = () => {
    const stack = navigation.getState();
    const own = { source: key, target: stack?.key };
    // A link can open the guide first. Then there is nothing under it, and the Lineup takes its place.
    if (stack?.routes[0]?.key === key) navigation.dispatch({ type: 'REPLACE', payload: { name: '(tabs)' }, ...own });
    else navigation.dispatch({ type: 'GO_BACK', ...own });
  };
  return (
    <OwnInsets>
      <Stack.Screen options={{ title: GUIDE_BUTTON.guide, headerShown: false }} />
      <GuideView key={JSON.stringify(start)} start={start} visit={String(params.at)} focused={useIsFocused()} onClose={close} />
    </OwnInsets>
  );
}
