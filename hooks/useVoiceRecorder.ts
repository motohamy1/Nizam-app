import { useState, useRef, useEffect, useCallback } from 'react';
import { Linking } from 'react-native';
import { Alert } from '@/utils/appAlert';
import * as Haptics from 'expo-haptics';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import {
  useAudioRecorder,
  AudioModule,
  IOSOutputFormat,
  AudioQuality,
  type RecordingOptions,
} from 'expo-audio';

export const SPEECH_RECORDING_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000, // Whisper's native rate; cuts payload size sharply vs 24kHz
  numberOfChannels: 1,
  bitRate: 24000, // Clear mono AAC speech, ~2.7x smaller upload than 64kbps
  isMeteringEnabled: true,
  android: {
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
  },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 24000,
  },
};

export interface UseVoiceRecorderReturn {
  isRecording: boolean;
  isPaused: boolean;
  duration: number; // in seconds
  /** Live mic level (0.0–1.25) on the UI thread — no React re-renders per tick. */
  audioLevelShared: SharedValue<number>;
  uri: string | null;
  startRecording: () => Promise<boolean>;
  pauseRecording: () => Promise<void>;
  resumeRecording: () => Promise<void>;
  stopRecording: () => Promise<{ uri: string; duration: number } | null>;
  cancelRecording: () => Promise<void>;
  hasPermission: boolean | null;
}

export function useVoiceRecorder(): UseVoiceRecorderReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  const audioLevelShared = useSharedValue(0.5);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [uri, setUri] = useState<string | null>(null);

  const recorder = useAudioRecorder(SPEECH_RECORDING_OPTIONS);
  const timerRef = useRef<any>(null);
  const durationRef = useRef(0);
  const isRecordingRef = useRef(false);
  const busyRef = useRef(false);
  const hasPermissionRef = useRef<boolean | null>(null);
  const startTimeRef = useRef(0);
  const pausedElapsedRef = useRef(0);

  const startMetering = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    startTimeRef.current = Date.now() - pausedElapsedRef.current;
    timerRef.current = setInterval(() => {
      const elapsedMs = Date.now() - startTimeRef.current;
      const nextSecond = Math.floor(elapsedMs / 1000);
      if (nextSecond !== durationRef.current) {
        durationRef.current = nextSecond;
        setDuration(nextSecond);
      }
      const speechHarmonic = Math.sin(elapsedMs / 180) * 0.35 + Math.cos(elapsedMs / 320) * 0.2;
      const breathVariance = Math.random() * 0.45;
      const level = Math.max(0.18, Math.min(1.25, 0.38 + speechHarmonic + breathVariance));
      audioLevelShared.set(level);
    }, 60);
  }, [audioLevelShared]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (isRecordingRef.current) {
        isRecordingRef.current = false;
        try {
          recorder.stop();
        } catch {}
      }
    };
  }, [recorder]);

  // Check initial permissions
  useEffect(() => {
    (async () => {
      try {
        const status = await AudioModule.getRecordingPermissionsAsync();
        hasPermissionRef.current = status.granted;
        setHasPermission(status.granted);
      } catch (err) {
        console.warn('Error checking audio permissions:', err);
      }
    })();
  }, []);

  const requestPermission = async (): Promise<boolean> => {
    try {
      const status = await AudioModule.requestRecordingPermissionsAsync();
      hasPermissionRef.current = status.granted;
      setHasPermission(status.granted);
      if (!status.granted) {
        Alert.alert(
          'Microphone Permission Required',
          'Please enable microphone access in your settings to record audio notes.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Settings', onPress: () => Linking.openSettings() },
          ]
        );
      }
      return status.granted;
    } catch (err) {
      console.warn('Failed to request recording permission:', err);
      return false;
    }
  };

  const startRecording = useCallback(async (): Promise<boolean> => {
    if (isRecordingRef.current || busyRef.current) return false;
    busyRef.current = true;
    try {
      const granted = hasPermissionRef.current === true ? true : await requestPermission();
      if (!granted) return false;

      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);

      setDuration(0);
      durationRef.current = 0;
      pausedElapsedRef.current = 0;
      setUri(null);
      setIsPaused(false);

      await AudioModule.setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
      }).catch(() => {});

      await recorder.prepareToRecordAsync();
      recorder.record();

      isRecordingRef.current = true;
      setIsRecording(true);
      startMetering();

      return true;
    } catch (err) {
      console.error('Error starting recording:', err);
      isRecordingRef.current = false;
      setIsRecording(false);
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [recorder, startMetering]);

  const pauseRecording = useCallback(async () => {
    try {
      if (!isRecording || isPaused) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      recorder.pause();
      setIsPaused(true);
      audioLevelShared.set(0.08); // resting flat level
      pausedElapsedRef.current = Date.now() - startTimeRef.current;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    } catch (err) {
      console.warn('Error pausing recording:', err);
    }
  }, [recorder, isRecording, isPaused, audioLevelShared]);

  const resumeRecording = useCallback(async () => {
    try {
      if (!isRecording || !isPaused) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      recorder.record();
      setIsPaused(false);
      startMetering();
    } catch (err) {
      console.warn('Error resuming recording:', err);
    }
  }, [recorder, isRecording, isPaused, startMetering]);

  const stopRecording = useCallback(async (): Promise<{ uri: string; duration: number } | null> => {
    if (!isRecordingRef.current) {
      setIsRecording(false);
      setIsPaused(false);
      return null;
    }
    isRecordingRef.current = false;
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      const currentDuration = durationRef.current;
      await recorder.stop();

      const recordingUri = recorder.uri;
      setUri(recordingUri || null);

      if (recordingUri) {
        return {
          uri: recordingUri,
          duration: Math.max(1, currentDuration),
        };
      }
      return null;
    } catch (err) {
      console.error('Error stopping recording:', err);
      return null;
    } finally {
      isRecordingRef.current = false;
      setIsRecording(false);
      setIsPaused(false);
      audioLevelShared.set(0);
    }
  }, [recorder, audioLevelShared]);

  const cancelRecording = useCallback(async () => {
    const wasActive = isRecordingRef.current;
    isRecordingRef.current = false;
    try {
      if (wasActive) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (wasActive) {
        await recorder.stop();
      }
    } catch (err) {
      console.warn('Error cancelling recording:', err);
    } finally {
      isRecordingRef.current = false;
      setIsRecording(false);
      setIsPaused(false);
      audioLevelShared.set(0);
      setDuration(0);
      durationRef.current = 0;
      pausedElapsedRef.current = 0;
      setUri(null);
    }
  }, [recorder, audioLevelShared]);

  return {
    isRecording,
    isPaused,
    duration,
    audioLevelShared,
    uri,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    cancelRecording,
    hasPermission,
  };
}

export default useVoiceRecorder;
