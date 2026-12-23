declare global {
  interface BeforeInstallPromptEvent extends Event {
    readonly platforms: readonly string[];
    readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    prompt(): Promise<void>;
  }

  interface Window {
    __festieInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export {};
