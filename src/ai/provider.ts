export type ChatTurn = { role: 'system'|'user'|'assistant', content: string };

export type AIIntent = 'swap' | 'stake' | 'unstake' | 'add_liquidity' | 'transfer' | 'lend' | 'borrow' | 'market_query' | 'smalltalk';
export type AIResult = {
  intent: AIIntent;
  args: Record<string, any>;
  reply: string;
  clarify: boolean;
  question: string;
};

export async function aiChat(messages: ChatTurn[]): Promise<AIResult> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages })
  });
  if (!res.ok) throw new Error('AI request failed');
  return res.json();
}


