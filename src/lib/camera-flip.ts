'use client';

export type CameraFacing = 'user' | 'environment';

export interface FlipCameraResult {
  switched: boolean;
  facingMode: CameraFacing;
  stream: MediaStream | null;
  reason?: 'no-other-camera' | 'permission-or-hardware-error';
}

export interface FlipActiveCameraOptions {
  currentFacing: CameraFacing;
  currentStream: MediaStream | null;
  videoElement?: HTMLVideoElement | null;
  peerConnections?: RTCPeerConnection[];
  trackEnabled?: boolean;
  idealWidth?: number;
  idealHeight?: number;
}

function inferFacingFromLabel(label: string, fallback: CameraFacing): CameraFacing {
  const lower = label.toLowerCase();
  if (lower.includes('back') || lower.includes('rear') || lower.includes('environment')) {
    return 'environment';
  }
  if (lower.includes('front') || lower.includes('user') || lower.includes('selfie')) {
    return 'user';
  }
  return fallback;
}

async function replacePeerVideoTrack(
  peerConnections: RTCPeerConnection[],
  newTrack: MediaStreamTrack
): Promise<void> {
  const tasks: Promise<void>[] = [];
  for (const pc of peerConnections) {
    if (!pc || pc.connectionState === 'closed') continue;
    let sender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (!sender) {
      const videoTransceiver = pc
        .getTransceivers()
        .find((tr) => tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video');
      sender = videoTransceiver?.sender;
    }
    if (sender) {
      tasks.push(sender.replaceTrack(newTrack).catch(() => {}));
    }
  }
  await Promise.all(tasks);
}

/**
 * Physically switches between front ('user') and back ('environment') camera sensors.
 * Stops existing video tracks FIRST so Android WebView/Chrome releases the camera lock,
 * enforces `{ facingMode: { exact } }` with `enumerateDevices()` `deviceId` fallback,
 * and ONLY reports the new `facingMode` once a different hardware track is active.
 */
export async function flipActiveCameraTrack(
  options: FlipActiveCameraOptions
): Promise<FlipCameraResult> {
  const {
    currentFacing,
    currentStream,
    videoElement,
    peerConnections = [],
    trackEnabled = true,
    idealWidth = 1280,
    idealHeight = 720,
  } = options;

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { switched: false, facingMode: currentFacing, stream: currentStream, reason: 'permission-or-hardware-error' };
  }

  const nextFacing: CameraFacing = currentFacing === 'user' ? 'environment' : 'user';
  const prevTracks = currentStream ? [...currentStream.getVideoTracks()] : [];
  const prevDeviceId = prevTracks[0]?.getSettings?.().deviceId || '';

  // Stop existing video tracks BEFORE requesting the opposite sensor (critical for Android camera HAL)
  for (const track of prevTracks) {
    try {
      track.stop();
    } catch {}
    try {
      currentStream?.removeTrack(track);
    } catch {}
  }

  let newVideoTrack: MediaStreamTrack | null = null;
  let actualFacing: CameraFacing = nextFacing;

  const stopTemp = (s: MediaStream | null | undefined) => {
    s?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
  };

  // 1. Try exact facingMode constraint first
  try {
    const exactStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { exact: nextFacing }, width: { ideal: idealWidth }, height: { ideal: idealHeight } },
      audio: false,
    });
    const candidate = exactStream.getVideoTracks()[0] || null;
    if (candidate) {
      const candidateDeviceId = candidate.getSettings?.().deviceId || '';
      if (!prevDeviceId || !candidateDeviceId || candidateDeviceId !== prevDeviceId) {
        newVideoTrack = candidate;
        const reportedFacing = candidate.getSettings?.().facingMode;
        if (reportedFacing === 'user' || reportedFacing === 'environment') {
          actualFacing = reportedFacing;
        }
      } else {
        stopTemp(exactStream);
      }
    }
  } catch {
    // Fallback to deviceId enumeration below
  }

  // 2. Fallback via enumerateDevices() selecting another physical videoinput sensor
  if (!newVideoTrack && typeof navigator.mediaDevices.enumerateDevices === 'function') {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
      const otherInputs = prevDeviceId
        ? videoInputs.filter((d) => d.deviceId !== prevDeviceId)
        : videoInputs.slice(1);

      const preferred =
        otherInputs.find((d) => inferFacingFromLabel(d.label || '', currentFacing) === nextFacing) ||
        otherInputs[0];

      if (preferred) {
        const devStream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: preferred.deviceId }, width: { ideal: idealWidth }, height: { ideal: idealHeight } },
          audio: false,
        });
        const candidate = devStream.getVideoTracks()[0] || null;
        if (candidate) {
          newVideoTrack = candidate;
          const reportedFacing = candidate.getSettings?.().facingMode;
          if (reportedFacing === 'user' || reportedFacing === 'environment') {
            actualFacing = reportedFacing;
          } else {
            actualFacing = inferFacingFromLabel(preferred.label || '', nextFacing);
          }
        }
      }
    } catch {
      // Fall through to restore previous camera cleanly
    }
  }

  // 3. If no second physical camera was usable, restore the original camera so video stays live
  if (!newVideoTrack) {
    try {
      const restoreConstraint: MediaTrackConstraints = prevDeviceId
        ? { deviceId: { exact: prevDeviceId }, width: { ideal: idealWidth }, height: { ideal: idealHeight } }
        : { facingMode: currentFacing, width: { ideal: idealWidth }, height: { ideal: idealHeight } };
      const restored = await navigator.mediaDevices.getUserMedia({ video: restoreConstraint, audio: false });
      const restoredTrack = restored.getVideoTracks()[0] || null;
      if (restoredTrack) {
        restoredTrack.enabled = trackEnabled;
        const targetStream = currentStream || new MediaStream();
        targetStream.addTrack(restoredTrack);
        if (videoElement) {
          videoElement.srcObject = targetStream;
          videoElement.play().catch(() => {});
        }
        await replacePeerVideoTrack(peerConnections, restoredTrack);
        return {
          switched: false,
          facingMode: currentFacing,
          stream: targetStream,
          reason: 'no-other-camera',
        };
      }
    } catch {}
    return {
      switched: false,
      facingMode: currentFacing,
      stream: currentStream,
      reason: 'permission-or-hardware-error',
    };
  }

  newVideoTrack.enabled = trackEnabled;
  const targetStream = currentStream || new MediaStream();
  targetStream.addTrack(newVideoTrack);

  if (videoElement) {
    videoElement.srcObject = targetStream;
    videoElement.play().catch(() => {});
  }

  await replacePeerVideoTrack(peerConnections, newVideoTrack);

  return {
    switched: true,
    facingMode: actualFacing,
    stream: targetStream,
  };
}
