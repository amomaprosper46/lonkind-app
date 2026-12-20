export interface PollOptionItem {
  id: string;
  label: string;
  votes: number;
}

export interface FeedPollData {
  question: string;
  options: PollOptionItem[];
  totalVotes: number;
}

export function sanitizePollInput(
  rawQuestion: unknown,
  rawOptions: unknown
): FeedPollData | null {
  const question = typeof rawQuestion === 'string' ? rawQuestion.trim().slice(0, 140) : '';
  if (question.length < 3) return null;

  if (!Array.isArray(rawOptions)) return null;
  const seenLabels = new Set<string>();
  const cleanOptions: PollOptionItem[] = [];

  for (let i = 0; i < rawOptions.length; i++) {
    const label = typeof rawOptions[i] === 'string' ? rawOptions[i].trim().slice(0, 60) : '';
    if (!label) continue;
    const dedupKey = label.toLowerCase();
    if (seenLabels.has(dedupKey)) continue;
    seenLabels.add(dedupKey);
    cleanOptions.push({
      id: `opt_${cleanOptions.length + 1}`,
      label,
      votes: 0,
    });
    if (cleanOptions.length >= 4) break;
  }

  if (cleanOptions.length < 2) return null;

  return {
    question,
    options: cleanOptions,
    totalVotes: 0,
  };
}

export function computePollPercentages(poll: FeedPollData): Array<PollOptionItem & { percent: number }> {
  const total = Math.max(
    0,
    Number(poll.totalVotes || 0),
    (poll.options || []).reduce((sum, opt) => sum + Math.max(0, Number(opt.votes || 0)), 0)
  );

  return (poll.options || []).map((opt) => {
    const votes = Math.max(0, Number(opt.votes || 0));
    const percent = total > 0 ? Math.round((votes / total) * 100) : 0;
    return {
      ...opt,
      votes,
      percent,
    };
  });
}
