import { act, renderHook } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { useRaiseToSpeakCalibration } from './useRaiseToSpeakCalibration';

const mockUseRaiseToSpeakGesture = jest.fn();

jest.mock('./useRaiseToSpeakGesture', () => ({
  useRaiseToSpeakGesture: (options: unknown) => {
    mockUseRaiseToSpeakGesture(options);
    return {
      sensorStatus: 'ready',
      sensorFailureReason: null,
      retrySensor: jest.fn(),
      tiltProgress: null,
    };
  },
}));

describe('useRaiseToSpeakCalibration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not call onCalibrationSuccess until prepare and full tilt-to-portrait calibration succeed', async () => {
    const prepareRaiseToSpeak = jest.fn().mockResolvedValue({ status: 'ready' });
    const onCalibrationSuccess = jest.fn().mockResolvedValue(undefined);

    const { result } = await renderHook(() =>
      useRaiseToSpeakCalibration({
        prepareRaiseToSpeak,
        onCalibrationSuccess,
      }),
    );

    expect(result.current.phase).toBe('intro');
    expect(result.current.isCalibrating).toBe(false);
    expect(onCalibrationSuccess).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handlePrepare();
    });

    expect(result.current.phase).toBe('awaiting-tilt');
    expect(result.current.isCalibrating).toBe(true);
    expect(onCalibrationSuccess).not.toHaveBeenCalled();

    const gestureOptions = mockUseRaiseToSpeakGesture.mock.calls.at(-1)?.[0] as {
      onStart: () => void;
      onStop: (reason: 'portrait' | 'interrupted') => Promise<void>;
    };

    await act(async () => {
      gestureOptions.onStart();
    });
    expect(result.current.phase).toBe('awaiting-upright');
    expect(onCalibrationSuccess).not.toHaveBeenCalled();

    await act(async () => {
      const updatedOptions = mockUseRaiseToSpeakGesture.mock.calls.at(-1)?.[0] as {
        onStop: (reason: 'portrait' | 'interrupted') => Promise<void>;
      };
      await updatedOptions.onStop('portrait');
    });

    expect(onCalibrationSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('success');
    expect(result.current.isCalibrating).toBe(false);
  });

  it('sets permission-denied failure reason and opens OS settings via handleOpenSettings', async () => {
    const prepareRaiseToSpeak = jest.fn().mockResolvedValue({
      status: 'permission-denied',
      canAskAgain: false,
    });
    const onCalibrationSuccess = jest.fn().mockResolvedValue(undefined);
    const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

    const { result } = await renderHook(() =>
      useRaiseToSpeakCalibration({
        prepareRaiseToSpeak,
        onCalibrationSuccess,
        isOnboardingActive: true,
      }),
    );

    await act(async () => {
      await result.current.handlePrepare();
    });

    expect(result.current.phase).toBe('intro');
    expect(result.current.setupFailureReason).toBe('permission-denied');
    expect(result.current.permissionCanAskAgain).toBe(false);
    expect(onCalibrationSuccess).not.toHaveBeenCalled();

    result.current.handleOpenSettings();
    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    openSettingsSpy.mockRestore();
  });

  it('resets phase to awaiting-tilt when backgrounded during calibration', async () => {
    const prepareRaiseToSpeak = jest.fn().mockResolvedValue({ status: 'ready' });
    const onCalibrationSuccess = jest.fn().mockResolvedValue(undefined);
    let appStateListener: ((state: string) => void) | undefined;
    const addEventListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_event, listener) => {
        appStateListener = listener as (state: string) => void;
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
      });

    const { result } = await renderHook(() =>
      useRaiseToSpeakCalibration({
        prepareRaiseToSpeak,
        onCalibrationSuccess,
      }),
    );

    await act(async () => {
      await result.current.handlePrepare();
    });

    const gestureOptions = mockUseRaiseToSpeakGesture.mock.calls.at(-1)?.[0] as {
      onStart: () => void;
    };
    await act(async () => {
      gestureOptions.onStart();
    });
    expect(result.current.phase).toBe('awaiting-upright');

    await act(async () => {
      appStateListener?.('background');
    });
    expect(result.current.phase).toBe('awaiting-tilt');
    expect(result.current.setupMessage).toBeNull();
    addEventListenerSpy.mockRestore();
  });

  it('keeps saving phase when backgrounded while persisting calibration', async () => {
    const prepareRaiseToSpeak = jest.fn().mockResolvedValue({ status: 'ready' });
    let resolveSave: (() => void) | undefined;
    const onCalibrationSuccess = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    let appStateListener: ((state: string) => void) | undefined;
    const addEventListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_event, listener) => {
        appStateListener = listener as (state: string) => void;
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
      });

    const { result } = await renderHook(() =>
      useRaiseToSpeakCalibration({
        prepareRaiseToSpeak,
        onCalibrationSuccess,
      }),
    );

    await act(async () => {
      await result.current.handlePrepare();
    });

    await act(async () => {
      const opts = mockUseRaiseToSpeakGesture.mock.calls.at(-1)?.[0] as {
        onStart: () => void;
      };
      opts.onStart();
    });

    await act(async () => {
      const opts = mockUseRaiseToSpeakGesture.mock.calls.at(-1)?.[0] as {
        onStop: (reason: 'portrait' | 'interrupted') => Promise<void>;
      };
      void opts.onStop('portrait');
    });
    expect(result.current.phase).toBe('saving');

    await act(async () => {
      appStateListener?.('background');
    });
    expect(result.current.phase).toBe('saving');

    await act(async () => {
      resolveSave?.();
    });
    expect(result.current.phase).toBe('success');
    addEventListenerSpy.mockRestore();
  });

  it('sets guidance message when Linking.openSettings rejects', async () => {
    const prepareRaiseToSpeak = jest.fn().mockResolvedValue({ status: 'ready' });
    const onCalibrationSuccess = jest.fn().mockResolvedValue(undefined);
    const openSettingsSpy = jest
      .spyOn(Linking, 'openSettings')
      .mockRejectedValue(new Error('cannot open settings'));

    const { result } = await renderHook(() =>
      useRaiseToSpeakCalibration({
        prepareRaiseToSpeak,
        onCalibrationSuccess,
      }),
    );

    await act(async () => {
      result.current.handleOpenSettings();
    });

    expect(result.current.setupMessage).toContain('設定を開けませんでした');
    openSettingsSpy.mockRestore();
  });
});
