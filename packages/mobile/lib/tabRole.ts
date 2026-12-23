import { Platform } from 'react-native';

// React Native gives 'tab' no trait on iOS, so VoiceOver would read a tab as plain text.
export const TAB_ROLE = Platform.OS === 'ios' ? 'button' : 'tab';
