// Legacy wrapper retained for compatibility; push prompts are handled via Lonkind's
// pre-permission system (`LonkindPermissionDialog` + `src/components/NotificationPermission.tsx`)
// so browsers never block notifications automatically on mount.
export default function NotificationPermission() {
  return null;
}
