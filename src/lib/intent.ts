export type StakeIntent = { kind: 'stake'; amount?: string };
export type UnstakeIntent = { kind: 'unstake'; amount?: string };
export type SwapIntent = { kind: 'swap'; amount: string; tokenIn: string; tokenOut: string };
export type AddLiquidityIntent = {
  kind: 'add_liquidity';
  tokenA?: string;
  tokenB?: string;
  amountA?: string;
  amountB?: string;
  feeBps?: number; // 100, 500, 3000, 10000
  priceLower?: string; // price of tokenA in tokenB
  priceUpper?: string;
};
export type LendIntent = { kind: 'lend'; amount?: string; token?: string };
export type BorrowIntent = { kind: 'borrow'; amount?: string; token?: string };
export type ParsedIntent = StakeIntent | UnstakeIntent | SwapIntent | AddLiquidityIntent | LendIntent | BorrowIntent | null;

export type MarketQueryIntent =
  | { kind: 'market_top_volumes'; limit?: number }
  | { kind: 'market_top_volume_coin_7d_chart' }
  | { kind: 'market_token_address'; token: string };

export function detectStakeIntent(text: string): StakeIntent | null {
  const lower = text.toLowerCase();
  const keywords = ['stake', 'staking', 'delegate'];
  const hasKeyword = keywords.some(k => lower.includes(k));
  if (!hasKeyword) return null;

  // Ignore informational queries like "tell me about staking", etc.
  const infoPatterns = /(tell me about|about|explain|guide|learn|how it works|what is)/i;
  if (infoPatterns.test(lower)) return null;

  // support numbers with comma or dot
  const amountMatch = lower.match(/([0-9]+(?:[\.,][0-9]+)?)\s*(sei)?/);
  if (!amountMatch) return { kind: 'stake' };
  const normalized = amountMatch[1].replace(',', '.');
  return { kind: 'stake', amount: normalized };
}

export function detectUnstakeIntent(text: string): UnstakeIntent | null {
  const lower = text.toLowerCase();
  const keywords = ['unstake', 'unstaking', 'undelegate', 'withdraw stake', 'withdraw staking'];
  const hasKeyword = keywords.some(k => lower.includes(k));
  if (!hasKeyword) return null;

  // Ignore informational queries like "tell me about unstaking", etc.
  const infoPatterns = /(tell me about|about|explain|guide|learn|how it works|what is)/i;
  if (infoPatterns.test(lower)) return null;

  // support numbers with comma or dot
  const amountMatch = lower.match(/([0-9]+(?:[\.,][0-9]+)?)\s*(sei)?/);
  if (!amountMatch) return { kind: 'unstake' };
  const normalized = amountMatch[1].replace(',', '.');
  return { kind: 'unstake', amount: normalized };
}

export function detectSwapIntent(text: string): SwapIntent | null {
  const lower = text.toLowerCase();
  // swap 1.23 sei to usdc
  const re = /(swap)\s+([0-9]+(?:[\.,][0-9]+)?)\s+([a-z0-9_]+)\s+(to|->)\s+([a-z0-9_]+)/;
  const m = lower.match(re);
  if (!m) return null;
  return { kind: 'swap', amount: m[2].replace(',', '.'), tokenIn: m[3], tokenOut: m[5] };
}

export function parseAmount(text: string): string | null {
  const lower = text.toLowerCase();
  // 1) Numeric first
  const m = lower.match(/([0-9]+(?:[\.,][0-9]+)?)/);
  if (m) return m[1].replace(',', '.');

  // 2) English textual patterns
  const wordToNumEn: Record<string, number> = {
    'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
    'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
  };
  // "one and (a) half", "two and half"
  const enHalf = lower.match(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:and\s+)?(?:a\s+)?half\b/);
  if (enHalf) {
    const base = wordToNumEn[enHalf[1]] ?? 0;
    return (base + 0.5).toString();
  }
  // "a half" or just "half"
  if (/\b(a\s+)?half\b/.test(lower)) return '0.5';
  // single word number
  const enSingle = lower.match(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
  if (enSingle) return String(wordToNumEn[enSingle[1]]);

  // 3) Russian textual patterns
  // Removed non-English textual patterns

  return null;
}

export function parseFeeBps(text: string): number | undefined {
  const lower = text.toLowerCase();
  const m = lower.match(/(fee|commission)\s*([0-9]+(?:\.[0-9]+)?)%/);
  if (!m) return undefined;
  const pct = parseFloat(m[2]);
  if (isNaN(pct)) return undefined;
  return Math.round(pct * 100);
}

export function parsePriceRange(text: string): { lower: string; upper: string } | null {
  const lower = text.toLowerCase();
  // formats: from 0.9 to 1.1 ; 0.9 - 1.1
  const m1 = lower.match(/from\s*([0-9]+(?:[\.,][0-9]+)?)\s*(to|–|-|—)\s*([0-9]+(?:[\.,][0-9]+)?)/);
  if (m1) return { lower: m1[1].replace(',', '.'), upper: m1[3].replace(',', '.') };
  const m2 = lower.match(/\b([0-9]+(?:[\.,][0-9]+)?)\s*(?:to|–|-|—)\s*([0-9]+(?:[\.,][0-9]+)?)\b/);
  if (m2) return { lower: m2[1].replace(',', '.'), upper: m2[2].replace(',', '.') };
  return null;
}

export function detectAddLiquidityIntent(text: string): AddLiquidityIntent | null {
  const lower = text.toLowerCase();
  if (!/(add|provide|create|mint).*\b(liquidity|lp|position)/.test(lower)) return null;

  // parse token pair "sei/usdc" or "sei and usdc"
  let tokenA: string | undefined;
  let tokenB: string | undefined;
  const pair1 = lower.match(/\b([a-z0-9_]{2,})\s*(\/|and|,|\s+)\s*([a-z0-9_]{2,})\b/);
  if (pair1) {
    tokenA = pair1[1];
    tokenB = pair1[3];
  }

  // parse amounts like "100 sei and 200 usdc"
  let amountA: string | undefined;
  let amountB: string | undefined;
  const am = lower.match(/([0-9]+(?:[\.,][0-9]+)?)\s*([a-z0-9_]+)\s*(?:and|&)\s*([0-9]+(?:[\.,][0-9]+)?)\s*([a-z0-9_]+)/);
  if (am) {
    amountA = am[1].replace(',', '.');
    amountB = am[3].replace(',', '.');
    // tokens from amount pattern override pair if present
    tokenA = am[2];
    tokenB = am[4];
  }

  const feeBps = parseFeeBps(lower);
  const pr = parsePriceRange(lower);

  return {
    kind: 'add_liquidity',
    tokenA,
    tokenB,
    amountA,
    amountB,
    feeBps,
    priceLower: pr?.lower,
    priceUpper: pr?.upper,
  };
}

export function detectMarketQuery(text: string): MarketQueryIntent | null {
  const lower = text.toLowerCase();
  // Top volumes
  if (/what (are|r) the trading volumes of the top\s*5\s*(trending|tending|tokens|coins)/i.test(lower) || /top\s*5\s*volumes/i.test(lower)) {
    return { kind: 'market_top_volumes', limit: 5 };
  }
  // 7 day price chart of the highest volume coin today
  if (/7\s*day\s*(price|chart).*(highest|top).*volume/i.test(lower)) {
    return { kind: 'market_top_volume_coin_7d_chart' };
  }
  // Contract address of USDC on Sei
  const addrMatch = lower.match(/contract address of\s+([a-z0-9_\.\-]+)/i);
  if (addrMatch) {
    return { kind: 'market_token_address', token: addrMatch[1] };
  }
  if (/usdc.*address/i.test(lower)) {
    return { kind: 'market_token_address', token: 'usdc' };
  }
  return null;
}

// Basic lending/borrowing detection (money market). This is separate from LP.
export function detectLendingIntent(text: string): LendIntent | BorrowIntent | null {
  const lower = text.toLowerCase();
  // Avoid matching LP terms
  if (/(liquidity|lp|position)/.test(lower)) return null;

  const isBorrow = /(borrow|loan|take\s+a?\s*loan)/.test(lower);
  const isLend = /(lend|supply|deposit(?!.*liquidity)|provide\s+(collateral|loan)?)/.test(lower);
  if (!isBorrow && !isLend) return null;

  // Try parse amount and token: patterns like "100 usdc" or "1.5 sei"
  let amount: string | undefined;
  let token: string | undefined;
  const amtToken = lower.match(/([0-9]+(?:[\.,][0-9]+)?)\s*([a-z0-9_]{2,})/);
  if (amtToken) {
    amount = amtToken[1].replace(',', '.');
    token = amtToken[2];
  } else {
    // If only amount exists
    const amtOnly = lower.match(/([0-9]+(?:[\.,][0-9]+)?)/);
    if (amtOnly) amount = amtOnly[1].replace(',', '.');
    const tokOnly = lower.match(/\b(sei|usdc|usdt|weth|atom|eth|btc)\b/);
    if (tokOnly) token = tokOnly[1];
  }

  return isBorrow ? { kind: 'borrow', amount, token } : { kind: 'lend', amount, token };
}


