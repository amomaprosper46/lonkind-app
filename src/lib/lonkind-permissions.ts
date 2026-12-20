'use client';

export type LonkindPermissionKind =
  | 'notifications'
  | 'camera'
  | 'microphone'
  | 'camera_microphone'
  | 'location';

export type LonkindPermissionBrowserState =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'unsupported';

export interface LonkindPermissionRequestResult {
  allowed: boolean;
  status: 'granted' | 'deferred' | 'blocked_in_browser' | 'unsupported';
}

export interface ActiveLonkindPermissionPrompt {
  id: string;
  kind: LonkindPermissionKind;
  mode: 'pre_ask' | 'blocked_in_browser';
  title: string;
  description: string;
  privacyNote: string;
  allowLabel: string;
  contextLabel?: string;
  resolve: (result: LonkindPermissionRequestResult) => void;
}

const PREF_PREFIX = 'lk_perm_pref_v1:';

const PERMISSION_COPY: Record<
  LonkindPermissionKind,
  {
    title: string;
    description: string;
    privacyNote: string;
    allowLabel: string;
  }
> = {
  notifications: {
    title: 'Allow Lonkind Notifications?',
    description:
      'Get alerts on lonkind.com when friends reply, message you, or start a live stream you subscribed to.',
    privacyNote:
      'If you choose Not Now, Lonkind will not trigger a permanent browser block — you can turn notifications on anytime.',
    allowLabel: 'Continue & Allow',
  },
  camera: {
    title: 'Allow Lonkind Camera Access?',
    description:
      'Lonkind needs your camera on lonkind.com to preview video and stream live.',
    privacyNote:
      'Your camera only turns on when you start a video preview, call, or live broadcast.',
    allowLabel: 'Continue & Allow',
  },
  microphone: {
    title: 'Allow Lonkind Microphone Access?',
    description:
      'Lonkind needs your microphone on lonkind.com for voice notes, audio calls, and live streams.',
    privacyNote:
      'Your mic stays off until you tap record, join a call, or go live.',
    allowLabel: 'Continue & Allow',
  },
  camera_microphone: {
    title: 'Allow Lonkind Camera & Microphone?',
    description:
      'Lonkind needs your camera and microphone on lonkind.com so you can preview video, host live streams, and join calls.',
    privacyNote:
      'Choosing Not Now keeps your browser settings untouched so you are never locked out permanently.',
    allowLabel: 'Continue & Allow',
  },
  location: {
    title: 'Allow Lonkind Location Access?',
    description:
      'Lonkind uses approximate location once on lonkind.com to show posts shared near your area.',
    privacyNote:
      'Your exact GPS coordinates are never shown publicly on your profile.',
    allowLabel: 'Continue & Allow',
  },
};

type Listener = (prompt: ActiveLonkindPermissionPrompt | null) => void;

const listeners = new Set<Listener>();
let activePrompt: ActiveLonkindPermissionPrompt | null = null;
const pendingQueue: Array<() => void> = [];

function notifyListeners() {
  listeners.forEach((fn) => {
    try {
      fn(activePrompt);
    } catch {}
  });
}

export function subscribeLonkindPermissionPrompt(listener: Listener): () => void {
  listeners.add(listener);
  listener(activePrompt);
  return () => {
    listeners.delete(listener);
  };
}

export function getSavedLonkindPermissionPref(
  kind: LonkindPermissionKind
): 'allowed' | 'declined' | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(`${PREF_PREFIX}${kind}`);
    return val === 'allowed' || val === 'declined' ? val : null;
  } catch {
    return null;
  }
}

function saveLonkindPermissionPref(kind: LonkindPermissionKind, pref: 'allowed' | 'declined') {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${PREF_PREFIX}${kind}`, pref);
  } catch {}
}

async function querySinglePermissionState(
  name: PermissionName
): Promise<LonkindPermissionBrowserState> {
  if (typeof navigator === 'undefined') return 'unsupported';
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({ name });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Safari/Firefox throw on unsupported PermissionName values (e.g. 'camera'/'microphone')
  }
  return 'prompt';
}

/**
 * Inspects current browser permission status WITHOUT triggering any native prompt.
 */
export async function checkBrowserPermissionState(
  kind: LonkindPermissionKind
): Promise<LonkindPermissionBrowserState> {
  if (typeof window === 'undefined') return 'unsupported';

  if (kind === 'notifications') {
    if (!('Notification' in window)) return 'unsupported';
    const p = Notification.permission;
    return p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt';
  }

  if (kind === 'location') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported';
    return querySinglePermissionState('geolocation');
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }

  if (kind === 'camera') {
    return querySinglePermissionState('camera' as PermissionName);
  }

  if (kind === 'microphone') {
    return querySinglePermissionState('microphone' as PermissionName);
  }

  // camera_microphone
  const [cam, mic] = await Promise.all([
    querySinglePermissionState('camera' as PermissionName),
    querySinglePermissionState('microphone' as PermissionName),
  ]);
  if (cam === 'granted' && mic === 'granted') return 'granted';
  if (cam === 'denied' || mic === 'denied') return 'denied';
  return 'prompt';
}

/**
 * Returns true if browser permission is already granted without showing any prompt.
 */
export async function isPermissionGrantedSilently(
  kind: LonkindPermissionKind
): Promise<boolean> {
  const state = await checkBrowserPermissionState(kind);
  return state === 'granted';
}

function enqueuePrompt(
  kind: LonkindPermissionKind,
  mode: 'pre_ask' | 'blocked_in_browser',
  contextLabel?: string,
  customDescription?: string
): Promise<LonkindPermissionRequestResult> {
  const copy = PERMISSION_COPY[kind];

  return new Promise((resolve) => {
    const launch = () => {
      const prompt: ActiveLonkindPermissionPrompt = {
        id: `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        kind,
        mode,
        title:
          mode === 'blocked_in_browser'
            ? 'Enable Access in Browser Settings'
            : copy.title,
        description:
          mode === 'blocked_in_browser'
            ? 'You previously blocked this permission in your browser for lonkind.com. Click the site settings icon next to lonkind.com in your address bar and switch it to Allow.'
            : customDescription || copy.description,
        privacyNote: copy.privacyNote,
        allowLabel: mode === 'blocked_in_browser' ? 'Try Again' : copy.allowLabel,
        contextLabel,
        resolve: (result) => {
          activePrompt = null;
          notifyListeners();
          const next = pendingQueue.shift();
          if (next) next();
          resolve(result);
        },
      };
      activePrompt = prompt;
      notifyListeners();
    };

    if (activePrompt) {
      pendingQueue.push(launch);
    } else {
      launch();
    }
  });
}

/**
 * Lonkind Pre-Permission Gate:
 * Always asks the user inside Lonkind's own dialog BEFORE triggering the native
 * browser prompt, so clicking "Not Now" never permanently blocks lonkind.com in Chrome/Safari.
 */
export async function requestLonkindPermission(
  kind: LonkindPermissionKind,
  options?: { contextLabel?: string; description?: string; bypassIfPreApproved?: boolean }
): Promise<LonkindPermissionRequestResult> {
  const browserState = await checkBrowserPermissionState(kind);

  if (browserState === 'unsupported') {
    return { allowed: false, status: 'unsupported' };
  }

  if (browserState === 'granted') {
    saveLonkindPermissionPref(kind, 'allowed');
    return { allowed: true, status: 'granted' };
  }

  if (browserState === 'denied') {
    return enqueuePrompt(kind, 'blocked_in_browser', options?.contextLabel, options?.description);
  }

  if (options?.bypassIfPreApproved && getSavedLonkindPermissionPref(kind) === 'allowed') {
    return { allowed: true, status: 'granted' };
  }

  const res = await enqueuePrompt(kind, 'pre_ask', options?.contextLabel, options?.description);
  if (res.allowed) {
    saveLonkindPermissionPref(kind, 'allowed');
  } else if (res.status === 'deferred') {
    saveLonkindPermissionPref(kind, 'declined');
  }
  return res;
}

export function respondToActiveLonkindPermissionPrompt(decision: 'allow' | 'defer') {
  if (!activePrompt) return;
  if (decision === 'allow') {
    activePrompt.resolve({ allowed: true, status: 'granted' });
  } else {
    activePrompt.resolve({
      allowed: false,
      status: activePrompt.mode === 'blocked_in_browser' ? 'blocked_in_browser' : 'deferred',
    });
  }
}
