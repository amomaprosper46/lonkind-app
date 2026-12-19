/**
 * Lonkind Safety, Reporting & Child-Safety Priority Policy
 * Pure module (zero Firebase/Next runtime imports) for deterministic CI unit testing.
 */

export type ReportContentType =
  | 'post'
  | 'video'
  | 'comment'
  | 'message'
  | 'user'
  | 'livestream';

export type ReportPriority = 'HIGH' | 'NORMAL';
export type AdminDisplayStatus = 'Pending' | 'Reviewed' | 'Action Taken';

export interface SafetyReportCategoryOption {
  id: string;
  label: string;
  icon: string;
  desc: string;
  priority: ReportPriority;
}

export const SAFETY_REPORT_CATEGORIES: SafetyReportCategoryOption[] = [
  {
    id: 'Child Safety',
    label: 'Child Safety / Minor in danger',
    icon: '🆘',
    desc: 'Zero tolerance: child exploitation, grooming, abuse, or minor in danger (Priority HIGH)',
    priority: 'HIGH',
  },
  {
    id: 'Harassment',
    label: 'Harassment / Bullying',
    icon: '🚫',
    desc: 'Targeting individuals with abuse, intimidation, or malicious intent',
    priority: 'NORMAL',
  },
  {
    id: 'Nudity',
    label: 'Sexual Content / Nudity',
    icon: '🔞',
    desc: 'Explicit sexual content, nudity, or non-consensual imagery',
    priority: 'NORMAL',
  },
  {
    id: 'Scam/Fraud',
    label: 'Fraud / Scam',
    icon: '💸',
    desc: 'Phishing, financial scams, impersonation for money, or fraud',
    priority: 'NORMAL',
  },
  {
    id: 'Hate Speech',
    label: 'Hate / Threat',
    icon: '⚠️',
    desc: 'Hate speech, discrimination, violent threats, or self-harm encouragement',
    priority: 'NORMAL',
  },
  {
    id: 'Spam',
    label: 'Spam / Fake Account',
    icon: '📩',
    desc: 'Spam, bot activity, misleading promotions, or fake accounts',
    priority: 'NORMAL',
  },
  {
    id: 'Other',
    label: 'Other',
    icon: '❓',
    desc: 'Something else violating Lonkind Safety & Community Rules',
    priority: 'NORMAL',
  },
];

export const SAFETY_REPORT_CONFIRMATION_MESSAGE =
  'Thank you. We have received your report. We review safety reports within 24 hours.';

export function isChildSafetyCategory(category?: string | null): boolean {
  const norm = String(category || '').trim().toLowerCase();
  if (!norm) return false;
  return (
    norm.includes('child safety') ||
    norm.includes('minor in danger') ||
    norm.includes('csae') ||
    norm.includes('child sexual')
  );
}

export function resolveReportPriority(category?: string | null, explicitPriority?: string | null): ReportPriority {
  if (String(explicitPriority || '').toUpperCase() === 'HIGH') return 'HIGH';
  return isChildSafetyCategory(category) ? 'HIGH' : 'NORMAL';
}

export function normalizeAdminReportStatus(
  status?: string | null,
  actionTaken?: string | null
): AdminDisplayStatus {
  const s = String(status || '').toLowerCase();
  const a = String(actionTaken || '').toLowerCase();
  if (s === 'hidden' || a.includes('delete') || a.includes('ban') || a.includes('restrict') || a.includes('hide') || a.includes('warn')) {
    return 'Action Taken';
  }
  if (s === 'resolved' || s === 'ignored' || s === 'reviewed') {
    return 'Reviewed';
  }
  return 'Pending';
}

function extractReportTimestampMs(report: Record<string, any>): number {
  const raw = report?.created_at ?? report?.timestamp;
  if (!raw) return 0;
  if (typeof raw?.toDate === 'function') {
    try {
      return raw.toDate().getTime() || 0;
    } catch {
      return 0;
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

/**
 * Sorts moderation reports with HIGH-priority Child Safety reports ALWAYS first,
 * followed by newest reports first.
 */
export function sortReportsForAdmin<T extends Record<string, any>>(reports: T[]): T[] {
  return [...reports].sort((a, b) => {
    const aHigh = resolveReportPriority(a.category || a.reportReason, a.priority) === 'HIGH' ? 1 : 0;
    const bHigh = resolveReportPriority(b.category || b.reportReason, b.priority) === 'HIGH' ? 1 : 0;
    if (aHigh !== bHigh) return bHigh - aHigh;
    return extractReportTimestampMs(b) - extractReportTimestampMs(a);
  });
}

export const SAFETY_AND_COMMUNITY_RULES: Array<{ title: string; detail: string }> = [
  {
    title: 'Minimum Age Requirement (13+ Policy)',
    detail:
      'Lonkind is for users 13+ only. No one under 13 allowed. (Creator monetization, gifting, and payouts additionally require users to be 18+.)',
  },
  {
    title: 'Zero Tolerance for Child Exploitation',
    detail:
      'Zero tolerance for child sexual content, grooming, or exploitation. Any violation results in immediate hiding, permanent account ban, and escalation.',
  },
  {
    title: 'Protect Minors’ Private Information',
    detail:
      'Do not share private info of minors (school, address, phone, or identifying family details) anywhere in posts, videos, comments, chat, or live streams.',
  },
  {
    title: 'No Abuse, Explicit Content, Fraud, or Hate',
    detail:
      'No sexual content, harassment, fraud, or hate. Respect every community member across posts, comments, direct messages, and live broadcasts.',
  },
  {
    title: '24-Hour Safety Review & Child Safety Fast-Track',
    detail:
      'Reports are reviewed within 24 hours. Child Safety reports are reviewed first with HIGH priority and immediate content hiding.',
  },
  {
    title: 'Emergency Reporting',
    detail:
      'If you see a child in danger, report in-app immediately using the 3-dot Report menu ("Child Safety / Minor in danger") and contact local authorities.',
  },
];
