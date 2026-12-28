/**
 * Branded Lonkind Email Templates (HTML + Plain Text) for Unified 6-Digit OTP
 * Verification & Account Security Notifications delivered via Resend.
 */

export type EmailOtpPurpose =
  | 'registration_verification'
  | 'forgot_password'
  | 'password_change'
  | 'email_change'
  | 'account_recovery'
  | 'two_factor_auth'
  | 'suspicious_login'
  | 'sensitive_operation';

export type SecurityAlertType =
  | 'password_changed'
  | 'email_changed'
  | 'suspicious_login_verified'
  | 'account_recovered';

interface PurposeCopy {
  badge: string;
  subjectPrefix: string;
  heading: string;
  body: string;
  actionNote: string;
}

const PURPOSE_COPY: Record<EmailOtpPurpose, PurposeCopy> = {
  registration_verification: {
    badge: 'Email Verification',
    subjectPrefix: 'Verify your Lonkind account',
    heading: 'Confirm your email address',
    body: 'Welcome to Lonkind! Enter the 6-digit verification code below inside Lonkind to verify your email address and finish setting up your account.',
    actionNote: 'If you did not create a Lonkind account, you can safely ignore this email.',
  },
  forgot_password: {
    badge: 'Password Recovery',
    subjectPrefix: 'Reset your Lonkind password',
    heading: 'Password recovery code',
    body: 'We received a request to reset your Lonkind password. Enter the 6-digit code below directly inside Lonkind to authorize your new password.',
    actionNote: 'If you did not request a password reset, you can safely ignore this email — your password will remain unchanged.',
  },
  password_change: {
    badge: 'Password Security',
    subjectPrefix: 'Confirm your password change',
    heading: 'Authorize password change',
    body: 'Enter the 6-digit verification code below inside Lonkind to confirm changing the password on your account.',
    actionNote: 'If you did not initiate this password change, sign out of other devices and secure your account immediately.',
  },
  email_change: {
    badge: 'Email Update',
    subjectPrefix: 'Confirm your new Lonkind email',
    heading: 'Verify your new email address',
    body: 'Enter the 6-digit verification code below inside Lonkind to confirm updating your account email address to this inbox.',
    actionNote: 'If you did not request an email change on Lonkind, ignore this message and your email will not be changed.',
  },
  account_recovery: {
    badge: 'Account Recovery',
    subjectPrefix: 'Lonkind account recovery code',
    heading: 'Recover access to your account',
    body: 'Enter the 6-digit verification code below inside Lonkind to verify your identity and continue recovering your account.',
    actionNote: 'If you did not request account recovery, you can safely ignore this message.',
  },
  two_factor_auth: {
    badge: 'Two-Factor Authentication',
    subjectPrefix: 'Your Lonkind 2FA code',
    heading: 'Two-factor verification code',
    body: 'Enter the 6-digit two-factor authentication code below inside Lonkind to complete your sign-in or security verification.',
    actionNote: 'If you did not try to sign in, change your password immediately.',
  },
  suspicious_login: {
    badge: 'Security Verification',
    subjectPrefix: 'Verify unusual sign-in on Lonkind',
    heading: 'Confirm this sign-in attempt',
    body: 'We noticed a sign-in attempt that requires an extra security check. Enter the 6-digit code below inside Lonkind if this was you.',
    actionNote: 'If you do not recognize this sign-in attempt, do not share this code and update your password right away.',
  },
  sensitive_operation: {
    badge: 'Account Security',
    subjectPrefix: 'Confirm sensitive account action',
    heading: 'Verify sensitive security action',
    body: 'To protect your Lonkind account, enter the 6-digit verification code below to confirm your requested account security operation.',
    actionNote: 'If you did not request this action, ignore this email and review your account security settings.',
  },
};

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapBrandedLayout(params: {
  badge: string;
  heading: string;
  bodyHtml: string;
  footerNote: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(params.heading)} — Lonkind</title>
</head>
<body style="margin:0;padding:0;background-color:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 16px;background-color:#0b0d12;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#131722;border:1px solid #262c3d;border-radius:18px;padding:34px 28px;">
          <tr>
            <td align="center" style="padding-bottom:20px;">
              <div style="display:inline-block;padding:6px 14px;border-radius:999px;background-color:#1e1b4b;border:1px solid #4338ca;color:#c7d2fe;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:10px;">
                ${escapeHtml(params.badge)}
              </div>
              <div style="font-size:24px;font-weight:900;letter-spacing:-0.02em;color:#ffffff;">Lonkind</div>
              <div style="font-size:16px;font-weight:700;color:#f1f5f9;margin-top:8px;">${escapeHtml(params.heading)}</div>
            </td>
          </tr>
          <tr>
            <td style="font-size:14px;line-height:1.65;color:#cbd5e1;">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="border-top:1px solid #262c3d;padding-top:18px;margin-top:20px;font-size:11px;line-height:1.6;color:#64748b;text-align:center;">
              ${escapeHtml(params.footerNote)}<br /><br />
              &copy; 2026 Lonkind Technologies &bull; <a href="https://lonkind.com" style="color:#818cf8;text-decoration:none;">lonkind.com</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderOtpVerificationEmail(params: {
  purpose: EmailOtpPurpose;
  code: string;
  recipientName?: string;
  expiresInMinutes: number;
}): { subject: string; html: string; text: string } {
  const copy = PURPOSE_COPY[params.purpose];
  const cleanCode = params.code.replace(/\D/g, '').slice(0, 6);
  const spacedCode = `${cleanCode.slice(0, 3)} ${cleanCode.slice(3)}`;
  const safeName = escapeHtml((params.recipientName || '').trim().slice(0, 60));
  const greeting = safeName ? `Hi ${safeName},` : 'Hello,';

  const subject = `${cleanCode} — ${copy.subjectPrefix} (Lonkind)`;

  const bodyHtml = `
    <p style="margin:0 0 18px 0;">${greeting}</p>
    <p style="margin:0 0 22px 0;">${escapeHtml(copy.body)}</p>
    <div style="text-align:center;margin:10px 0 24px 0;">
      <div style="display:inline-block;background-color:#1e1b4b;border:2px solid #4f46e5;border-radius:14px;padding:16px 30px;font-size:34px;font-weight:800;letter-spacing:0.22em;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">
        ${spacedCode}
      </div>
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#1c1917;border:1px solid #78350f;border-radius:12px;padding:12px 14px;margin-bottom:18px;">
      <tr>
        <td style="font-size:12px;line-height:1.55;color:#fde68a;">
          <strong style="color:#fef3c7;">Security Warning:</strong> This code expires in <strong>${params.expiresInMinutes} minutes</strong> and can only be used once. <strong>Never share this code with anyone</strong> — Lonkind staff will never ask you for a verification code.
        </td>
      </tr>
    </table>
  `;

  const html = wrapBrandedLayout({
    badge: copy.badge,
    heading: copy.heading,
    bodyHtml,
    footerNote: copy.actionNote,
  });

  const text = [
    safeName ? `Hi ${(params.recipientName || '').trim()},` : 'Hello,',
    '',
    copy.body,
    '',
    `Your 6-digit Lonkind verification code: ${cleanCode}`,
    `Expires in: ${params.expiresInMinutes} minutes (single-use).`,
    '',
    'SECURITY WARNING: Never share this code with anyone. Lonkind staff will never ask for your verification code.',
    '',
    copy.actionNote,
    '— Lonkind Technologies (https://lonkind.com)',
  ].join('\n');

  return { subject, html, text };
}

export function renderSecurityNotificationEmail(params: {
  type: SecurityAlertType;
  recipientName?: string;
  timestampIso?: string;
  detail?: string;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml((params.recipientName || '').trim().slice(0, 60));
  const greeting = safeName ? `Hi ${safeName},` : 'Hello,';
  const when = params.timestampIso
    ? new Date(params.timestampIso).toUTCString()
    : new Date().toUTCString();

  const metaByType: Record<
    SecurityAlertType,
    { badge: string; subject: string; heading: string; message: string; advice: string }
  > = {
    password_changed: {
      badge: 'Security Alert',
      subject: 'Your Lonkind password was changed',
      heading: 'Password successfully updated',
      message:
        'Your Lonkind account password was just updated after 6-digit verification, and existing sessions have been refreshed for your protection.',
      advice:
        'If you did not make this change, recover your account immediately on lonkind.com or contact support@lonkind.com.',
    },
    email_changed: {
      badge: 'Security Alert',
      subject: 'Your Lonkind email address was updated',
      heading: 'Email address updated',
      message:
        'The primary email address linked to your Lonkind account was updated after 6-digit verification.',
      advice:
        'If you did not authorize this email change, contact support@lonkind.com immediately.',
    },
    suspicious_login_verified: {
      badge: 'Security Alert',
      subject: 'New sign-in verified on Lonkind',
      heading: 'Sign-in confirmed',
      message: 'A sign-in attempt on your Lonkind account was confirmed with a 6-digit verification code.',
      advice:
        'If you do not recognize this sign-in, change your password right away in Settings.',
    },
    account_recovered: {
      badge: 'Security Alert',
      subject: 'Your Lonkind account recovery completed',
      heading: 'Account recovery completed',
      message: 'Account recovery verification was completed for your Lonkind account.',
      advice:
        'If you did not authorize this recovery, contact support@lonkind.com immediately.',
    },
  };

  const info = metaByType[params.type];
  const extraDetail = params.detail ? escapeHtml(params.detail.slice(0, 200)) : '';

  const bodyHtml = `
    <p style="margin:0 0 16px 0;">${greeting}</p>
    <p style="margin:0 0 16px 0;">${escapeHtml(info.message)}</p>
    ${extraDetail ? `<p style="margin:0 0 16px 0;padding:12px 14px;border-radius:10px;background-color:#0f172a;border:1px solid #1e293b;font-size:13px;color:#e2e8f0;">${extraDetail}</p>` : ''}
    <p style="margin:0 0 18px 0;font-size:12px;color:#94a3b8;"><strong>Time (UTC):</strong> ${escapeHtml(when)}</p>
    <p style="margin:0 0 10px 0;font-size:13px;color:#fca5a5;">${escapeHtml(info.advice)}</p>
  `;

  const html = wrapBrandedLayout({
    badge: info.badge,
    heading: info.heading,
    bodyHtml,
    footerNote: 'You are receiving this mandatory security alert because it relates to your Lonkind account.',
  });

  const text = [
    safeName ? `Hi ${(params.recipientName || '').trim()},` : 'Hello,',
    '',
    info.message,
    ...(params.detail ? ['', params.detail] : []),
    '',
    `Time (UTC): ${when}`,
    '',
    info.advice,
    '— Lonkind Technologies (https://lonkind.com)',
  ].join('\n');

  return { subject: info.subject, html, text };
}

export function renderWelcomeEmail(params: {
  recipientName?: string;
  handle?: string;
}): { subject: string; html: string; text: string } {
  const cleanName = (params.recipientName || '').trim().slice(0, 60);
  const safeName = escapeHtml(cleanName);
  const cleanHandle = (params.handle || '').trim().replace(/^@+/, '').slice(0, 40);
  const safeHandle = escapeHtml(cleanHandle);
  const greeting = safeName ? `Hi ${safeName},` : 'Hello,';
  const subject = 'Welcome to Lonkind — Your creator space is ready!';

  const handleLine = safeHandle
    ? `<p style="margin:0 0 14px 0;font-size:13px;color:#94a3b8;">Your handle: <strong style="color:#c7d2fe;">@${safeHandle}</strong></p>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 16px 0;">${greeting}</p>
    <p style="margin:0 0 16px 0;">Welcome to <strong>Lonkind</strong>! Connect with inspiring creators, watch live streams, join communities, and share posts, Reels, photos, and music with people who share your vibe.</p>
    ${handleLine}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;margin:16px 0 22px 0;">
      <tr>
        <td style="font-size:13px;line-height:1.7;color:#cbd5e1;">
          &bull; Follow creators and explore trending posts &amp; Reels<br />
          &bull; Join live streams or start your own broadcast anytime<br />
          &bull; Customize your profile and explore communities &amp; marketplace
        </td>
      </tr>
    </table>
    <div style="text-align:center;margin:8px 0 20px 0;">
      <a href="https://lonkind.com" style="display:inline-block;background-color:#4f46e5;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:12px;">
        Open Lonkind
      </a>
    </div>
  `;

  const html = wrapBrandedLayout({
    badge: 'Welcome to Lonkind',
    heading: 'Your creator space is ready',
    bodyHtml,
    footerNote:
      'You received this welcome email because you joined Lonkind. Need help? Visit https://lonkind.com/help.',
  });

  const text = [
    cleanName ? `Hi ${cleanName},` : 'Hello,',
    '',
    'Welcome to Lonkind! Connect with inspiring creators, watch live streams, join communities, and share posts, Reels, photos, and music.',
    ...(cleanHandle ? ['', `Your handle: @${cleanHandle}`] : []),
    '',
    '- Follow creators and explore trending posts & Reels',
    '- Join live streams or start your own broadcast anytime',
    '- Customize your profile and explore communities & marketplace',
    '',
    'Open Lonkind: https://lonkind.com',
    'Need help? Visit https://lonkind.com/help',
    '— Lonkind Technologies (https://lonkind.com)',
  ].join('\n');

  return { subject, html, text };
}
