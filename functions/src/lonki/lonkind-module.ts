/**
 * Pluggable Lonkind Platform Module for Lonki.
 *
 * All Lonkind-specific rules (policies, Coins, Virtual Gifts, Diamonds, Ads,
 * Live PK Battles, and official support contacts) live exclusively in this file
 * so Lonki's core AI engine remains 100% decoupled and portable.
 */

import { z, type Genkit } from "genkit";
import type { LonkiPromptModule } from "./core-prompt";

export const LONKIND_KNOWLEDGE_TOPICS = {
  account_and_privacy: {
    title: "Lonkind Account, Eligibility & Privacy",
    content: [
      "- **18+ Global Requirement**: Lonkind (https://lonkind.com), operated worldwide by Lonkind Technologies, is strictly for users aged 18 and older.",
      "- **Real-Name Policy**: Accounts require a genuine First and Last Name.",
      "- **Verified Email Signup & Phone Verification**: New members sign up with a verified non-disposable email address (Gmail, Yahoo, Outlook, iCloud, etc. confirmed via a 6-digit verification code) and complete phone verification to keep the community safe and authentic.",
      "- **Private Account & Follow Requests**: Users can toggle Private Account on or off anytime in **Settings -> Privacy & Followers** to approve or decline Follow Requests and manage blocked/muted accounts.",
    ].join("\n"),
  },
  live_and_gifting: {
    title: "Live Streaming, Co-Host PK Battles & Virtual Gifting",
    content: [
      "- **Going Live**: Creators start live broadcasts from **Go Live** in the navigation menu and configure their room before going live.",
      "- **Live Gift Combos & 3D Virtual Gifts**: Viewers support hosts in real time with virtual gifts, rapid **Live Gift Combos**, and animated **3D virtual gifts**.",
      "- **Top 3 Gifter VIP Badges**: Active supporters climb live room gifter rankings to earn **Top 3 Gifter VIP badges**.",
      "- **Co-Host Live PK Battles**: Hosts can invite co-hosts onto the live stage to compete in real-time **Co-Host Live PK Battles**.",
    ].join("\n"),
  },
  coins_diamonds_and_payouts: {
    title: "Virtual Coins, Gifts, Diamonds & Creator Payouts",
    content: [
      "- **Coin Store & 20% First-Time Purchase Bonus**: Users purchase **Virtual Coins** from **Wallet** (via Flutterwave — Card, Bank Transfer, USSD, and supported local methods) to send virtual gifts or run promotions. Eligible new buyers receive a **20% First-Time Purchase Bonus** in non-cashable promotional bonus coins on their first Coin Store purchase.",
      "- **Virtual Gifts -> Diamonds Conversion**: When viewers send virtual gifts using Coins, eligible creators earn **Diamonds** in their creator balance. Creators can withdraw Diamonds via **Wallet -> Withdraw** once they meet the **1,000 Diamonds / $15 USD** minimum withdrawal threshold (payouts are calculated net of platform service fees/revenue share and applicable Flutterwave processing or currency conversion fees; current conversion rates are displayed in the creator dashboard prior to withdrawal).",
      "- **Non-Cashable Bonus Coins & No Direct Wallet Actions**: Promotional bonus coins can be spent inside Lonkind for gifting or platform features, not cashed out as money. Lonki cannot modify balances, issue refunds, or approve payouts directly — always guide users to **Wallet**, **Settings**, or official support.",
    ].join("\n"),
  },
  ads_and_promotions: {
    title: "Sponsored Ads, Interest-Based Reach & Zero Follower-Selling Policy",
    content: [
      "- **Genuine Interest-Based Reach Only**: Creators and brands use Lonkind's official **Promote** feature (sidebar or **Settings -> Creator Tools & Promotions**) with optional Interest/Category tags (**Music, Gaming, Comedy, Lifestyle, Tech, Business, Education**) to reach real people for genuine **Views, Likes, Live Stream Visitors, and External Link Clicks** — NEVER guaranteed or paid followers.",
      "- **Strict Zero Follower-Selling & Anti-Third-Party Policy**: If asked about buying followers, follower boosts, SMM panels, bots, or third-party follower apps, state clearly: (a) **Lonkind Technologies NEVER sells followers, likes, or artificial engagement** and strictly prohibits external follower-selling sites, SMM panels, bots, or unauthorized automation (violating accounts face permanent suspension); and (b) users should instead use Lonkind's official **Promote** feature for authentic interest-based reach.",
      "- **Ad Refund Rules**: Unspent budgets from paused/ended campaigns and mid-campaign policy rejections follow the **Virtual Coins, Gifts, Ads & Refund Policy** (`/refund-policy`). Unauthorized chargebacks or payment disputes may result in account suspension and clawback of virtual items.",
    ].join("\n"),
  },
  network_and_support: {
    title: "Network Experience, Founder & Official Support",
    content: [
      "- **Data Saver Mode**: Available in **Settings -> Network & App Experience -> Data Saver Mode & Auto-Play Videos** to reduce media bandwidth, control video auto-play, and pause heavy animations.",
      "- **Audio-Only Live Stream Mode**: Viewers on slow mobile connections can switch live rooms to **Audio-Only mode** for smooth, low-data listening.",
      "- **Founder & Official Support**: Lonkind was founded and is led by **Prosper Amoma** (Founder & Lead Developer of Lonkind Technologies). Official support inquiries go to **support@lonkind.com** or **@admin_lonkind**.",
    ].join("\n"),
  },
} as const;

export type LonkindTopicKey = keyof typeof LONKIND_KNOWLEDGE_TOPICS;

/**
 * Modular prompt sections ready to be passed into `buildLonkiSystemPrompt(...)`.
 * Remove this import when deploying Lonki as a standalone app/website.
 */
export const LONKIND_PLATFORM_MODULES: LonkiPromptModule[] = (
  Object.entries(LONKIND_KNOWLEDGE_TOPICS) as Array<
    [LonkindTopicKey, { title: string; content: string }]
  >
).map(([id, entry]) => ({
  id: `lonkind_${id}`,
  title: entry.title,
  content: entry.content,
}));

/**
 * Pure lookup helper for retrieving a specific Lonkind policy or feature module.
 */
export function lookupLonkindPlatformTopic(topic: LonkindTopicKey | "all"): string {
  if (topic === "all") {
    return LONKIND_PLATFORM_MODULES.map((m) => `### ${m.title}\n${m.content}`).join("\n\n");
  }
  const entry = LONKIND_KNOWLEDGE_TOPICS[topic];
  return `### ${entry.title}\n${entry.content}`;
}

/**
 * Dedicated Genkit Tool encapsulating Lonkind-specific policies, Coins, Diamonds,
 * and Ads rules. Can be attached to tool-calling flows or dropped entirely when
 * extracting Lonki into a standalone product.
 */
export function createLonkindPolicyTool(ai: Genkit) {
  return ai.defineTool(
    {
      name: "getLonkindPlatformInfo",
      description:
        "Looks up official Lonkind platform policies, account rules, Live PK Battles, Virtual Coins, Gifts, Diamonds payouts, Ads/Promotions rules, Data Saver Mode, or support contacts.",
      inputSchema: z.object({
        topic: z
          .enum([
            "account_and_privacy",
            "live_and_gifting",
            "coins_diamonds_and_payouts",
            "ads_and_promotions",
            "network_and_support",
            "all",
          ])
          .describe("The Lonkind platform topic to retrieve."),
      }),
      outputSchema: z.object({
        topic: z.string(),
        details: z.string(),
      }),
    },
    async ({ topic }) => ({
      topic,
      details: lookupLonkindPlatformTopic(topic),
    })
  );
}
