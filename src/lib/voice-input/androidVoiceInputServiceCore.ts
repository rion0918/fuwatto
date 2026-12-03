import type {
  VoiceInputAvailability,
  VoiceInputError,
  VoiceInputEvent,
  VoiceInputPermissionResponse,
  VoiceInputService,
} from './voiceInputTypes';

const TRANSIENT_PRIMARY_ERRORS = new Set<VoiceInputError>(['no-speech', 'aborted', 'not-allowed']);

export type AndroidVoiceInputProvider = VoiceInputService & {
  prepareOfflineModel?(): Promise<void>;
  releaseForBackground(): void;
};

type AndroidHybridVoiceInputServiceOptions = {
  primary: AndroidVoiceInputProvider;
  fallback: AndroidVoiceInputProvider;
  providerOverride?: () => 'primary' | 'fallback' | null;
};

type SessionState = 'idle' | 'starting' | 'listening' | 'stopping';

function isPermissionState(availability: VoiceInputAvailability) {
  return (
    availability.status === 'permission-required' || availability.status === 'permission-denied'
  );
}

function isActiveState(state: SessionState) {
  return state !== 'idle';
}

export function createAndroidHybridVoiceInputService(
  options: AndroidHybridVoiceInputServiceOptions,
): AndroidVoiceInputProvider & { prepareOfflineModel(): Promise<void> } {
  const listeners = new Set<(event: VoiceInputEvent) => void>();
  const { primary, fallback, providerOverride } = options;
  let activeProvider: AndroidVoiceInputProvider | null = null;
  let activeProviderSubscription: { remove(): void } | null = null;
  let state: SessionState = 'idle';
  let sessionGeneration = 0;
  let primaryFailed = false;

  function emit(event: VoiceInputEvent) {
    for (const listener of listeners) listener(event);
  }

  function removeActiveProviderSubscription() {
    activeProviderSubscription?.remove();
    activeProviderSubscription = null;
  }

  function forwardProviderEvent(event: VoiceInputEvent) {
    // Android uses the final result only. This also protects the UI if a native
    // recognizer emits an interim result despite interimResults being disabled.
    if (event.type === 'result' && !event.isFinal) return;

    if (event.type === 'start') state = 'listening';
    if (event.type === 'error') {
      if (activeProvider === primary && !TRANSIENT_PRIMARY_ERRORS.has(event.error)) {
        primaryFailed = true;
      }
      removeActiveProviderSubscription();
      activeProvider = null;
      state = 'idle';
      emit(event);
      emit({ type: 'end' });
      return;
    }
    if (event.type === 'end') {
      removeActiveProviderSubscription();
      activeProvider = null;
      state = 'idle';
    }

    emit(event);
  }

  async function resolveProvider() {
    const forcedProvider = providerOverride?.();
    if (forcedProvider === 'fallback') {
      const fallbackAvailability = await fallback.getAvailability();
      if (fallbackAvailability.status === 'ready') {
        return { provider: fallback, availability: fallbackAvailability };
      }
      return { provider: null, availability: fallbackAvailability };
    }

    let primaryAvailability: VoiceInputAvailability;
    if (primaryFailed && forcedProvider !== 'primary') {
      primaryAvailability = { status: 'unsupported', canAskAgain: false };
    } else {
      try {
        primaryAvailability = await primary.getAvailability();
      } catch {
        primaryFailed = true;
        primaryAvailability = { status: 'unsupported', canAskAgain: false };
      }
    }
    if (primaryAvailability.status === 'ready') {
      return { provider: primary, availability: primaryAvailability };
    }

    if (isPermissionState(primaryAvailability)) {
      const fallbackAvailability = await fallback.getAvailability();
      if (fallbackAvailability.status === 'ready') {
        return { provider: fallback, availability: fallbackAvailability };
      }
      if (isPermissionState(fallbackAvailability)) {
        return { provider: null, availability: fallbackAvailability };
      }
      return { provider: null, availability: primaryAvailability };
    }

    const fallbackAvailability = await fallback.getAvailability();
    if (fallbackAvailability.status === 'ready') {
      return { provider: fallback, availability: fallbackAvailability };
    }

    if (isPermissionState(fallbackAvailability)) {
      return { provider: null, availability: fallbackAvailability };
    }

    if (
      primaryAvailability.status === 'model-unavailable' ||
      fallbackAvailability.status === 'model-unavailable'
    ) {
      return { provider: null, availability: fallbackAvailability };
    }

    return { provider: null, availability: primaryAvailability };
  }

  const service: AndroidVoiceInputProvider & { prepareOfflineModel(): Promise<void> } = {
    async getAvailability() {
      return (await resolveProvider()).availability;
    },

    async requestMicrophonePermission(): Promise<VoiceInputPermissionResponse> {
      const forcedProvider = providerOverride?.();
      if (forcedProvider === 'fallback') return fallback.requestMicrophonePermission();
      if (forcedProvider === 'primary') return primary.requestMicrophonePermission();
      if (primaryFailed) return fallback.requestMicrophonePermission();

      return primary
        .getAvailability()
        .then((availability) => {
          if (
            availability.status === 'unsupported' ||
            availability.status === 'model-unavailable'
          ) {
            return fallback.requestMicrophonePermission();
          }
          return primary.requestMicrophonePermission();
        })
        .catch(() => {
          primaryFailed = true;
          return fallback.requestMicrophonePermission();
        });
    },

    async prepareOfflineModel() {
      await primary.prepareOfflineModel?.();
    },

    async start() {
      if (isActiveState(state)) throw new Error('Voice recognizer is already active');
      const generation = ++sessionGeneration;
      state = 'starting';

      try {
        const resolved = await resolveProvider();
        if (generation !== sessionGeneration) return;
        if (!resolved.provider || resolved.availability.status !== 'ready') {
          throw new Error(`Voice input is unavailable: ${resolved.availability.status}`);
        }

        activeProvider = resolved.provider;
        activeProviderSubscription = activeProvider.subscribe(forwardProviderEvent);
        await activeProvider.start();
      } catch (error) {
        if (generation !== sessionGeneration) return;
        if (activeProvider === primary) primaryFailed = true;
        removeActiveProviderSubscription();
        activeProvider = null;
        state = 'idle';
        throw error;
      }
    },

    stop() {
      if (!activeProvider || state === 'idle' || state === 'stopping') return;
      state = 'stopping';
      activeProvider.stop();
    },

    abort() {
      if (state === 'idle') return;
      const provider = activeProvider;
      sessionGeneration += 1;
      removeActiveProviderSubscription();
      activeProvider = null;
      state = 'idle';
      provider?.abort();
      emit({ type: 'error', error: 'aborted', message: 'Voice input was cancelled' });
      emit({ type: 'end' });
    },

    subscribe(listener) {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },

    releaseForBackground() {
      service.abort();
      primaryFailed = false;
      primary.releaseForBackground();
      fallback.releaseForBackground();
    },
  };

  return service;
}
