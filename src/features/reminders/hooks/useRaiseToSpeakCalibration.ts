import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';
import type {
  RaiseToSpeakCalibrationPhase,
  RaiseToSpeakSetupFailureReason,
} from '../components/RaiseToSpeakIntroModal';
import {
  type RaiseToSpeakGestureStopReason,
  useRaiseToSpeakGesture,
} from './useRaiseToSpeakGesture';

type RaiseToSpeakPreparationResult =
  | { status: 'ready' | 'motion-unavailable' | 'model-unavailable' | 'speech-unavailable' }
  | { status: 'permission-denied'; canAskAgain: boolean };

type UseRaiseToSpeakCalibrationOptions = {
  prepareRaiseToSpeak: () => Promise<RaiseToSpeakPreparationResult>;
  onCalibrationSuccess: () => Promise<void>;
  onCalibrationSaveError?: () => void;
  isOnboardingActive?: boolean;
  gestureEnabled?: boolean;
  gestureBlocked?: boolean;
  onGestureStart?: () => void;
  onGestureStop?: (reason: RaiseToSpeakGestureStopReason) => void;
};

export function useRaiseToSpeakCalibration({
  prepareRaiseToSpeak,
  onCalibrationSuccess,
  onCalibrationSaveError,
  isOnboardingActive = false,
  gestureEnabled,
  gestureBlocked = false,
  onGestureStart,
  onGestureStop,
}: UseRaiseToSpeakCalibrationOptions) {
  const [isBusy, setIsBusy] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [phase, setPhase] = useState<RaiseToSpeakCalibrationPhase>('intro');
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  const [setupFailureReason, setSetupFailureReason] =
    useState<RaiseToSpeakSetupFailureReason | null>(null);
  const [permissionCanAskAgain, setPermissionCanAskAgain] = useState(true);

  useEffect(() => {
    if (!isCalibrating) return undefined;

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background') {
        setPhase((current) => {
          if (current === 'saving') return current;
          setSetupMessage(null);
          return 'awaiting-tilt';
        });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isCalibrating]);

  const resetCalibration = useCallback(() => {
    setSetupMessage(null);
    setSetupFailureReason(null);
    setIsCalibrating(false);
    setPhase('intro');
  }, []);

  const handlePrepare = useCallback(async () => {
    if (isBusy) return;

    setIsBusy(true);
    setPhase('preparing');
    setSetupMessage(null);
    setSetupFailureReason(null);
    setPermissionCanAskAgain(true);
    try {
      const result = await prepareRaiseToSpeak();
      if (result.status === 'ready') {
        setIsCalibrating(true);
        setPhase('awaiting-tilt');
        return;
      }

      if (result.status === 'permission-denied') {
        setPhase('intro');
        setSetupFailureReason('permission-denied');
        setPermissionCanAskAgain(result.canAskAgain);
        const permissionLabel = Platform.OS === 'android' ? 'マイク' : 'マイクとモーション';
        const message = result.canAskAgain
          ? `${permissionLabel}の権限を許可してください。`
          : `端末の設定で${permissionLabel}の権限を許可してください。`;
        setSetupMessage(message);
        if (!result.canAskAgain && !isOnboardingActive) {
          Alert.alert('権限が必要です', message, [
            { text: 'あとで', style: 'cancel' },
            { text: '設定を開く', onPress: () => void Linking.openSettings() },
          ]);
        }
        return;
      }

      const message = {
        'motion-unavailable': 'この端末ではモーション検出を利用できません。',
        'model-unavailable':
          '音声モデルを読み込めません。アプリを再起動するか、手入力を利用してください。',
        'speech-unavailable': 'この端末では日本語の音声認識を利用できません。',
      }[result.status];
      setPhase('intro');
      setSetupFailureReason('unavailable');
      setSetupMessage(message);
    } catch {
      setPhase('intro');
      setSetupFailureReason('unavailable');
      setSetupMessage('音声入力の準備を完了できませんでした。');
    } finally {
      setIsBusy(false);
    }
  }, [isBusy, isOnboardingActive, prepareRaiseToSpeak]);

  const handleGestureStart = useCallback(() => {
    if (isCalibrating) {
      if (isBusy || phase !== 'awaiting-tilt') {
        return;
      }

      setPhase('awaiting-upright');
      setSetupMessage(null);
      void Haptics.selectionAsync().catch(() => {});
      return;
    }

    onGestureStart?.();
  }, [isBusy, isCalibrating, onGestureStart, phase]);

  const handleGestureStop = useCallback(
    async (reason: RaiseToSpeakGestureStopReason) => {
      if (isCalibrating) {
        if (isBusy || phase !== 'awaiting-upright') {
          return;
        }

        if (reason !== 'portrait') {
          setPhase('awaiting-tilt');
          setSetupMessage('いったん縦に戻して、もう一度傾けてください。');
          return;
        }

        setIsBusy(true);
        setPhase('saving');
        try {
          await onCalibrationSuccess();
          setIsCalibrating(false);
          setPhase('success');
          setSetupMessage(null);
          setSetupFailureReason(null);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } catch {
          onCalibrationSaveError?.();
          setIsCalibrating(false);
          setPhase('intro');
          setSetupFailureReason('save-failed');
          setSetupMessage('設定を保存できませんでした。もう一度お試しください。');
        } finally {
          setIsBusy(false);
        }
        return;
      }

      onGestureStop?.(reason);
    },
    [isBusy, isCalibrating, onCalibrationSaveError, onCalibrationSuccess, onGestureStop, phase],
  );

  const { sensorStatus, sensorFailureReason, retrySensor, tiltProgress } = useRaiseToSpeakGesture({
    enabled: (gestureEnabled ?? false) || isCalibrating,
    trackTiltProgress: isCalibrating,
    blocked: (isCalibrating ? false : gestureBlocked) || isBusy || phase === 'success',
    onStart: handleGestureStart,
    onStop: handleGestureStop,
  });

  const handleOpenSettings = useCallback(() => {
    void Linking.openSettings().catch(() => {
      const permissionLabel = Platform.OS === 'android' ? 'マイク' : 'マイクとモーション';
      setSetupMessage(
        `設定を開けませんでした。端末の設定アプリから${permissionLabel}の権限を許可してください。`,
      );
    });
  }, []);

  const completeSuccess = useCallback(() => {
    setPhase('intro');
  }, []);

  return {
    isBusy,
    setIsBusy,
    isCalibrating,
    phase,
    setupMessage,
    setSetupMessage,
    setupFailureReason,
    setSetupFailureReason,
    permissionCanAskAgain,
    sensorStatus,
    sensorFailureReason,
    retrySensor,
    tiltProgress,
    handlePrepare,
    resetCalibration,
    completeSuccess,
    handleOpenSettings,
  };
}
