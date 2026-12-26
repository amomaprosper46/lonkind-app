import { permanentRedirect } from 'next/navigation';

export default function LegacyPrivacyPolicyRedirectPage() {
  permanentRedirect('/privacy');
}
