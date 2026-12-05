import * as Haptics from 'expo-haptics';

export const REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS = 1650;
export const RECENTLY_ADDED_BUBBLE_CLEAR_DELAY_MS = 1200;

export type ReminderSaveOutcome = {
  showSuccessFeedback: boolean;
  closedQuickAdd?: true;
};

export async function triggerReminderSaveSuccessHaptic() {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Haptics can be unavailable because of device or system settings.
  }
}
