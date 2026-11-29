# Lonkind Technologies — Information Classification & Responsible Transparency Policy

All public-facing pages, legal documents, user-facing UI copy, error messages, API responses, and documentation across **Lonkind (`lonkind.com`)** must follow this 3-tier classification standard.

## Pre-Publication 4-Question Gate
Before exposing any detail in a public page, legal policy, UI label, or API response, verify:
1. Is this information legally required to be disclosed?
2. Does it help users understand their privacy, safety, or rights?
3. Does it unnecessarily expose internal infrastructure or security operations?
4. Can the same information be communicated accurately at a higher level without revealing sensitive implementation details?

## 3-Tier Information Classification

### 1. Public (Safe & Appropriate to Disclose)
- Corporate identity (`Lonkind Technologies`, registered with the Corporate Affairs Commission — CAC, Nigeria) and global operations at `lonkind.com`.
- User eligibility (18+), Real-Name & `@gmail.com` registration rules, community guidelines, Virtual Coins & 20% bonus terms, Sponsored Ads rules, supported currencies (`USD`, `NGN`, `GBP`, `EUR`, `GHS`, `KES`, `ZAR`), payout eligibility, and refund timelines (`5–10 business days`).
- Authorized licensed payment processor disclosure (`Flutterwave`, PCI-DSS Level 1, Zero Card Storage guarantee).
- High-level data handling, cloud hosting, privacy rights (GDPR, CCPA/CPRA, data access/correction/deletion), and official contact emails (`support@lonkind.com`, `privacy@lonkind.com`, `legal@lonkind.com`).

### 2. Internal (Do NOT Expose in Public Pages, UI Copy, or Public API Errors)
- Specific technical architecture, database collection names, or internal service topologies.
- Exact rate-limit numbers, viewability timer thresholds, deduplication windows, or anti-fraud heuristics.
- Backup schedules, retention windows, storage paths, monitoring pipelines, or SMS failover provider chains/traces.
- Administrative procedures, 2FA step-up workflows, super-admin handles/UIDs, or internal audit log structures.
- Settlement banking institution names or internal routing workflows.

### 3. Strictly Confidential (Never Expose Anywhere in Frontend, Logs, or Responses)
- API keys, webhook secrets, signing hashes, encryption keys, service account JSONs, and environment variable names in client error messages.
- Private bank account numbers, BVN/TIN numbers, and merchant credentials.
- Undisclosed security vulnerabilities or exploit reproduction details.
