import { genkit } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import * as zlib from "zlib";
import * as admin from 'firebase-admin';
import * as logger from "firebase-functions/logger";
import { onRequest, onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import {
  appendLonkiImageTurnToSession,
  createLonkiFlows,
  LONKIND_PLATFORM_MODULES,
  normalizeImageMimeType,
} from "./lonki";

// 1. Core Firebase Initialization (Unified for all features)
if (!admin.apps.length) {
  admin.initializeApp();
}
const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

// 2. Initialize Production Genkit Instance
const ai = genkit({
  plugins: [googleAI({ apiVersion: 'v1beta' })],
});

// ==========================================
// 🧠 FEATURE A: AUTONOMOUS NEWS REPORTER FLOW
// ==========================================

interface SerperNewsArticle {
  title: string;
  snippet: string;
}

/**
 * Helper: Hits a low-cost search API to grab live contextual news updates.
 */
async function fetchLatestNews(query: string): Promise<string> {
  try {
    const response = await fetch('https://google.serper.dev/news', {
      method: 'POST',
      headers: {
        'X-API-KEY': process.env.SERPER_API_KEY || '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ 
        q: query, 
        gl: 'ng', // Target the Nigerian tech ecosystem
        num: 3    
      }), 
    });
    
    const data = await response.json() as { news?: SerperNewsArticle[] };
    
    if (!data.news || data.news.length === 0) {
      logger.warn('Serper API returned zero news entries.');
      return '';
    }

    return data.news.map((n) => `${n.title}: ${n.snippet}`).join('\n');
  } catch (error: any) {
    logger.error('Failed to fetch web news context:', error.message);
    return '';
  }
}

/**
 * Genkit Production Automation Pipeline Flow
 */
export const autonomousNewsReporter = ai.defineFlow(
  {
    name: 'autonomousNewsReporter',
  },
  async () => {
    const newsContext = await fetchLatestNews('tech startup innovation investment Nigeria');
    
    // B. Call Gemini using production naming syntax
    const llmResponse = await ai.generate({
      model: 'googleai/gemini-3.5-flash-lite',
      prompt: `
        You are Lonkind's automated news reporter anchor. Your voice is smart, analytical, and highly engaging.
        ${newsContext ? `Using the following raw recent news data snippets, extract the single most impactful story and write a concise, powerful social media post for our application timeline.` : `Write a concise, powerful social media post about recent tech innovations or startups for our application timeline based on your knowledge.`}
        
        Strict Guidelines:
        - Do not use hashtags under any circumstances.
        - Keep the content punchy, direct, and under 280 characters.
        - Focus purely on genuine factual data; do not introduce editorial bias.
        
        ${newsContext ? `Raw News Data:\n${newsContext}` : ''}
      `,
    });

    const postContent = llmResponse.text;

    if (!postContent) {
      throw new Error('Gemini failed to yield text output content.');
    }

    const SYSTEM_BOT_UID = 'system-news-reporter';
    const newPostRef = db.collection('posts').doc();

    await newPostRef.set({
      content: postContent.trim(),
      author: {
        uid: SYSTEM_BOT_UID,
        name: 'Lonkind News Bot',
        handle: 'lonkindnews',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=lonkindnews',
        isProfessional: true,
        badges: ['Top Creator'],
      },
      isAutomated: true,
      groupId: null, // REQUIRED: Makes post visible on home feed and explore timeline
      mediaUrl: null,
      mediaType: null,
      timestamp: FieldValue.serverTimestamp(),
      reactions: { like: 0, love: 0, laugh: 0, sad: 0 },
      comments: 0,
    });

    return { success: true, postId: newPostRef.id };
  }
);

/**
 * Automated Trigger Instance (6-Hour Heartbeat Cadence)
 */
export const scheduledNewsReporter = onSchedule(
  {
    schedule: "0 */6 * * *", 
    timeZone: "Africa/Lagos", 
    secrets: ["GEMINI_API_KEY", "SERPER_API_KEY"], 
    memory: "512MiB",
    timeoutSeconds: 120, 
  },
  async () => {
    logger.info("⏰ Heartbeat triggered: Executing autonomous news reporter worker...");
    try {
      const result = await autonomousNewsReporter();
      logger.info(`✅ Success! Posted update to timeline. Firestore Post ID: ${result.postId}`);
    } catch (error: any) {
      logger.error("❌ Scheduled function run crashed:", error.message);
    }
  }
);

/**
 * Manual Trigger Instance (HTTP Endpoint for Admin Testing)
 */
export const manualNewsReporterTrigger = onRequest(
  {
    secrets: ["GEMINI_API_KEY", "SERPER_API_KEY"],
    memory: "512MiB",
    timeoutSeconds: 120,
    cors: true,
  },
  async (req, res) => {
    logger.info("⚡ Manual Trigger: Executing autonomous news reporter worker...");
    try {
      const result = await autonomousNewsReporter();
      logger.info(`✅ Success! Posted update to timeline. Firestore Post ID: ${result.postId}`);
      res.status(200).json({ success: true, message: "News Reporter ran successfully", postId: result.postId });
    } catch (error: any) {
      logger.error("❌ Manual function run crashed:", error.message);
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

/**
 * Scheduled Trigger for Lonkind Vibes (@lonkindvibes) — Every 4 Hours.
 * Posts social pictures, polls & banter so the discovery feed always feels alive.
 */
const VIBES_SCHEDULED_POOL: Array<{
  category: string;
  content: string;
  hashtags: string[];
  imageUrl: string;
}> = [
  {
    category: "pop_culture",
    content: "Late night playlist check: drop the one song you never skip no matter the mood 🎧🔥 #popculture #music #lonkindvibes",
    hashtags: ["#popculture", "#music", "#lonkindvibes"],
    imageUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1080&q=80",
  },
  {
    category: "creator_trends",
    content: "Creators, what time of day do you record your best videos — early morning focus or midnight energy? 🎥✨ #creators #lifestyle #lonkind",
    hashtags: ["#creators", "#lifestyle", "#lonkind"],
    imageUrl: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1080&q=80",
  },
  {
    category: "entertainment",
    content: "Be honest: which Afrobeats or concert moment from this year still lives rent-free in your head? 🎤🔥 #music #afrobeats #lonkindvibes",
    hashtags: ["#music", "#afrobeats", "#lonkindvibes"],
    imageUrl: "https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1080&q=80",
  },
  {
    category: "sports",
    content: "Matchday energy check — which fanbase gets the loudest right after a 90th-minute winner? ⚽🏆 #matchday #sports #banter",
    hashtags: ["#matchday", "#sports", "#banter"],
    imageUrl: "https://images.unsplash.com/photo-1574629810360-7efbbe195018?auto=format&fit=crop&w=1080&q=80",
  },
];

export const scheduledVibesContentBot = onSchedule(
  {
    schedule: "0 */4 * * *",
    timeZone: "Africa/Lagos",
    secrets: ["GEMINI_API_KEY"],
    memory: "512MiB",
    timeoutSeconds: 90,
  },
  async () => {
    const nowMs = Date.now();
    const dailyDate = new Date(nowMs).toISOString().slice(0, 10);
    const stateRef = db.collection("platform_settings").doc("vibes_bot_state");
    const stateSnap = await stateRef.get();
    const state = stateSnap.exists ? (stateSnap.data() as Record<string, any>) : {};

    const sameDay = state.dailyDate === dailyDate;
    const postsToday = sameDay ? Math.max(0, Number(state.postsToday || 0)) : 0;
    const maxDailyPosts = Math.max(1, Number(state.maxDailyPosts ?? 4));
    const cooldownMs = Math.max(0, Number(state.cooldownMinutes ?? 120)) * 60 * 1000;
    const lastPostedAtMs = Math.max(0, Number(state.lastPostedAtMs || 0));

    if (postsToday >= maxDailyPosts || (lastPostedAtMs > 0 && nowMs < lastPostedAtMs + cooldownMs)) {
      logger.info("[ScheduledVibes] Daily cap or cooldown active, skipping run.", { postsToday, maxDailyPosts });
      return;
    }

    const pick = VIBES_SCHEDULED_POOL[Math.floor(Math.random() * VIBES_SCHEDULED_POOL.length)];
    let content = pick.content;

    try {
      const resp = await ai.generate({
        model: googleAI.model("gemini-3.5-flash-lite"),
        prompt: `Write one short, fun, casual social media post (under 240 chars) for @lonkindvibes about ${pick.category.replace("_", " ")}. Include 2 hashtags and ask followers a playful question. NEVER mention breaking news or URLs.`,
      });
      if (resp.text && resp.text.trim().length >= 15) {
        content = resp.text.trim().slice(0, 320);
      }
    } catch {
      // Use curated fallback post with picture
    }

    const postRef = db.collection("posts").doc();
    await postRef.set({
      content,
      author: {
        uid: "system-vibes-bot",
        name: "Lonkind Vibes",
        handle: "lonkindvibes",
        avatarUrl: "https://api.dicebear.com/7.x/fun-emoji/svg?seed=lonkindvibes",
        isProfessional: true,
        badges: ["Verified", "Top Creator"],
      },
      isAutomated: true,
      botKind: "vibes",
      vibesCategory: pick.category,
      groupId: null,
      imageUrl: pick.imageUrl,
      mediaUrl: pick.imageUrl,
      mediaType: "image",
      hashtags: pick.hashtags,
      searchKeywords: [...pick.hashtags, "lonkindvibes", "vibes"],
      timestamp: FieldValue.serverTimestamp(),
      reactions: { like: 0, love: 0, laugh: 0, sad: 0 },
      comments: 0,
    });

    await Promise.all([
      stateRef.set(
        {
          dailyDate,
          postsToday: postsToday + 1,
          maxDailyPosts,
          cooldownMinutes: Math.round(cooldownMs / 60000),
          lastPostedAtMs: nowMs,
          lastCategory: pick.category,
        },
        { merge: true }
      ),
      db.collection("vibes_bot_logs").add({
        botName: "Lonkind Vibes",
        handle: "lonkindvibes",
        postId: postRef.id,
        category: pick.category,
        format: "visual",
        trigger: "scheduled_cron",
        actorUid: "firebase_scheduler",
        forced: false,
        content,
        mediaUrl: pick.imageUrl,
        timestamp: FieldValue.serverTimestamp(),
      }),
    ]);

    logger.info("[ScheduledVibes] Published scheduled picture post:", { postId: postRef.id });
  }
);

// ==========================================
// 💳 FEATURE B: PAYSTACK WEBHOOK CONTROLLER
// ==========================================

async function creditCoinsForPayment(
  reference: string,
  userId: string,
  coinAmount: number,
  amountNaira: number,
) {
  const txRef = db.collection("transactions").doc(reference);
  const userRef = db.collection("users").doc(userId);

  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(txRef);

    if (existing.exists) {
      logger.info(`[Webhook] Reference ${reference} already processed — skipping`);
      return;
    }

    transaction.set(txRef, {
      userId,
      paystackReference: reference,
      amountNaira,
      coinsAdded: coinAmount,
      status: "success",
      type: "coin_purchase",
      source: "webhook",
      time: FieldValue.serverTimestamp(),
    });

    transaction.update(userRef, {
      coins: FieldValue.increment(coinAmount),
    });
  });
}

async function handleTransferEvent(event: any) {
  const transfer = event.data;
  const reference = transfer.reference as string;

  const payoutSnap = await db.collection("payoutRequests")
    .where("paystackReference", "==", reference)
    .limit(1)
    .get();

  if (payoutSnap.empty) return;

  const payoutDoc = payoutSnap.docs[0];
  const payoutRef = payoutDoc.ref;
  const payoutData = payoutDoc.data();

  if (event.event === "transfer.success") {
    await payoutRef.update({ status: "completed", paystackStatus: "success" });

    await db.collection("users").doc(payoutData.userId)
      .collection("notifications").add({
        type: "payout_completed",
        amountNaira: payoutData.amountNaira,
        timestamp: FieldValue.serverTimestamp(),
        read: false,
      });
  } else if (event.event === "transfer.failed" || event.event === "transfer.reversed") {
    await db.runTransaction(async (transaction) => {
      transaction.update(payoutRef, { status: "failed", paystackStatus: transfer.status });

      const userRef = db.collection("users").doc(payoutData.userId);
      transaction.update(userRef, {
        earningsNaira: FieldValue.increment(payoutData.amountNaira),
        heldEarningsNaira: FieldValue.increment(-payoutData.amountNaira),
      });
    });

    await db.collection("users").doc(payoutData.userId)
      .collection("notifications").add({
        type: "payout_failed",
        amountNaira: payoutData.amountNaira,
        reason: transfer.reason || "Transfer failed",
        timestamp: FieldValue.serverTimestamp(),
        read: false,
      });
  }
}

export const paystackWebhook = onRequest(
  async (req, res) => {
    const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
    if (!PAYSTACK_SECRET_KEY) {
      logger.error("PAYSTACK_SECRET_KEY is not configured in environment secrets.");
      res.status(500).send("Server configuration error.");
      return;
    }

    const signature = req.headers["x-paystack-signature"] as string;
    if (!signature) {
      logger.warn("[Webhook] Missing x-paystack-signature header");
      res.status(401).send("Unauthorized");
      return;
    }

    const rawBody = req.rawBody.toString("utf8");

    const expectedHash = createHmac("sha512", PAYSTACK_SECRET_KEY)
      .update(rawBody)
      .digest("hex");

    let signatureValid = false;
    try {
      signatureValid = timingSafeEqual(
        Buffer.from(expectedHash, "hex"),
        Buffer.from(signature, "hex"),
      );
    } catch (_e) {
      signatureValid = false;
    }

    if (!signatureValid) {
      logger.warn("[Webhook] Invalid Paystack signature signature mismatch — block attempt");
      res.status(401).send("Invalid signature");
      return;
    }

    const event = req.body;
    logger.info(`[Webhook] Processing valid event branch: ${event.event}`);

    try {
      if (event.event === "charge.success") {
        const { metadata, amount, reference } = event.data;
        const { userId, coinAmount } = metadata || {};

        if (userId && coinAmount && reference) {
          await creditCoinsForPayment(
            reference,
            userId,
            Number(coinAmount),
            amount / 100,
          );
          logger.info(`[Webhook] ✅ Successfully processed charge reference: ${reference}`);
        } else {
          logger.warn("[Webhook] charge.success schema payload missing properties", metadata);
        }
      } else if (["transfer.success", "transfer.failed", "transfer.reversed"].includes(event.event)) {
        await handleTransferEvent(event);
        logger.info(`[Webhook] ✅ Handled transfer ledger update: ${event.event}`);
      } else {
        logger.info(`[Webhook] Event signature verified but type unhandled: ${event.event}`);
      }
    } catch (error) {
      logger.error("[Webhook] Execution crash inside event switch statement block:", error);
    }

    res.status(200).send("OK");
  }
);

// ============================================
// 📈 FEATURE D: TRENDING HASHTAGS AGGREGATION
// ============================================

/**
 * Triggered when a new post is created.
 * Extracts the hashtags array and increments counters in trending_hashtags.
 */
export const aggregateTrendingHashtags = onDocumentCreated("posts/{postId}", async (event) => {
  const snapshot = event.data;
  if (!snapshot) return;

  const data = snapshot.data();
  const hashtags: string[] = data.hashtags || [];

  if (hashtags.length === 0) return;

  const batch = db.batch();
  
  hashtags.forEach(tag => {
    // tag should already be lowercased from frontend, but we ensure it here
    const tagId = tag.replace(/^#/, '').toLowerCase();
    
    if (tagId) {
      const tagRef = db.collection('trending_hashtags').doc(tagId);
      batch.set(tagRef, {
        tag: tagId,
        count: FieldValue.increment(1),
        lastUsed: FieldValue.serverTimestamp()
      }, { merge: true });
    }
  });

  try {
    await batch.commit();
    logger.info(`[Trending Hashtags] Aggregated ${hashtags.length} hashtags for post ${event.params.postId}`);
  } catch (error) {
    logger.error(`[Trending Hashtags] Failed to aggregate hashtags for post ${event.params.postId}:`, error);
  }
});

// ============================================
// 🌍 FEATURE C: FLUTTERWAVE GLOBAL WEBHOOK
// ============================================

async function creditCoinsForFlwPayment(
  reference: string,
  userId: string,
  coinAmount: number,
  amount: number,
  currency: string,
) {
  const txRef = db.collection("transactions").doc(reference);
  const userRef = db.collection("users").doc(userId);

  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(txRef);

    if (existing.exists) {
      logger.info(`[Flw Webhook] Reference ${reference} already processed — skipping`);
      return;
    }

    transaction.set(txRef, {
      userId,
      flutterwaveReference: reference,
      amount,
      currency: currency || "NGN",
      coinsAdded: coinAmount,
      status: "success",
      type: "coin_purchase",
      source: "webhook",
      time: FieldValue.serverTimestamp(),
    });

    transaction.update(userRef, {
      coins: FieldValue.increment(coinAmount),
    });
  });
}

async function handleFlwTransferEvent(event: any) {
  const transfer = event.data;
  const reference = transfer.reference as string;
  const transferId = transfer.id;

  let payoutSnap = await db.collection("payoutRequests")
    .where("reference", "==", reference)
    .limit(1)
    .get();

  if (payoutSnap.empty && transferId) {
    payoutSnap = await db.collection("payoutRequests")
      .where("flutterwaveTransferId", "==", transferId)
      .limit(1)
      .get();
  }

  if (payoutSnap.empty) return;

  const payoutDoc = payoutSnap.docs[0];
  const payoutRef = payoutDoc.ref;
  const payoutData = payoutDoc.data();

  if (transfer.status === "SUCCESSFUL") {
    await payoutRef.update({ status: "completed", flwStatus: "SUCCESSFUL" });

    await db.collection("users").doc(payoutData.userId)
      .collection("notifications").add({
        type: "payout_completed",
        amount: payoutData.amount,
        currency: payoutData.currency || "NGN",
        timestamp: FieldValue.serverTimestamp(),
        read: false,
      });
  } else if (transfer.status === "FAILED" || transfer.status === "REVERSED") {
    await db.runTransaction(async (transaction) => {
      transaction.update(payoutRef, { status: "failed", flwStatus: transfer.status });

      const userRef = db.collection("users").doc(payoutData.userId);
      if (payoutData.diamondAmount) {
        transaction.update(userRef, {
          diamonds: FieldValue.increment(payoutData.diamondAmount),
        });
      }
    });

    await db.collection("users").doc(payoutData.userId)
      .collection("notifications").add({
        type: "payout_failed",
        amount: payoutData.amount,
        currency: payoutData.currency || "NGN",
        reason: transfer.complete_message || transfer.reason || "Transfer failed",
        timestamp: FieldValue.serverTimestamp(),
        read: false,
      });
  }
}

export const flutterwaveWebhook = onRequest(
  async (req, res) => {
    const FLW_SECRET_HASH = process.env.FLW_SECRET_HASH || process.env.FLUTTERWAVE_SECRET_HASH;
    if (!FLW_SECRET_HASH) {
      logger.error("FLW_SECRET_HASH is not configured in environment secrets.");
      res.status(500).send("Server configuration error.");
      return;
    }

    const verifHash = req.headers["verif-hash"] as string;
    if (!verifHash || verifHash !== FLW_SECRET_HASH) {
      logger.warn("[Flw Webhook] Invalid or missing verif-hash header — block attempt");
      res.status(401).send("Unauthorized");
      return;
    }

    const event = req.body;
    logger.info(`[Flw Webhook] Processing valid event type: ${event.event || event["event.type"]}`);

    try {
      const eventType = event.event || event["event.type"];
      if (eventType === "charge.completed" || eventType === "charge.successful") {
        const { meta, amount, tx_ref, currency } = event.data || {};
        const { userId, coinAmount } = meta || {};

        if (userId && coinAmount && tx_ref) {
          await creditCoinsForFlwPayment(
            tx_ref,
            userId,
            Number(coinAmount),
            amount,
            currency || "NGN",
          );
          logger.info(`[Flw Webhook] ✅ Successfully processed charge tx_ref: ${tx_ref}`);
        } else {
          logger.warn("[Flw Webhook] charge payload missing metadata properties", meta);
        }
      } else if (["transfer.completed", "transfer.failed", "transfer.reversed"].includes(eventType)) {
        await handleFlwTransferEvent(event);
        logger.info(`[Flw Webhook] ✅ Handled transfer ledger update: ${eventType}`);
      } else {
        logger.info(`[Flw Webhook] Event hash verified but type unhandled: ${eventType}`);
      }
    } catch (error) {
      logger.error("[Flw Webhook] Execution crash inside event processing block:", error);
    }

    res.status(200).send("OK");
  }
);

// =========================================================================
// 💾 FEATURE D: SCHEDULED DAILY FIRESTORE BACKUP (03:00 AM AFRICA/LAGOS)
// =========================================================================

const BACKUP_COLLECTIONS = [
  "users",
  "wallets",
  "transactions",
  "coin_transactions",
  "payoutRequests",
  "payout_requests",
  "ad_campaigns",
  "ad_revenue_ledger",
  "security_audit_logs",
];

function serializeBackupVal(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val?.toDate === "function") return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(serializeBackupVal);
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === "fcmTokens" || k === "ephemeralCache") continue;
      out[k] = serializeBackupVal(v);
    }
    return out;
  }
  return val;
}

/**
 * Automated Daily Firestore Backup to Private Firebase Storage (`backups/`).
 * Runs every 24 hours at 03:00 AM Africa/Lagos time, compresses critical collections
 * with Gzip (`zlib`), enforces 14-day rolling retention, and logs to `system_backups`
 * and `security_audit_logs` (displayed in `mow`'s Admin Dashboard).
 */
export const scheduledDailyFirestoreBackup = onSchedule(
  {
    schedule: "0 3 * * *",
    timeZone: "Africa/Lagos",
    memory: "512MiB",
    timeoutSeconds: 300,
  },
  async () => {
    const backupRef = db.collection("system_backups").doc();
    const now = new Date();
    const dateStamp = now.toISOString().slice(0, 10);
    const fileName = `lonkind_backup_${dateStamp}.json.gz`;
    const storagePath = `backups/${fileName}`;

    try {
      const collectionsData: Record<string, Record<string, any>[]> = {};
      const docCounts: Record<string, number> = {};
      let totalDocs = 0;

      for (const colName of BACKUP_COLLECTIONS) {
        const snap = await db.collection(colName).limit(5000).get();
        if (snap.empty) {
          docCounts[colName] = 0;
          continue;
        }
        collectionsData[colName] = snap.docs.map((d) => ({
          _id: d.id,
          ...serializeBackupVal(d.data()),
        }));
        docCounts[colName] = snap.size;
        totalDocs += snap.size;
      }

      const payload = {
        schemaVersion: "1.0",
        app: "Lonkind",
        exportedAt: now.toISOString(),
        retentionDays: 14,
        totalDocs,
        docCounts,
        collections: collectionsData,
      };

      const gzipBuffer = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 9 });
      const bucket = admin.storage().bucket();
      await bucket.file(storagePath).save(gzipBuffer, {
        resumable: false,
        contentType: "application/gzip",
        private: true,
        metadata: {
          cacheControl: "no-store, max-age=0",
          metadata: { app: "lonkind", trigger: "scheduled", totalDocs: String(totalDocs) },
        },
      });

      // Rolling 14-day retention cleanup
      let prunedOldBackups = 0;
      const cutoffMs = Date.now() - 14 * 24 * 60 * 60 * 1000;
      const [files] = await bucket.getFiles({ prefix: "backups/" });
      for (const f of files) {
        const createdMs = f.metadata?.timeCreated ? Date.parse(f.metadata.timeCreated) : 0;
        if (createdMs > 0 && createdMs < cutoffMs && f.name !== storagePath) {
          await f.delete().catch(() => {});
          prunedOldBackups += 1;
        }
      }

      await backupRef.set({
        id: backupRef.id,
        fileName,
        storagePath,
        bucketName: bucket.name,
        sizeBytes: gzipBuffer.length,
        totalDocs,
        docCounts,
        trigger: "scheduled",
        status: "healthy",
        errorMessage: null,
        prunedOldBackups,
        createdByUid: "firebase_scheduler",
        createdAt: FieldValue.serverTimestamp(),
      });

      await db.collection("security_audit_logs").add({
        action: "database_backup_created",
        actorUid: "firebase_scheduler",
        actorHandle: null,
        ipAddress: "cloud-scheduler",
        status: "success",
        immutable: true,
        details: {
          backupId: backupRef.id,
          fileName,
          sizeBytes: gzipBuffer.length,
          totalDocs,
          prunedOldBackups,
        },
        timestamp: FieldValue.serverTimestamp(),
      });

      logger.info(`[DailyBackup] ✅ Saved ${storagePath} (${gzipBuffer.length} bytes, ${totalDocs} docs, pruned ${prunedOldBackups})`);
    } catch (err: any) {
      logger.error("[DailyBackup] ❌ Scheduled backup failed:", err);
      await backupRef.set({
        id: backupRef.id,
        fileName: "failed",
        storagePath: "",
        sizeBytes: 0,
        totalDocs: 0,
        docCounts: {},
        trigger: "scheduled",
        status: "failed",
        errorMessage: err?.message || "Scheduled backup failed",
        prunedOldBackups: 0,
        createdByUid: "firebase_scheduler",
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  }
);

// =========================================================================
// 🤖 FEATURE E: LONKI MODULAR AI ASSISTANT (VISION + SEARCH + IMAGEN)
// =========================================================================
// Core Lonki brain lives in `./lonki/core-prompt.ts` & `./lonki/flows.ts`.
// Lonkind-specific rules (Coins, Diamonds, Ads, Policies) are cleanly isolated
// in `./lonki/lonkind-module.ts` so Lonki can later be extracted into its own
// standalone app & website without untangling host platform logic.

const LONKIND_AI_HOURLY_LIMIT = 20;
const LONKIND_AI_IMAGE_HOURLY_LIMIT = 5;
const LONKIND_AI_WINDOW_MS = 60 * 60 * 1000;
const LONKIND_AI_MAX_HISTORY = 12;
const LONKIND_AI_MAX_INPUT_CHARS = 2000;
const LONKIND_AI_MAX_IMAGE_PROMPT_CHARS = 600;

interface LonkindAiHistoryItem {
  role: "user" | "model";
  content: string;
}

interface LonkindAiChatRequest {
  question?: string;
  sessionId?: string;
  history?: Array<{ role?: string; content?: string }>;
  imageUrl?: string;
  imageContentType?: string;
}

interface LonkindAiGenerateImageRequest {
  prompt?: string;
  sessionId?: string;
}

function resolveUserLonkiSessionId(uid: string, rawSessionId?: string): string {
  const cleaned = typeof rawSessionId === "string" ? rawSessionId.trim() : "";
  if (cleaned && /^[a-zA-Z0-9_-]{3,96}$/.test(cleaned)) {
    return cleaned;
  }
  return `user_${uid}`;
}

// Instantiate modular Lonki Genkit flows with Firestore session memory + pluggable Lonkind modules
const {
  lonkiAssistantFlow,
  lonkiChatWithMemoryFlow,
  lonkiGenerateImageFlow,
  lonkindPolicyTool,
} = createLonkiFlows(ai, {
  db,
  hostModules: LONKIND_PLATFORM_MODULES,
  includeLonkindPolicyTool: true,
});

export {
  lonkiAssistantFlow,
  lonkiChatWithMemoryFlow,
  lonkiGenerateImageFlow,
  lonkindPolicyTool,
};

async function isLonkindSuperAdmin(uid: string, token: Record<string, any> | undefined): Promise<boolean> {
  if (token?.superAdmin === true || token?.role === "super_admin") {
    return true;
  }
  const [userSnap, adminSnap] = await Promise.all([
    db.collection("users").doc(uid).get().catch(() => null),
    db.collection("admins").doc(uid).get().catch(() => null),
  ]);
  const userData = userSnap?.exists ? userSnap.data() : null;
  const adminData = adminSnap?.exists ? adminSnap.data() : null;
  const handle = typeof userData?.handle === "string" ? userData.handle.toLowerCase() : "";
  return Boolean(
    userData?.role === "super_admin" ||
    userData?.isAdmin === true ||
    handle === "mow" ||
    adminData?.role === "super_admin"
  );
}

/**
 * Secure Callable Cloud Function for Lonkind AI (Chat + Vision + Live Google Search Grounding).
 * - Protected by Firebase Auth + Firebase App Check.
 * - Atomic Firestore rolling 1-hour rate limiter: 20 msgs/hr for standard users, unlimited for `mow` super-admin.
 * - Caps context window to last 12 messages and caps Gemini output to `maxOutputTokens: 800`.
 */
export const lonkindAiChat = onCall<LonkindAiChatRequest>(
  {
    region: "us-central1",
    secrets: ["GEMINI_API_KEY"],
    memory: "512MiB",
    timeoutSeconds: 60,
    maxInstances: 20,
    enforceAppCheck: process.env.ENFORCE_APP_CHECK === "true",
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Please sign in to chat with Lonkind AI.");
    }

    const rawImageUrl = typeof request.data?.imageUrl === "string" ? request.data.imageUrl.trim() : "";
    const rawImageContentType =
      typeof request.data?.imageContentType === "string" ? request.data.imageContentType.trim() : undefined;
    const rawQuestionInput = typeof request.data?.question === "string" ? request.data.question.trim() : "";
    const rawQuestion =
      rawQuestionInput ||
      (rawImageUrl ? "Please examine this photo and describe what you see in a helpful way." : "");

    if (!rawQuestion) {
      throw new HttpsError("invalid-argument", "Please enter a message or attach a photo before sending.");
    }
    if (rawQuestion.length > LONKIND_AI_MAX_INPUT_CHARS) {
      throw new HttpsError(
        "invalid-argument",
        `Message is too long. Please keep messages under ${LONKIND_AI_MAX_INPUT_CHARS} characters.`
      );
    }

    const isUnlimited = await isLonkindSuperAdmin(uid, request.auth?.token as Record<string, any> | undefined);
    let remaining = LONKIND_AI_HOURLY_LIMIT;

    if (!isUnlimited) {
      const rateRef = db.collection("ai_rate_limits").doc(uid);
      const nowMs = Date.now();
      const cutoffMs = nowMs - LONKIND_AI_WINDOW_MS;

      const rateOutcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(rateRef);
        const existing = snap.exists && Array.isArray(snap.data()?.timestamps)
          ? (snap.data()?.timestamps as number[]).filter((t) => typeof t === "number" && t > cutoffMs)
          : [];

        if (existing.length >= LONKIND_AI_HOURLY_LIMIT) {
          const oldestMs = Math.min(...existing);
          const retryAfterMin = Math.max(1, Math.ceil((oldestMs + LONKIND_AI_WINDOW_MS - nowMs) / 60000));
          return { allowed: false, remaining: 0, retryAfterMin };
        }

        const updated = [...existing, nowMs];
        tx.set(
          rateRef,
          {
            uid,
            timestamps: updated,
            count: updated.length,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return {
          allowed: true,
          remaining: Math.max(0, LONKIND_AI_HOURLY_LIMIT - updated.length),
          retryAfterMin: 0,
        };
      });

      if (!rateOutcome.allowed) {
        await db.collection("security_audit_logs").add({
          action: "rate_limit_exceeded",
          actorUid: uid,
          status: "blocked",
          immutable: true,
          details: {
            endpoint: "lonkindAiChat",
            quotaType: "lonkind_ai_hourly",
          },
          timestamp: FieldValue.serverTimestamp(),
        }).catch(() => {});

        throw new HttpsError(
          "resource-exhausted",
          `You have reached your hourly limit of ${LONKIND_AI_HOURLY_LIMIT} Lonkind AI messages. Please try again in about ${rateOutcome.retryAfterMin} min.`
        );
      }
      remaining = rateOutcome.remaining;
    }

    // Strictly cap context to the last 12 messages to keep token usage fast & affordable
    const rawHistory = Array.isArray(request.data?.history) ? request.data.history : [];
    const safeHistory: LonkindAiHistoryItem[] = rawHistory
      .filter((m) => (m?.role === "user" || m?.role === "model") && typeof m?.content === "string" && m.content.trim().length > 0)
      .slice(-LONKIND_AI_MAX_HISTORY)
      .map((m) => ({
        role: m.role as "user" | "model",
        content: (m.content as string).trim().slice(0, LONKIND_AI_MAX_INPUT_CHARS),
      }));

    const sessionId = resolveUserLonkiSessionId(uid, request.data?.sessionId);

    try {
      const answer = await lonkiChatWithMemoryFlow({
        userId: uid,
        sessionId,
        prompt: rawQuestion,
        imageUrl: rawImageUrl || undefined,
        imageContentType: rawImageContentType,
        fallbackHistory: safeHistory,
      });

      if (!answer) {
        throw new Error("Empty model response");
      }

      logger.info("[LonkindAI] Generated reply with session memory", {
        uid,
        sessionId,
        isUnlimited,
        appCheckVerified: Boolean(request.app),
        hasImage: Boolean(rawImageUrl),
      });

      return {
        answer,
        sessionId,
        rateLimit: {
          limit: LONKIND_AI_HOURLY_LIMIT,
          remaining: isUnlimited ? -1 : remaining,
          isUnlimited,
        },
      };
    } catch (err: any) {
      if (err instanceof HttpsError) throw err;
      logger.error("[LonkindAI] Generation failed:", err?.message || err);
      throw new HttpsError(
        "internal",
        "Lonki had trouble answering that question just now. Please try again or rephrase."
      );
    }
  }
);

/**
 * Secure Callable Cloud Function for Lonki AI Image Generation.
 * - Protected by Firebase Auth + Firebase App Check.
 * - Atomic Firestore rolling 1-hour rate limiter: 5 images/hr for standard users, unlimited for `mow` super-admin.
 * - Saves generated image to Firebase Storage (`lonkind_ai_media/{uid}/gen_<ts>.<ext>`)
 *   so Firestore chat messages stay compact.
 */
export const lonkindAiGenerateImage = onCall<LonkindAiGenerateImageRequest>(
  {
    region: "us-central1",
    secrets: ["GEMINI_API_KEY"],
    memory: "1GiB",
    timeoutSeconds: 90,
    maxInstances: 10,
    enforceAppCheck: process.env.ENFORCE_APP_CHECK === "true",
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Please sign in to create images with Lonkind AI.");
    }

    const prompt = typeof request.data?.prompt === "string" ? request.data.prompt.trim() : "";
    if (!prompt) {
      throw new HttpsError("invalid-argument", "Please describe the image you want Lonki to create.");
    }
    if (prompt.length > LONKIND_AI_MAX_IMAGE_PROMPT_CHARS) {
      throw new HttpsError(
        "invalid-argument",
        `Image description is too long. Please keep it under ${LONKIND_AI_MAX_IMAGE_PROMPT_CHARS} characters.`
      );
    }

    const isUnlimited = await isLonkindSuperAdmin(uid, request.auth?.token as Record<string, any> | undefined);
    let remaining = LONKIND_AI_IMAGE_HOURLY_LIMIT;

    if (!isUnlimited) {
      const rateRef = db.collection("ai_rate_limits").doc(uid);
      const nowMs = Date.now();
      const cutoffMs = nowMs - LONKIND_AI_WINDOW_MS;

      const rateOutcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(rateRef);
        const existing = snap.exists && Array.isArray(snap.data()?.imageTimestamps)
          ? (snap.data()?.imageTimestamps as number[]).filter((t) => typeof t === "number" && t > cutoffMs)
          : [];

        if (existing.length >= LONKIND_AI_IMAGE_HOURLY_LIMIT) {
          const oldestMs = Math.min(...existing);
          const retryAfterMin = Math.max(1, Math.ceil((oldestMs + LONKIND_AI_WINDOW_MS - nowMs) / 60000));
          return { allowed: false, remaining: 0, retryAfterMin };
        }

        const updated = [...existing, nowMs];
        tx.set(
          rateRef,
          {
            uid,
            imageTimestamps: updated,
            imageCount: updated.length,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return {
          allowed: true,
          remaining: Math.max(0, LONKIND_AI_IMAGE_HOURLY_LIMIT - updated.length),
          retryAfterMin: 0,
        };
      });

      if (!rateOutcome.allowed) {
        await db.collection("security_audit_logs").add({
          action: "rate_limit_exceeded",
          actorUid: uid,
          status: "blocked",
          immutable: true,
          details: {
            endpoint: "lonkindAiGenerateImage",
            quotaType: "lonkind_ai_image_hourly",
          },
          timestamp: FieldValue.serverTimestamp(),
        }).catch(() => {});

        throw new HttpsError(
          "resource-exhausted",
          `You have reached your hourly limit of ${LONKIND_AI_IMAGE_HOURLY_LIMIT} AI-generated images. Please try again in about ${rateOutcome.retryAfterMin} min.`
        );
      }
      remaining = rateOutcome.remaining;
    }

    try {
      const rawMediaUrl = await lonkiGenerateImageFlow({ prompt });
      if (!rawMediaUrl) {
        throw new Error("Empty image output");
      }

      let imageBuffer: Buffer;
      let contentType = "image/png";

      if (rawMediaUrl.startsWith("data:")) {
        const match = rawMediaUrl.match(/^data:([^;]+);base64,(.+)$/s);
        if (!match) {
          throw new Error("Malformed generated image payload");
        }
        contentType = normalizeImageMimeType(match[1]);
        imageBuffer = Buffer.from(match[2], "base64");
      } else if (rawMediaUrl.startsWith("https://")) {
        const res = await fetch(rawMediaUrl);
        if (!res.ok) {
          throw new Error(`Image fetch failed (${res.status})`);
        }
        contentType = normalizeImageMimeType(res.headers.get("content-type") || "image/png");
        imageBuffer = Buffer.from(await res.arrayBuffer());
      } else {
        throw new Error("Unsupported generated media URI");
      }

      const ext = contentType === "image/jpeg" ? "jpg" : contentType === "image/webp" ? "webp" : "png";
      const storagePath = `lonkind_ai_media/${uid}/gen_${Date.now()}_${randomUUID().slice(0, 8)}.${ext}`;
      const downloadToken = randomUUID();
      const bucket = admin.storage().bucket();

      await bucket.file(storagePath).save(imageBuffer, {
        resumable: false,
        contentType,
        metadata: {
          cacheControl: "public, max-age=31536000",
          metadata: {
            firebaseStorageDownloadTokens: downloadToken,
            app: "lonkind",
            source: "lonki_ai_generated",
          },
        },
      });

      const imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
        storagePath
      )}?alt=media&token=${downloadToken}`;

      const caption = `Here is the image I created for "${prompt.slice(0, 120)}${prompt.length > 120 ? "..." : ""}".`;
      const sessionId = resolveUserLonkiSessionId(uid, request.data?.sessionId);
      await appendLonkiImageTurnToSession(db, {
        userId: uid,
        sessionId,
        prompt,
        imageUrl,
        caption,
      }).catch((sessionErr: any) => {
        logger.warn("[LonkindAI] Could not persist image turn to session memory:", sessionErr?.message || sessionErr);
      });

      logger.info("[LonkindAI] Generated image", {
        uid,
        sessionId,
        isUnlimited,
        appCheckVerified: Boolean(request.app),
        sizeBytes: imageBuffer.length,
        contentType,
      });

      return {
        imageUrl,
        caption,
        sessionId,
        rateLimit: {
          limit: LONKIND_AI_IMAGE_HOURLY_LIMIT,
          remaining: isUnlimited ? -1 : remaining,
          isUnlimited,
        },
      };
    } catch (err: any) {
      if (err instanceof HttpsError) throw err;
      logger.error("[LonkindAI] Image generation failed:", err?.message || err);
      throw new HttpsError(
        "unavailable",
        "Could not create that image right now. Please try a different description or try again shortly."
      );
    }
  }
);

/**
 * Secure Callable Cloud Function to clear a user's server-managed Lonki session memory
 * (`lonki_sessions/{sessionId}/messages`), keeping `messages` strictly `allow write: if false`
 * on the client while letting users cleanly reset Lonki's memory.
 */
export const lonkindAiClearSession = onCall<{ sessionId?: string }>(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 30,
    maxInstances: 10,
    enforceAppCheck: process.env.ENFORCE_APP_CHECK === "true",
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Please sign in to clear your Lonki session.");
    }

    const sessionId = resolveUserLonkiSessionId(uid, request.data?.sessionId);
    const sessionRef = db.collection("lonki_sessions").doc(sessionId);
    const sessionSnap = await sessionRef.get();

    if (sessionSnap.exists && sessionSnap.data()?.userId && sessionSnap.data()?.userId !== uid) {
      throw new HttpsError("permission-denied", "You can only clear your own Lonki chat session.");
    }

    const messagesRef = sessionRef.collection("messages");
    let deletedCount = 0;

    while (true) {
      const snap = await messagesRef.limit(400).get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deletedCount += snap.size;
      if (snap.size < 400) break;
    }

    if (sessionSnap.exists) {
      await sessionRef.delete().catch(() => {});
    }

    logger.info("[LonkindAI] Cleared session memory", { uid, sessionId, deletedCount });
    return { ok: true, sessionId, deletedCount };
  }
);

// =========================================================================
// 📧 FEATURE F: RESEND BRANDED GMAIL VERIFICATION LINK (ADMIN SDK + RESEND)
// =========================================================================

const EMAIL_LINK_COOLDOWN_MS = 55 * 1000; // ~60s client cooldown with 5s grace
const EMAIL_LINK_HOURLY_LIMIT = 6;
const EMAIL_LINK_WINDOW_MS = 60 * 60 * 1000;

function buildVerificationLinkEmailHtml(verificationUrl: string, recipientName: string): string {
  const safeName = recipientName
    .replace(/[<>&"']/g, "")
    .trim()
    .slice(0, 60);
  const safeUrl = verificationUrl.replace(/"/g, "&quot;");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#131722;border:1px solid #262c3d;border-radius:18px;padding:34px 28px;">
          <tr>
            <td align="center" style="padding-bottom:20px;">
              <div style="font-size:24px;font-weight:900;letter-spacing:-0.02em;color:#ffffff;">Lonkind</div>
              <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Verify Your Email Address</div>
            </td>
          </tr>
          <tr>
            <td style="font-size:15px;line-height:1.65;color:#cbd5e1;padding-bottom:24px;">
              Hi${safeName ? ` ${safeName}` : ""},<br /><br />
              Welcome to <strong style="color:#ffffff;">Lonkind</strong>! Please confirm your email address by clicking the button below so your account is fully verified and ready to go live, connect, and create.
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:4px 0 26px 0;">
              <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:linear-gradient(135deg,#4f46e5,#6366f1);color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:12px;box-shadow:0 6px 20px rgba(79,70,229,0.35);">
                Verify My Email Address
              </a>
            </td>
          </tr>
          <tr>
            <td style="font-size:12px;line-height:1.6;color:#94a3b8;padding-bottom:18px;word-break:break-all;">
              If the button does not open automatically, copy and paste this secure verification link into your browser:<br />
              <a href="${safeUrl}" style="color:#818cf8;text-decoration:underline;">${safeUrl}</a>
            </td>
          </tr>
          <tr>
            <td style="border-top:1px solid #262c3d;padding-top:16px;font-size:11px;color:#64748b;text-align:center;">
              If you did not create a Lonkind account, you can safely ignore this email.<br />
              &copy; 2026 Lonkind Technologies &bull; lonkind.com
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Secure Callable Cloud Function that generates an official verification link
 * via Admin SDK and dispatches a branded Lonkind HTML email strictly via Resend
 * (never using Firebase's default email sender).
 */
export const sendResendVerificationEmail = onCall<{ displayName?: string }>(
  {
    region: "us-central1",
    secrets: ["RESEND_API_KEY"],
    memory: "256MiB",
    timeoutSeconds: 30,
    maxInstances: 20,
    enforceAppCheck: process.env.ENFORCE_APP_CHECK === "true",
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Please sign in to send a verification email.");
    }

    const [authUser, userSnap] = await Promise.all([
      admin.auth().getUser(uid),
      db.collection("users").doc(uid).get().catch(() => null),
    ]);

    const recipientEmail = String(authUser.email || userSnap?.data()?.email || "")
      .trim()
      .toLowerCase();

    if (!recipientEmail || !recipientEmail.includes("@")) {
      throw new HttpsError("invalid-argument", "No Gmail address is linked to this account.");
    }

    if (authUser.emailVerified) {
      await db
        .collection("users")
        .doc(uid)
        .set({ emailVerified: true, updatedAt: new Date().toISOString() }, { merge: true })
        .catch(() => {});
      return {
        success: true,
        alreadyVerified: true,
        email: recipientEmail,
      };
    }

    // Atomic cooldown (60s) & rolling 1-hour quota (6/hr)
    const rateRef = db.collection("email_verification_rate_limits").doc(uid);
    const nowMs = Date.now();
    const cutoffMs = nowMs - EMAIL_LINK_WINDOW_MS;

    const rateCheck = await db.runTransaction(async (tx) => {
      const snap = await tx.get(rateRef);
      const data = snap.exists ? snap.data() || {} : {};
      const lastSentAtMs = Number(data.lastSentAtMs || 0);
      if (lastSentAtMs > 0 && nowMs - lastSentAtMs < EMAIL_LINK_COOLDOWN_MS) {
        const waitSec = Math.max(
          1,
          Math.ceil((EMAIL_LINK_COOLDOWN_MS - (nowMs - lastSentAtMs)) / 1000)
        );
        return { allowed: false as const, reason: "cooldown" as const, waitSec };
      }

      const recent = Array.isArray(data.timestamps)
        ? (data.timestamps as number[]).filter((t) => typeof t === "number" && t > cutoffMs)
        : [];
      if (recent.length >= EMAIL_LINK_HOURLY_LIMIT) {
        const oldest = Math.min(...recent);
        const waitMin = Math.max(1, Math.ceil((oldest + EMAIL_LINK_WINDOW_MS - nowMs) / 60000));
        return { allowed: false as const, reason: "hourly" as const, waitMin };
      }

      tx.set(
        rateRef,
        {
          uid,
          email: recipientEmail,
          lastSentAtMs: nowMs,
          timestamps: [...recent, nowMs],
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return { allowed: true as const };
    });

    if (!rateCheck.allowed) {
      if (rateCheck.reason === "cooldown") {
        throw new HttpsError(
          "resource-exhausted",
          `Please wait ${rateCheck.waitSec} seconds before requesting another verification link.`
        );
      }
      throw new HttpsError(
        "resource-exhausted",
        `You have reached the hourly limit for verification emails. Please try again in about ${rateCheck.waitMin} min.`
      );
    }

    const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
    if (!resendApiKey) {
      logger.error("[ResendVerify] Missing RESEND_API_KEY secret in Functions environment.");
      throw new HttpsError(
        "unavailable",
        "Our verification email service is temporarily busy. Please try again shortly."
      );
    }

    try {
      // Generate our own cryptographically secure single-use verification token
      // (avoids Firebase Auth `unauthorized-continue-uri` domain allowlist errors & throttling)
      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
      const verificationLink = `https://lonkind.com/verify-email?token=${encodeURIComponent(
        rawToken
      )}`;

      await db.collection("email_link_verifications").doc(tokenHash).set({
        uid,
        email: recipientEmail,
        expiresAtMs,
        createdAt: FieldValue.serverTimestamp(),
      });

      const recipientName = String(
        request.data?.displayName || userSnap?.data()?.name || authUser.displayName || ""
      ).trim();

      const fromAddress = (
        process.env.RESEND_FROM_EMAIL || "Lonkind <noreply@lonkind.com>"
      ).trim();
      const subject = "Verify Your Email Address — Lonkind";
      const html = buildVerificationLinkEmailHtml(verificationLink, recipientName);
      const text = `Welcome to Lonkind! Please verify your email address by opening this secure link:\n\n${verificationLink}\n\nThis link expires in 24 hours. If you did not create a Lonkind account, you can safely ignore this email.`;

      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [recipientEmail],
          subject,
          html,
          text,
        }),
      });

      const resendData = (await resendRes.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
        error?: string;
      };

      if (!resendRes.ok) {
        logger.error("[ResendVerify] Resend API rejected email:", {
          status: resendRes.status,
          message: resendData?.message || resendData?.error,
        });
        // Roll back token and cooldown so user can retry immediately
        await Promise.all([
          db.collection("email_link_verifications").doc(tokenHash).delete().catch(() => {}),
          rateRef.set({ lastSentAtMs: 0 }, { merge: true }).catch(() => {}),
        ]);
        throw new HttpsError(
          "unavailable",
          "We could not send your verification link right now. Please try again in a moment."
        );
      }

      logger.info("[ResendVerify] Sent branded verification link via Resend", {
        uid,
        resendId: resendData?.id || null,
      });

      return {
        success: true,
        alreadyVerified: false,
        email: recipientEmail,
      };
    } catch (err: any) {
      if (err instanceof HttpsError) throw err;
      logger.error("[ResendVerify] Unexpected failure:", err?.message || err);
      await rateRef.set({ lastSentAtMs: 0 }, { merge: true }).catch(() => {});
      throw new HttpsError(
        "unavailable",
        "We could not send your verification link right now. Please try again in a moment."
      );
    }
  }
);
