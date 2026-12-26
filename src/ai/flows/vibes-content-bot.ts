import * as admin from 'firebase-admin';
import { ai } from '@/ai/genkit';
import { adminDb } from '@/lib/firebase-admin';
import { sanitizePollInput, type FeedPollData } from '@/lib/post-polls';
import {
  VIBES_BOT_IDENTITY,
  VIBES_CATEGORIES,
  evaluateVibesBotQuota,
  resolveVibesCategory,
  type ResolvedVibesCategory,
  type VibesBotStateDoc,
  type VibesCategory,
  type VibesFormat,
} from '@/lib/vibes-bot-policy';

export interface RunVibesBotInput {
  category?: VibesCategory;
  format?: VibesFormat;
  force?: boolean;
  trigger?: 'admin' | 'cron';
  actorUid?: string;
}

export interface RunVibesBotResult {
  success: boolean;
  postId: string;
  category: ResolvedVibesCategory;
  format: 'poll' | 'visual' | 'hot_take';
  content: string;
  mediaUrl?: string;
  poll?: FeedPollData | null;
  quota: ReturnType<typeof evaluateVibesBotQuota>;
}

const VIBES_VISUAL_POOL: Record<ResolvedVibesCategory, string[]> = {
  pop_culture: [
    'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?w=1200&auto=format&fit=crop&q=80',
  ],
  entertainment: [
    'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?w=1200&auto=format&fit=crop&q=80',
  ],
  sports: [
    'https://images.unsplash.com/photo-1574629810360-7efbbe195018?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1546519638-68e109498ffc?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=1200&auto=format&fit=crop&q=80',
  ],
  memes: [
    'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?w=1200&auto=format&fit=crop&q=80',
  ],
  creator_trends: [
    'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=1200&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=1200&auto=format&fit=crop&q=80',
  ],
};

const EVERGREEN_PROMPTS: Record<
  ResolvedVibesCategory,
  Array<{ content: string; pollQuestion?: string; pollOptions?: string[] }>
> = {
  pop_culture: [
    {
      content: 'Unpopular opinion: the best night out starts with zero plans and a group chat that actually replies on time 😂✨ Who is the planner in your circle? #popculture #lonkindvibes',
      pollQuestion: 'Ideal weekend linkup energy?',
      pollOptions: ['Outside till 2AM 🔥', 'Food, music & chill 🍕', 'Staying home offline 🛋️'],
    },
    {
      content: 'When a random old throwback song comes on and everybody in the room suddenly knows every single lyric word-for-word 🎤🔥 What song does that to you? #trending #lonkindvibes',
    },
  ],
  entertainment: [
    {
      content: 'Soundtrack check 🎧 Which era of Afrobeats & pop music do you keep on permanent repeat when driving or getting ready? Drop your top track below or send a voice reply! #afrobeats #music',
      pollQuestion: 'Best vibe on aux right now?',
      pollOptions: ['Afrobeats & Amapiano 🥁', 'Hip-Hop / R&B 🎶', 'Throwback Classics ✨', 'Global Pop 🌍'],
    },
    {
      content: 'Movies that had no business being that good on a random late-night watch — what is one film or series you would erase your memory just to watch again for the first time? 🎬🍿 #entertainment',
    },
  ],
  sports: [
    {
      content: 'Matchday pressure hits different when your whole timeline turns into tactical managers in the final 10 minutes ⚽😤 Are we confident this week or stress-watching? #matchday #sports #banter',
      pollQuestion: 'How do you watch big matches?',
      pollOptions: ['Loud watch party 🎉', 'Locked in solo 👀', 'Checking scores & clips 📱'],
    },
    {
      content: '90th-minute winners > anything else in sports. Agree or are buzzer-beaters in basketball undefeated? 🏀⚽ #sports #banter',
      pollQuestion: 'More intense clutch moment?',
      pollOptions: ['90th min Football goal ⚽', 'Basketball buzzer-beater 🏀', 'Penalty shootout 🧤'],
    },
  ],
  memes: [
    {
      content: 'Me saying "I am going straight to sleep early tonight" at 9 PM and still scrolling Lonkind Lives & Reels at 1:47 AM 💀😂 Be honest, what time are you actually sleeping? #relatable #vibes',
      pollQuestion: 'Your real bedtime lately?',
      pollOptions: ['Before 11 PM 😴', 'Midnight - 1 AM 🌙', '2 AM+ no regrets 👀'],
    },
    {
      content: 'That feeling when Friday 5 PM hits and your entire personality resets immediately 🎉🔥 Drop how your week went in one emoji! #relatable #comedy #vibes',
    },
  ],
  creator_trends: [
    {
      content: 'Real creators know: lighting plus good audio beats expensive gear every single day 📸🎙️ What are you filming, singing, or posting next on Lonkind? #creators #lifestyle',
      pollQuestion: 'What do you enjoy watching most here?',
      pollOptions: ['Live streams & Q&A 🔴', 'Short Reels & comedy 🎬', 'Music & voice replies 🎙️', 'Creator vlogs ✨'],
    },
    {
      content: 'Quick creator challenge: share the most random photo in your camera roll from this week with zero context 👀📷 #creators #lonkind',
    },
  ],
};

async function fetchTrendingEntertainmentContext(
  searchQuery: string
): Promise<Array<{ title: string; snippet: string }>> {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return [];
  try {
    const response = await fetch('https://google.serper.dev/news', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: searchQuery, num: 5 }),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      news?: Array<{ title?: string; snippet?: string }>;
    };
    return (data.news || [])
      .filter((item) => item.title && item.snippet)
      .slice(0, 4)
      .map((item) => ({
        title: String(item.title),
        snippet: String(item.snippet),
      }));
  } catch {
    return [];
  }
}

function buildSearchMetadata(content: string, baseHashtags: string[]) {
  const foundTags = (content.match(/#\w+/g) || []).map((t) => t.toLowerCase());
  const hashtags = Array.from(new Set([...foundTags, ...baseHashtags])).slice(0, 6);
  const contentTokens = content
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9#]/g, ''))
    .filter((t) => t.length > 2);
  const searchKeywords = Array.from(
    new Set([
      ...contentTokens,
      ...hashtags,
      VIBES_BOT_IDENTITY.handle,
      'lonkind',
      'vibes',
    ])
  ).slice(0, 40);

  return { hashtags, searchKeywords };
}

export async function runVibesContentBot(
  input: RunVibesBotInput = {}
): Promise<RunVibesBotResult> {
  const stateRef = adminDb.collection('platform_settings').doc('vibes_bot_state');
  const stateSnap = await stateRef.get();
  const stateData = (stateSnap.exists ? stateSnap.data() : {}) as VibesBotStateDoc;

  const nowMs = Date.now();
  const quotaBefore = evaluateVibesBotQuota(stateData, {
    force: Boolean(input.force),
    nowMs,
  });

  if (!quotaBefore.allowed) {
    throw new Error(quotaBefore.reason || 'Vibes Bot daily cap or cooldown active.');
  }

  const category = resolveVibesCategory(input.category, stateData.lastCategory);
  const categoryMeta =
    VIBES_CATEGORIES.find((c) => c.id === category) || VIBES_CATEGORIES[0];

  const roll = Math.random();
  const resolvedFormat: 'poll' | 'visual' | 'hot_take' =
    input.format && input.format !== 'auto'
      ? input.format
      : roll < 0.45
      ? 'visual'
      : roll < 0.8
      ? 'poll'
      : 'hot_take';

  const recentSeeds = Array.isArray(stateData.recentSeeds)
    ? stateData.recentSeeds.slice(-12)
    : [];

  const trendingItems = await fetchTrendingEntertainmentContext(categoryMeta.searchQuery);
  const freshTrend = trendingItems.find(
    (t) => !recentSeeds.includes(t.title.slice(0, 80))
  );

  let content = '';
  let pollData: FeedPollData | null = null;
  let usedSeed = `${category}:${nowMs}`;

  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY) {
    try {
      const prompt = `
You are @${VIBES_BOT_IDENTITY.handle} ("${VIBES_BOT_IDENTITY.name}"), an upbeat, funny, culturally tuned everyday creator personality on the Lonkind social app.
Your job is to spark casual, fun conversations — NEVER sound like a news anchor, journalist, or corporate blog.

Lane: ${categoryMeta.label}
Target format: ${resolvedFormat}
${freshTrend ? `Light inspiration (DO NOT quote as news, use casually as vibe inspiration): "${freshTrend.title}"` : `Avoid repeating recent topics: ${recentSeeds.slice(-4).join(' | ') || 'none'}`}

Rules:
- Casual, warm, human, conversational Gen-Z / millennial tone (under 300 characters for caption).
- Invite replies or voice replies naturally ("Agree or nah?", "Drop yours 👇").
- Include 2-3 casual hashtags like ${categoryMeta.hashtags.join(' ')}.
- NEVER include "Original Reporting", "Breaking News", "Tech Dispatch", URLs, or news-anchor headlines.
- If target format is "poll", include a fun 2-4 option poll with short labels.

Return ONLY valid JSON:
{
  "content": "string",
  "pollQuestion": ${resolvedFormat === 'poll' ? '"string (max 90 chars)"' : 'null'},
  "pollOptions": ${resolvedFormat === 'poll' ? '["opt 1", "opt 2", "opt 3"]' : 'null'}
}
      `.trim();

      const resp = await ai.generate({
        model: 'googleai/gemini-3.5-flash-lite',
        prompt,
      });

      const raw = resp.text?.replace(/```json|```/g, '').trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.content === 'string' && parsed.content.trim().length >= 12) {
          content = parsed.content.trim().slice(0, 420);
          if (resolvedFormat === 'poll' && parsed.pollQuestion && Array.isArray(parsed.pollOptions)) {
            pollData = sanitizePollInput(parsed.pollQuestion, parsed.pollOptions);
          }
          if (freshTrend) usedSeed = freshTrend.title.slice(0, 80);
        }
      }
    } catch (aiErr: any) {
      console.warn('[VibesBot] AI generation fallback activated:', aiErr?.message);
    }
  }

  if (!content) {
    const fallbacks = EVERGREEN_PROMPTS[category];
    const picked =
      fallbacks.find((f) => !recentSeeds.includes(f.content.slice(0, 60))) ||
      fallbacks[Math.floor(Math.random() * fallbacks.length)];
    content = picked.content;
    usedSeed = picked.content.slice(0, 60);
    if (resolvedFormat === 'poll' && picked.pollQuestion && picked.pollOptions) {
      pollData = sanitizePollInput(picked.pollQuestion, picked.pollOptions);
    } else if (!pollData && picked.pollQuestion && picked.pollOptions && resolvedFormat !== 'visual') {
      pollData = sanitizePollInput(picked.pollQuestion, picked.pollOptions);
    }
  }

  let mediaUrl: string | undefined;
  if (resolvedFormat === 'visual' || (!pollData && Math.random() < 0.65)) {
    const pool = VIBES_VISUAL_POOL[category] || VIBES_VISUAL_POOL.pop_culture;
    mediaUrl = pool[Math.floor(Math.random() * pool.length)];
  }

  const { hashtags, searchKeywords } = buildSearchMetadata(content, categoryMeta.hashtags);

  const postRef = adminDb.collection('posts').doc();
  const postPayload: Record<string, any> = {
    content,
    author: {
      uid: VIBES_BOT_IDENTITY.uid,
      name: VIBES_BOT_IDENTITY.name,
      handle: VIBES_BOT_IDENTITY.handle,
      avatarUrl: VIBES_BOT_IDENTITY.avatarUrl,
      isProfessional: true,
      badges: ['Verified', 'Top Creator'],
    },
    isAutomated: true,
    botKind: 'vibes',
    vibesCategory: category,
    groupId: null,
    hashtags,
    searchKeywords,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
    reactions: { like: 0, love: 0, laugh: 0, sad: 0 },
    comments: 0,
  };

  if (mediaUrl) {
    postPayload.imageUrl = mediaUrl;
    postPayload.mediaUrl = mediaUrl;
    postPayload.mediaType = 'image';
  }
  if (pollData) {
    postPayload.poll = pollData;
  }

  await postRef.set(postPayload);

  const nextPostsToday = quotaBefore.postsToday + 1;
  const updatedState: VibesBotStateDoc = {
    dailyDate: quotaBefore.dailyDate,
    postsToday: nextPostsToday,
    maxDailyPosts: quotaBefore.maxDailyPosts,
    cooldownMinutes: quotaBefore.cooldownMinutes,
    lastPostedAtMs: nowMs,
    lastCategory: category,
    recentSeeds: [...recentSeeds, usedSeed].slice(-12),
  };

  await Promise.all([
    stateRef.set(updatedState, { merge: true }),
    adminDb.collection('vibes_bot_logs').add({
      botName: VIBES_BOT_IDENTITY.name,
      handle: VIBES_BOT_IDENTITY.handle,
      postId: postRef.id,
      category,
      format: pollData ? 'poll' : mediaUrl ? 'visual' : 'hot_take',
      trigger: input.trigger || 'admin',
      actorUid: input.actorUid || 'system',
      forced: Boolean(input.force),
      content,
      ...(mediaUrl ? { mediaUrl } : {}),
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
    }),
  ]);

  const quotaAfter = evaluateVibesBotQuota(updatedState, { force: true, nowMs });

  return {
    success: true,
    postId: postRef.id,
    category,
    format: pollData ? 'poll' : mediaUrl ? 'visual' : 'hot_take',
    content,
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(pollData ? { poll: pollData } : {}),
    quota: quotaAfter,
  };
}
