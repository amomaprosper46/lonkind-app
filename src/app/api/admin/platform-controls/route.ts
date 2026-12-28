import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import { FieldValue } from 'firebase-admin/firestore';
import {
  admin2faRequiredResponse,
  checkAdminStepUpSession,
  extractAuditRequestMeta,
} from '@/lib/admin-2fa';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';
import {
  clearSupportForwardEmailCache,
  getSupportRoutingConfig,
  sendAdminAlertEmail,
} from '@/lib/admin-alert-email';
import {
  DEFAULT_SUPPORT_AUTORESPONDER_CONFIG,
  getSupportAutoresponderConfig,
} from '@/lib/support-autoresponder';

export const dynamic = 'force-dynamic';

async function verifyLonkindAdmin(req: NextRequest): Promise<{ uid: string; email?: string } | null> {
  const result = await verifySuperAdminRequest(req);
  if (!result.authorized) return null;
  return { uid: result.uid, email: result.email };
}

export async function GET() {
  try {
    const [eventsSnap, giftOverridesSnap, payoutControlsSnap, supportAutoresponder, supportRouting] =
      await Promise.all([
        adminDb.collection('platform_settings').doc('events').get(),
        adminDb.collection('platform_settings').doc('gift_overrides').get(),
        adminDb.collection('platform_settings').doc('payout_controls').get(),
        getSupportAutoresponderConfig(),
        getSupportRoutingConfig(),
      ]);

    return NextResponse.json({
      success: true,
      events: eventsSnap.exists ? eventsSnap.data() : {
        eventActive: false,
        eventName: 'Lonkind Creator Festival',
        eventBannerText: 'Special Event Live! Send a Free Event Gift today!',
        freeGiftId: 'rose',
        freeGiftDailyLimit: 1,
      },
      giftOverrides: giftOverridesSnap.exists ? giftOverridesSnap.data() : {},
      payoutControls: payoutControlsSnap.exists
        ? {
            payoutsFrozen: Boolean(payoutControlsSnap.data()?.payoutsFrozen),
            freezeReason: payoutControlsSnap.data()?.freezeReason || '',
          }
        : { payoutsFrozen: false, freezeReason: '' },
      supportAutoresponder,
      supportRouting,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load platform controls' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const adminUser = await verifyLonkindAdmin(req);
  if (!adminUser) {
    return NextResponse.json({ error: 'Unauthorized: Lonkind Admin access required.' }, { status: 403 });
  }

  const auditMeta = extractAuditRequestMeta(req);
  const rl = checkRateLimit({
    namespace: 'admin_platform_controls',
    key: adminUser.uid,
    ...RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await req.json();
    const { action } = body;

    // Require 2FA step-up for high-risk role/balance mutations and UNFREEZING payouts
    // (Instant emergency freeze with verified Super-Admin is allowed so an attack can be halted in 1 click).
    const highRiskActions = new Set([
      'grant_event_reward',
      'update_user_role',
      'set_user_role',
      'set_payout_freeze',
    ]);
    const requires2fa =
      highRiskActions.has(String(action || '')) &&
      !(action === 'set_payout_freeze' && body.payoutsFrozen === true);
    if (requires2fa) {
      const stepUp = await checkAdminStepUpSession(req, adminUser.uid);
      if (!stepUp.verified) {
        await writeSecurityAuditLog({
          action: 'admin_platform_control',
          actorUid: adminUser.uid,
          ...auditMeta,
          status: 'blocked',
          details: { action, reason: 'ADMIN_2FA_REQUIRED' },
        });
        return admin2faRequiredResponse(stepUp.reason);
      }
    }

    await writeSecurityAuditLog({
      action: action === 'update_user_role' || action === 'set_user_role' ? 'admin_role_change' : 'admin_platform_control',
      actorUid: adminUser.uid,
      ...auditMeta,
      status: 'success',
      details: { action },
    });

    // 1. Set Free Gift of the Day / Active Event Configuration
    if (action === 'set_event_config') {
      const {
        eventActive,
        eventName,
        eventBannerText,
        freeGiftId,
        freeGiftDailyLimit,
      } = body;

      const payload = {
        eventActive: Boolean(eventActive),
        eventName: String(eventName || 'Lonkind Special Event').trim(),
        eventBannerText: String(eventBannerText || '').trim(),
        freeGiftId: String(freeGiftId || 'rose'),
        freeGiftDailyLimit: Math.max(1, Number(freeGiftDailyLimit) || 1),
        updatedBy: adminUser.uid,
        updatedAt: FieldValue.serverTimestamp(),
      };

      await adminDb.collection('platform_settings').doc('events').set(payload, { merge: true });

      return NextResponse.json({
        success: true,
        message: payload.eventActive
          ? `Event "${payload.eventName}" is now LIVE with Free Gift: ${payload.freeGiftId.toUpperCase()}!`
          : 'Event & Free Gift mode has been turned off.',
        events: payload,
      });
    }

    // 2. Grant Event Coins / Diamonds / Free Gift Drop to a specific user or all users
    if (action === 'grant_event_reward') {
      const { targetIdentifier, rewardType, amount, reason, broadcastToAll } = body;
      const numAmount = Math.floor(Number(amount) || 0);
      if (numAmount <= 0 || numAmount > 1_000_000) {
        return NextResponse.json({ error: 'Amount must be between 1 and 1,000,000.' }, { status: 400 });
      }

      const fieldToIncrement = rewardType === 'diamonds' ? 'diamonds' : 'coins';

      if (broadcastToAll) {
        const usersSnap = await adminDb.collection('users').limit(400).get();
        const batch = adminDb.batch();
        usersSnap.docs.forEach((uDoc) => {
          batch.update(uDoc.ref, {
            [fieldToIncrement]: FieldValue.increment(numAmount),
          });
        });
        await batch.commit();

        await adminDb.collection('wallet_audit_logs').add({
          type: 'admin_event_drop_all',
          userId: 'ALL_USERS',
          diamondAmount: rewardType === 'diamonds' ? numAmount : 0,
          coinAmount: rewardType === 'coins' ? numAmount : 0,
          details: `Lonkind Admin Event Drop (+${numAmount} ${fieldToIncrement}) to ${usersSnap.size} users: ${reason || 'Special Event'}`,
          timestamp: FieldValue.serverTimestamp(),
        });

        return NextResponse.json({
          success: true,
          message: `Successfully dropped +${numAmount.toLocaleString()} ${fieldToIncrement} to ${usersSnap.size} users!`,
        });
      }

      const cleanTarget = String(targetIdentifier || '').trim().replace(/^@/, '');
      if (!cleanTarget) {
        return NextResponse.json({ error: 'Please enter a user @handle, email, or UID.' }, { status: 400 });
      }

      let targetDoc = await adminDb.collection('users').doc(cleanTarget).get();
      if (!targetDoc.exists) {
        const byHandle = await adminDb.collection('users').where('handle', '==', cleanTarget.toLowerCase()).limit(1).get();
        if (!byHandle.empty) {
          targetDoc = byHandle.docs[0];
        } else {
          const byEmail = await adminDb.collection('users').where('email', '==', cleanTarget.toLowerCase()).limit(1).get();
          if (!byEmail.empty) {
            targetDoc = byEmail.docs[0];
          }
        }
      }

      if (!targetDoc.exists) {
        return NextResponse.json({ error: `User "${cleanTarget}" not found.` }, { status: 404 });
      }

      await targetDoc.ref.update({
        [fieldToIncrement]: FieldValue.increment(numAmount),
      });

      const targetData = targetDoc.data() || {};

      // Send an official notification from Lonkind
      await targetDoc.ref.collection('notifications').add({
        type: 'new_message',
        fromUser: {
          uid: adminUser.uid,
          name: 'Lonkind',
          handle: 'lonkind',
          avatarUrl: 'https://lonkind.com/logo.png',
        },
        messageSnippet: `🎁 Lonkind Event Reward: You received +${numAmount.toLocaleString()} ${fieldToIncrement.toUpperCase()}! (${reason || 'Admin Event Gift'})`,
        timestamp: FieldValue.serverTimestamp(),
        read: false,
      });

      await adminDb.collection('wallet_audit_logs').add({
        type: 'admin_grant',
        userId: targetDoc.id,
        diamondAmount: rewardType === 'diamonds' ? numAmount : 0,
        coinAmount: rewardType === 'coins' ? numAmount : 0,
        details: `Admin granted +${numAmount} ${fieldToIncrement} to @${targetData.handle || targetDoc.id}: ${reason || 'Admin Grant'}`,
        timestamp: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({
        success: true,
        message: `Granted +${numAmount.toLocaleString()} ${fieldToIncrement} to ${targetData.name || cleanTarget} (@${targetData.handle || ''})!`,
      });
    }

    // 3. Update User Permissions & Badges (Verified Checkmark, Badges, Moderator/Admin role)
    if (action === 'update_user_permissions') {
      const { targetIdentifier, isProfessional, isAdmin, badgeToToggle } = body;
      const cleanTarget = String(targetIdentifier || '').trim().replace(/^@/, '');
      if (!cleanTarget) {
        return NextResponse.json({ error: 'Please enter a user @handle, email, or UID.' }, { status: 400 });
      }

      let targetDoc = await adminDb.collection('users').doc(cleanTarget).get();
      if (!targetDoc.exists) {
        const byHandle = await adminDb.collection('users').where('handle', '==', cleanTarget.toLowerCase()).limit(1).get();
        if (!byHandle.empty) {
          targetDoc = byHandle.docs[0];
        } else {
          const byEmail = await adminDb.collection('users').where('email', '==', cleanTarget.toLowerCase()).limit(1).get();
          if (!byEmail.empty) {
            targetDoc = byEmail.docs[0];
          }
        }
      }

      if (!targetDoc.exists) {
        return NextResponse.json({ error: `User "${cleanTarget}" not found.` }, { status: 404 });
      }

      const currentData = targetDoc.data() || {};
      const updates: Record<string, any> = {};

      if (typeof isProfessional === 'boolean') {
        updates.isProfessional = isProfessional;
      }
      if (typeof isAdmin === 'boolean') {
        updates.isAdmin = isAdmin;
        if (isAdmin) {
          await adminDb.collection('admins').doc(targetDoc.id).set({ addedAt: new Date(), addedBy: adminUser.uid }, { merge: true });
        } else if (targetDoc.id !== adminUser.uid) {
          await adminDb.collection('admins').doc(targetDoc.id).delete().catch(() => {});
        }
      }
      if (badgeToToggle) {
        const currentBadges: string[] = Array.isArray(currentData.badges) ? currentData.badges : [];
        if (currentBadges.includes(badgeToToggle)) {
          updates.badges = currentBadges.filter((b) => b !== badgeToToggle);
        } else {
          updates.badges = [...currentBadges, badgeToToggle];
        }
      }

      await targetDoc.ref.update(updates);

      return NextResponse.json({
        success: true,
        message: `Updated permissions & badges for ${currentData.name || cleanTarget} (@${currentData.handle || ''}).`,
        updatedFields: updates,
      });
    }

    // 4. Save Custom or AI-Generated Gift Video URL to Live Catalog Overrides
    if (action === 'save_gift_video') {
      const { giftId, videoUrl } = body;
      if (!giftId || !videoUrl) {
        return NextResponse.json({ error: 'giftId and videoUrl are required.' }, { status: 400 });
      }

      await adminDb.collection('platform_settings').doc('gift_overrides').set(
        {
          [giftId]: {
            videoUrl: String(videoUrl).trim(),
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: adminUser.uid,
          },
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        message: `Gift video for "${giftId.toUpperCase()}" is now live across all streams!`,
      });
    }

    // 5. Generate 3D CGI Gift Video via Google Veo 2 / Gemini Video API or fal.ai Kling/Luma
    if (action === 'generate_ai_gift_video') {
      const { giftId, prompt, engine = 'veo2' } = body;
      if (!prompt) {
        return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });
      }

      const fullCgiPrompt = `3D Unreal Engine 5 cinematic virtual gift animation: ${prompt}. Isolated in the center of a pure pitch-black #000000 void background, volumetric gold and neon lighting, glowing magical particles, no floor, no background clutter, ultra-detailed 60fps game reward VFX.`;

      // Option A: fal.ai (Kling / Luma Ray 2) if FAL_KEY is configured
      const falKey = process.env.FAL_KEY;
      if (engine === 'fal' && falKey) {
        const falRes = await fetch('https://fal.run/fal-ai/luma-dream-machine', {
          method: 'POST',
          headers: {
            Authorization: `Key ${falKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            prompt: fullCgiPrompt,
            aspect_ratio: '9:16',
          }),
        });
        const falData = await falRes.json();
        const generatedUrl = falData?.video?.url || falData?.url;
        if (!falRes.ok || !generatedUrl) {
          throw new Error(falData?.detail || falData?.error || 'fal.ai video generation failed.');
        }
        return NextResponse.json({
          success: true,
          videoUrl: generatedUrl,
          giftId,
          promptUsed: fullCgiPrompt,
        });
      }

      // Option B: Google Veo 2 (`veo-2.0-generate-001`) via Gemini API Key
      const geminiKey = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
      if (!geminiKey) {
        return NextResponse.json(
          {
            error:
              'NoGOOGLE_GENAI_API_KEY or FAL_KEY found in environment variables. You can add GOOGLE_GENAI_API_KEY (for Google Veo 2) or FAL_KEY (for Kling/Luma), or upload any MP4/WebM gift video directly below!',
          },
          { status: 400 }
        );
      }

      const veoStartRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/veo-2.0-generate-001:predictLongRunning?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instances: [{ prompt: fullCgiPrompt }],
            parameters: {
              aspectRatio: '9:16',
              sampleCount: 1,
              durationSeconds: 5,
            },
          }),
        }
      );

      const veoStartData = await veoStartRes.json();
      if (!veoStartRes.ok || !veoStartData.name) {
        throw new Error(
          veoStartData?.error?.message ||
            'Google Veo 2 API requires billing/access enabled on your GOOGLE_GENAI_API_KEY, or you can upload an MP4/WebM directly.'
        );
      }

      // Poll up to 45 seconds for operation completion
      const opName = veoStartData.name;
      for (let attempt = 0; attempt < 15; attempt++) {
        await new Promise((r) => setTimeout(r, 3000));
        const pollRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${opName}?key=${geminiKey}`
        );
        const pollData = await pollRes.json();
        if (pollData.done) {
          const videoUri =
            pollData?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ||
            pollData?.response?.videos?.[0]?.uri;
          if (videoUri) {
            const finalUrl = videoUri.includes('?')
              ? `${videoUri}&key=${geminiKey}`
              : `${videoUri}?key=${geminiKey}`;
            return NextResponse.json({
              success: true,
              videoUrl: finalUrl,
              giftId,
              promptUsed: fullCgiPrompt,
            });
          }
          throw new Error('Veo 2 finished but returned no video URI.');
        }
      }

      return NextResponse.json(
        {
          error: 'Video generation is still processing on Google Veo 2. Please try again in a moment.',
        },
        { status: 202 }
      );
    }

    if (action === 'set_payout_freeze') {
      const frozen = Boolean(body.payoutsFrozen);
      const freezeReason = String(body.reason || (frozen ? 'Founder emergency freeze triggered' : 'Payouts resumed by founder')).slice(0, 240);

      await adminDb.collection('platform_settings').doc('payout_controls').set(
        {
          payoutsFrozen: frozen,
          freezeReason,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: adminUser.uid,
        },
        { merge: true }
      );

      await sendAdminAlertEmail({
        kind: 'payout_security_alert',
        subject: frozen
          ? '[URGENT] Lonkind Global Bank Payouts FROZEN by Admin'
          : '[Lonkind Security] Global Bank Payout Freeze Lifted',
        headline: frozen ? 'GLOBAL PAYOUT KILL SWITCH ACTIVATED' : 'GLOBAL PAYOUT KILL SWITCH LIFTED',
        fields: [
          { label: 'Admin UID', value: adminUser.uid },
          { label: 'Status', value: frozen ? 'ALL BANK PAYOUTS FROZEN' : 'PAYOUTS ACTIVE' },
          { label: 'Reason', value: freezeReason },
        ],
        bodyText: frozen
          ? 'All automated and queued Flutterwave and Paystack withdrawals are blocked immediately.'
          : '2FA-verified Super-Admin lifted the global payout freeze.',
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        payoutsFrozen: frozen,
        freezeReason,
        message: frozen
          ? 'EMERGENCY PAYOUT FREEZE ENABLED: All bank withdrawals are immediately paused.'
          : 'Payout freeze lifted: verified creator withdrawals can resume.',
      });
    }

    if (action === 'set_support_autoresponder') {
      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : true;
      const awayMode = Boolean(body.awayMode);
      const standardSubject =
        String(body.standardSubject || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardSubject)
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, 140) || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardSubject;
      const standardMessage =
        String(body.standardMessage || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardMessage)
          .trim()
          .slice(0, 1200) || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardMessage;
      const awaySubject =
        String(body.awaySubject || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.awaySubject)
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, 140) || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.awaySubject;
      const awayMessage =
        String(body.awayMessage || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.awayMessage)
          .trim()
          .slice(0, 1200) || DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.awayMessage;

      await adminDb.collection('platform_settings').doc('support_autoresponder').set(
        {
          enabled,
          awayMode,
          standardSubject,
          standardMessage,
          awaySubject,
          awayMessage,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: adminUser.uid,
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        supportAutoresponder: {
          enabled,
          awayMode,
          standardSubject,
          standardMessage,
          awaySubject,
          awayMessage,
        },
        message: awayMode
          ? 'Support Away Mode ON: visitors and users submitting tickets now receive your automated Away message.'
          : enabled
          ? 'Support Auto-Responder ON: users receive instant confirmation replies.'
          : 'Support Auto-Responder disabled.',
      });
    }

    if (action === 'set_support_forward_email') {
      const nextEmail = String(body.forwardToEmail || '')
        .trim()
        .toLowerCase();
      const alsoDeliverToSupport = Boolean(body.alsoDeliverToSupport);
      if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return NextResponse.json(
          { error: 'Please enter a valid active destination email address.' },
          { status: 400 }
        );
      }

      await adminDb.collection('platform_settings').doc('support_routing').set(
        {
          forwardToEmail: nextEmail,
          alsoDeliverToSupport,
          supportEmailRenewed: alsoDeliverToSupport,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: adminUser.uid,
        },
        { merge: true }
      );
      clearSupportForwardEmailCache();

      return NextResponse.json({
        success: true,
        supportRouting: { forwardToEmail: nextEmail, alsoDeliverToSupport },
        message: alsoDeliverToSupport
          ? `Support & Admin alerts deliver to ${nextEmail} AND support@lonkind.com.`
          : `All support tickets & Admin 2FA codes redirect directly to ${nextEmail}.`,
      });
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[platform-controls] POST error:', err);
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}
