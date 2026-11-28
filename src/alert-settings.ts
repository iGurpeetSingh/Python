export type NixoraAlertPreferences = {
  notificationSound: 'chime' | 'bell' | 'soft' | 'custom';
  ringtone: 'classic' | 'digital' | 'gentle' | 'custom';
  vibration: boolean;
  customNotificationSound: string;
  customRingtone: string;
};

const STORAGE_KEY = 'nixora-alert-preferences-v1';

export const DEFAULT_ALERT_PREFERENCES: NixoraAlertPreferences = {
  notificationSound: 'chime',
  ringtone: 'classic',
  vibration: true,
  customNotificationSound: '',
  customRingtone: '',
};

export function loadNixoraAlertPreferences(): NixoraAlertPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ALERT_PREFERENCES;
    const saved = JSON.parse(raw) as Partial<NixoraAlertPreferences>;
    return {
      ...DEFAULT_ALERT_PREFERENCES,
      ...saved,
      notificationSound: ['chime', 'bell', 'soft', 'custom'].includes(String(saved.notificationSound))
        ? saved.notificationSound as NixoraAlertPreferences['notificationSound'] : 'chime',
      ringtone: ['classic', 'digital', 'gentle', 'custom'].includes(String(saved.ringtone))
        ? saved.ringtone as NixoraAlertPreferences['ringtone'] : 'classic',
      vibration: saved.vibration !== false,
      customNotificationSound: typeof saved.customNotificationSound === 'string' ? saved.customNotificationSound : '',
      customRingtone: typeof saved.customRingtone === 'string' ? saved.customRingtone : '',
    };
  } catch {
    return DEFAULT_ALERT_PREFERENCES;
  }
}

export function saveNixoraAlertPreferences(value: NixoraAlertPreferences): void {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); }
  catch (error) { console.warn('Nixora alert preferences could not be stored on this device.', error); }
}

export function audioFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('audio/')) return Promise.reject(new Error('Audio file चुनें।'));
  if (file.size > 300 * 1024) return Promise.reject(new Error('Custom sound file 300 KB से छोटी रखें।'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Audio file पढ़ी नहीं जा सकी।'));
    reader.onerror = () => reject(new Error('Audio file पढ़ने में समस्या हुई।'));
    reader.readAsDataURL(file);
  });
}

let audioContext: AudioContext | null = null;
let ringtoneTimer: number | null = null;
let ringtoneAudio: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const browserWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Context = window.AudioContext || browserWindow.webkitAudioContext;
    if (!Context) return null;
    audioContext ||= new Context();
    if (audioContext.state === 'suspended') void audioContext.resume().catch(() => undefined);
    return audioContext;
  } catch {
    return null;
  }
}

function tone(frequency: number, duration: number, delay: number, volume = 0.075): void {
  const context = getAudioContext();
  if (!context) return;
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}

function notificationPattern(preset: NixoraAlertPreferences['notificationSound']): void {
  if (preset === 'bell') {
    tone(1046.5, 0.34, 0, 0.09);
    tone(1318.5, 0.42, 0.11, 0.07);
  } else if (preset === 'soft') {
    tone(740, 0.19, 0, 0.05);
    tone(880, 0.24, 0.16, 0.045);
  } else {
    tone(880, 0.18, 0, 0.065);
    tone(1174.7, 0.28, 0.15, 0.07);
  }
}

function ringtonePattern(preset: NixoraAlertPreferences['ringtone']): void {
  if (preset === 'digital') {
    tone(620, 0.36, 0, 0.08);
    tone(780, 0.36, 0.42, 0.08);
  } else if (preset === 'gentle') {
    tone(440, 0.46, 0, 0.055);
    tone(554.4, 0.46, 0.52, 0.055);
  } else {
    tone(480, 0.34, 0, 0.085);
    tone(620, 0.34, 0.42, 0.085);
    tone(480, 0.34, 0.98, 0.085);
  }
}

export function playNixoraNotificationSound(preferences: NixoraAlertPreferences): void {
  if (preferences.notificationSound === 'custom' && preferences.customNotificationSound) {
    const audio = new Audio(preferences.customNotificationSound);
    audio.volume = 0.8;
    void audio.play().catch(() => notificationPattern('chime'));
    return;
  }
  notificationPattern(preferences.notificationSound === 'custom' ? 'chime' : preferences.notificationSound);
}

export function startNixoraRingtone(preferences: NixoraAlertPreferences): () => void {
  stopNixoraRingtone();
  let stopped = false;
  if (preferences.ringtone === 'custom' && preferences.customRingtone) {
    ringtoneAudio = new Audio(preferences.customRingtone);
    ringtoneAudio.loop = true;
    ringtoneAudio.volume = 0.85;
    void ringtoneAudio.play().catch(() => ringtonePattern('classic'));
  } else {
    const play = () => {
      if (stopped) return;
      ringtonePattern(preferences.ringtone === 'custom' ? 'classic' : preferences.ringtone);
      ringtoneTimer = window.setTimeout(play, 2400);
    };
    play();
  }
  return () => {
    stopped = true;
    stopNixoraRingtone();
  };
}

export function stopNixoraRingtone(): void {
  if (ringtoneTimer !== null) window.clearTimeout(ringtoneTimer);
  ringtoneTimer = null;
  if (ringtoneAudio) {
    ringtoneAudio.pause();
    ringtoneAudio.currentTime = 0;
    ringtoneAudio = null;
  }
}

export function vibrateNixoraCall(enabled: boolean): void {
  if (!('vibrate' in navigator)) return;
  if (enabled) navigator.vibrate([0, 420, 180, 420, 180, 650]);
  else navigator.vibrate(0);
}

export function stopNixoraVibration(): void {
  if ('vibrate' in navigator) navigator.vibrate(0);
}
