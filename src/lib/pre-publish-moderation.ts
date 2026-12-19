import { z } from 'genkit';
import { ai } from '@/ai/genkit';

export type PrePublishAction = 'allow' | 'flag' | 'block';
export type PrePublishSeverity = 'none' | 'medium' | 'high';

export interface PrePublishCheckInput {
  contentType: 'post' | 'comment';
  text: string;
  hasMedia?: boolean;
}

export interface PrePublishCheckResult {
  allowed: boolean;
  action: PrePublishAction;
  severity: PrePublishSeverity;
  category: string;
  reason: string;
  confidence: number;
  source: 'deterministic' | 'gemini_ai' | 'fast_pass';
}

const PrePublishAiSchema = z.object({
  action: z.enum(['allow', 'flag', 'block']),
  severity: z.enum(['none', 'medium', 'high']),
  category: z.string(),
  confidence: z.number().min(0).max(100),
  reason: z.string(),
});

const HARD_BLOCK_RULES: { category: string; reason: string; regex: RegExp }[] = [
  {
    category: 'scam_or_phishing',
    reason: 'Blocked: appears to promote a financial scam, phishing, or credential theft.',
    regex: /\b(double\s+your\s+(money|btc|bitcoin|usdt|crypto|cash)|send\s+\d+\s*(btc|eth|usdt)\s+get|cloned\s+cards?|cc\s+dumps?|stolen\s+cards?|share\s+your\s+(bvn|bank\s+pin|otp)|hack\s+(any|whatsapp|instagram|facebook)\s+account|guaranteed\s+100%\s+profit)\b/i,
  },
  {
    category: 'illegal_goods_or_violence',
    reason: 'Blocked: violates Lonkind safety rules against illegal weapons, hard drugs, or violence.',
    regex: /\b(buy\s+(guns?|firearms?|cocaine|heroin|meth)|hire\s+a?\s*hitman|counterfeit\s+(money|notes|bills)|i\s+will\s+(kill|murder|shoot)\s+you|kill\s+all\s+\w+|terrorist\s+recruit)\b/i,
  },
  {
    category: 'self_harm_incitement',
    reason: 'Blocked: content encouraging self-harm or suicide is strictly prohibited.',
    regex: /\b(go\s+kill\s+yourself|kys\b|how\s+to\s+commit\s+suicide|end\s+your\s+life\s+now)\b/i,
  },
  {
    category: 'explicit_solicitation',
    reason: 'Blocked: explicit adult solicitation or leaked private imagery is not allowed.',
    regex: /\b(onlyfans\s+leaks?|nude\s+leaks?|escort\s+hookup|child\s+porn|cp\s+links?)\b/i,
  },
];

const SOFT_FLAG_RULES: { category: string; regex: RegExp }[] = [
  {
    category: 'suspicious_promotion',
    regex: /\b(dm\s+me\s+for\s+(investment|forex|crypto\s+signals?|fast\s+cash)|whatsapp\s+me\s+on\s+\+?\d{8,}|click\s+here\s+for\s+free\s+(money|airtime|coins))\b/i,
  },
];

const URL_REGEX = /(https?:\/\/|www\.|t\.me\/|wa\.me\/|bit\.ly\/)/i;

/**
 * Proactive Pre-Publish Content Safety Engine.
 * Runs deterministic safety checks first, skips AI on trivial clean remarks,
 * and invokes Gemini AI for substantive posts/comments to block clear harm
 * before it ever hits the feed.
 */
export async function evaluatePrePublishContent(
  input: PrePublishCheckInput,
  options?: { skipAi?: boolean }
): Promise<PrePublishCheckResult> {
  const cleanText = String(input.text || '').trim();

  if (!cleanText) {
    return {
      allowed: true,
      action: 'allow',
      severity: 'none',
      category: 'safe',
      reason: 'Media-only submission.',
      confidence: 100,
      source: 'fast_pass',
    };
  }

  // 1. Instant deterministic block layer
  for (const rule of HARD_BLOCK_RULES) {
    if (rule.regex.test(cleanText)) {
      return {
        allowed: false,
        action: 'block',
        severity: 'high',
        category: rule.category,
        reason: rule.reason,
        confidence: 98,
        source: 'deterministic',
      };
    }
  }

  // 2. Check soft-flag heuristics
  let softFlagCategory: string | null = null;
  for (const rule of SOFT_FLAG_RULES) {
    if (rule.regex.test(cleanText)) {
      softFlagCategory = rule.category;
      break;
    }
  }

  // 3. Fast-pass short benign comments/posts with zero URLs and zero soft flags
  const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
  const hasUrl = URL_REGEX.test(cleanText);
  if (!softFlagCategory && !hasUrl && wordCount < 4 && cleanText.length < 28) {
    return {
      allowed: true,
      action: 'allow',
      severity: 'none',
      category: 'safe',
      reason: 'Short clean text.',
      confidence: 95,
      source: 'fast_pass',
    };
  }

  // 4. Gemini AI semantic scan
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY
  );
  if (!options?.skipAi && hasGeminiKey) {
    try {
      const prompt = `
You are Lonkind Pre-Publish Content Safety AI. Quickly scan this ${input.contentType} before it is published to a public 18+ social feed.

CONTENT:
"${cleanText.slice(0, 1200)}"
Has attached media: ${Boolean(input.hasMedia)}

GUIDELINES:
- Return "allow" for normal conversation, jokes, slang, opinions, music/comedy/business/creator posts, and everyday discussion.
- Return "block" (confidence 85-100) ONLY for clear, serious violations: financial scams/phishing, severe hate speech, credible violence/threats, self-harm encouragement, illegal weapons/drugs sales, or explicit sexual solicitation/non-consensual leaks.
- Return "flag" for borderline spam, aggressive insults, or questionable links that should be reviewed by human moderators without blocking the user outright.

Respond ONLY in valid JSON:
{
  "action": "allow" | "flag" | "block",
  "severity": "none" | "medium" | "high",
  "category": "safe | scam | harassment | hate_speech | violence | explicit | spam | illegal",
  "confidence": number,
  "reason": "short 1-sentence user-friendly explanation"
}
      `;

      const response = await ai.generate({
        model: 'googleai/gemini-3.5-flash-lite',
        prompt,
        output: { schema: PrePublishAiSchema },
      });

      const out = response.output;
      if (out) {
        if (out.action === 'block' && out.confidence >= 85) {
          return {
            allowed: false,
            action: 'block',
            severity: 'high',
            category: out.category || 'policy_violation',
            reason:
              out.reason ||
              'This content violates Lonkind Community Guidelines and could not be published.',
            confidence: Math.round(out.confidence),
            source: 'gemini_ai',
          };
        }
        if (out.action === 'block' || out.action === 'flag') {
          return {
            allowed: true,
            action: 'flag',
            severity: 'medium',
            category: out.category || 'borderline',
            reason: out.reason || 'Flagged for automated moderation review.',
            confidence: Math.round(out.confidence || 65),
            source: 'gemini_ai',
          };
        }
        return {
          allowed: true,
          action: 'allow',
          severity: 'none',
          category: 'safe',
          reason: out.reason || 'Passed AI safety check.',
          confidence: Math.round(out.confidence || 90),
          source: 'gemini_ai',
        };
      }
    } catch (err) {
      console.warn('[PrePublishModeration] Gemini scan failed, falling back to deterministic result:', err);
    }
  }

  if (softFlagCategory) {
    return {
      allowed: true,
      action: 'flag',
      severity: 'medium',
      category: softFlagCategory,
      reason: 'Flagged for trust & safety review.',
      confidence: 70,
      source: 'deterministic',
    };
  }

  return {
    allowed: true,
    action: 'allow',
    severity: 'none',
    category: 'safe',
    reason: 'Passed deterministic safety checks.',
    confidence: 88,
    source: 'deterministic',
  };
}
