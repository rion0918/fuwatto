import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { palette } from '../../constants/colors';
import { PrimaryButton } from './PrimaryButton';

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const FALLBACK_SAFE_AREA_INSETS_CONTEXT = createContext(ZERO_INSETS);

const timePickerDisplay = Platform.select({
  ios: 'spinner',
  android: 'default',
  default: 'default',
} as const);

type TimePickerModalProps = {
  visible: boolean;
  value: string;
  title?: string;
  hint?: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
};

export function TimePickerModal({
  visible,
  value,
  title = '時刻を選択',
  hint = '選んだ時刻にお知らせが届きます',
  onConfirm,
  onClose,
}: TimePickerModalProps) {
  const [draftTime, setDraftTime] = useState(value);
  const safeAreaInsets =
    useContext(SafeAreaInsetsContext ?? FALLBACK_SAFE_AREA_INSETS_CONTEXT) ?? ZERO_INSETS;

  useEffect(() => {
    setDraftTime(value);
  }, [value, visible]);

  const pickerValue = useMemo(() => {
    const date = new Date();
    if (!visible) {
      return date;
    }

    const parts = draftTime.split(':');
    const hours = parts.length === 2 ? Number(parts[0]) : Number.NaN;
    const minutes = parts.length === 2 ? Number(parts[1]) : Number.NaN;

    if (
      Number.isInteger(hours) &&
      Number.isInteger(minutes) &&
      hours >= 0 &&
      hours <= 23 &&
      minutes >= 0 &&
      minutes <= 59
    ) {
      date.setHours(hours, minutes, 0, 0);
    }
    return date;
  }, [draftTime, visible]);

  const handleChange = useCallback(
    (event: DateTimePickerEvent, selectedTime?: Date) => {
      if (event.type === 'dismissed') {
        onClose();
        return;
      }

      if (!selectedTime) {
        return;
      }

      const nextTime = format(selectedTime, 'HH:mm');

      if (Platform.OS === 'android') {
        onConfirm(nextTime);
        onClose();
        return;
      }

      setDraftTime(format(selectedTime, 'HH:mm'));
    },
    [onClose, onConfirm],
  );

  const handleConfirm = useCallback(() => {
    onConfirm(draftTime);
    onClose();
  }, [draftTime, onClose, onConfirm]);

  if (!visible) {
    return null;
  }

  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={pickerValue}
        mode="time"
        display={timePickerDisplay}
        is24Hour
        locale="ja-JP"
        onChange={handleChange}
      />
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.modalOverlay,
          {
            paddingTop: Math.max(18, safeAreaInsets.top + 12),
            paddingBottom: Math.max(18, safeAreaInsets.bottom + 12),
            paddingLeft: Math.max(18, safeAreaInsets.left + 12),
            paddingRight: Math.max(18, safeAreaInsets.right + 12),
          },
        ]}
      >
        <Pressable
          testID="time-picker-backdrop"
          accessibilityRole="button"
          accessibilityLabel="時刻選択の背景を閉じる"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View accessibilityViewIsModal style={styles.pickerPanel}>
          <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
            <View style={styles.pickerHeader}>
              <Text style={styles.title}>{title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="時刻選択を閉じる"
                hitSlop={8}
                onPress={onClose}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={20} color={palette.ink} />
              </Pressable>
            </View>
            <DateTimePicker
              value={pickerValue}
              mode="time"
              display={timePickerDisplay}
              is24Hour
              locale="ja-JP"
              themeVariant="light"
              onChange={handleChange}
            />
            <Text style={styles.hint}>{hint}</Text>
            <PrimaryButton
              label="この時刻にする"
              icon="time-outline"
              onPress={handleConfirm}
              style={styles.pickerButton}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(38,49,81,0.22)',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  pickerPanel: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.white,
    shadowColor: palette.ink,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 6,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    color: palette.ink,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '700',
  },
  closeButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.cloud,
  },
  hint: {
    color: palette.inkSecondary,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 10,
  },
  pickerButton: {
    marginTop: 16,
  },
});
