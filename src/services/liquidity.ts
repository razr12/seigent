import { ethers } from 'ethers';
import {
  ERC20_ABI,
  FACTORY_ABI,
  POOL_ABI,
  POSITION_MANAGER_ABI,
  SAILOR_FACTORY,
  SAILOR_POSITION_MANAGER,
  SAILOR_SWAP_ROUTER,
  SWAP_ROUTER_ABI,
  TOKEN_ADDRESSES
} from './seiConfig';

export type AddLiquidityParams = {
  tokenASymbol: string;
  tokenBSymbol: string;
  amountAText: string; // human units
  amountBText: string; // human units
  feeBps: number; // 100, 500, 3000, 10000
  priceLower: string; // price of tokenA in tokenB
  priceUpper: string; // price of tokenA in tokenB
  recipient: string;
  deadlineSec?: number; // default: now + 20m
  slippageBps?: number; // default: 100
};

export type LiquidityPreview = {
  tokenASymbol: string;
  tokenBSymbol: string;
  resolvedAmountAText: string;
  resolvedAmountBText: string;
  feeBps: number;
  priceLower: string;
  priceUpper: string;
  poolFound: boolean;
};

export async function getTokenDecimals(provider: ethers.Provider, address: string, symbolHint?: string): Promise<number> {
  try {
    const c = new ethers.Contract(address, ERC20_ABI, provider);
    const d: number = Number(await c.decimals());
    return d;
  } catch {
    if (symbolHint === 'usdc') return 6;
    return 18;
  }
}

function roundToTickSpacing(tick: number, spacing: number, direction: 'down' | 'up'): number {
  const m = Math.floor(tick / spacing) * spacing;
  if (direction === 'down') return m;
  return (m === tick) ? m : m + spacing;
}

function priceToTick(price: number): number {
  // tick = log_{1.0001}(price)
  // guard
  const p = Math.max(price, 1e-12);
  return Math.floor(Math.log(p) / Math.log(1.0001));
}

export async function getPoolAddress(provider: ethers.Provider, token0: string, token1: string, feeBps: number): Promise<string> {
  const factory = new ethers.Contract(SAILOR_FACTORY, FACTORY_ABI, provider);
  return factory.getPool(token0, token1, feeBps);
}

export async function getCurrentPrice(provider: ethers.Provider, token0: string, token1: string, feeBps: number): Promise<number | null> {
  try {
    const poolAddr = await getPoolAddress(provider, token0, token1, feeBps);
    if (!poolAddr || poolAddr === ethers.ZeroAddress) return null;
    
    const pool = new ethers.Contract(poolAddr, POOL_ABI, provider);
    const slot0 = await pool.slot0();
    const sqrtPriceX96 = BigInt(slot0[0]);
    
    // Convert sqrtPriceX96 to actual price
    // price = (sqrtPriceX96 / 2^96)^2
    const price = Number(sqrtPriceX96) / (2 ** 96);
    const actualPrice = price * price;
    
    // For debugging
    console.log(`getCurrentPrice: token0=${token0}, token1=${token1}, sqrtPriceX96=${sqrtPriceX96}, price=${actualPrice}`);
    console.log(`getCurrentPrice: This represents the price of token1 in terms of token0`);
    
    // Validate the price - but allow very small numbers (they might be correct)
    if (!isFinite(actualPrice) || actualPrice < 0) {
      console.error(`getCurrentPrice: Invalid price calculated: ${actualPrice}`);
      return null;
    }
    
    // If price is extremely small (< 1e-10), it might be inverted
    if (actualPrice < 1e-10) {
      console.log(`getCurrentPrice: Price ${actualPrice} is extremely small, might need inversion`);
    }
    
    return actualPrice;
  } catch (error) {
    console.error('getCurrentPrice error:', error);
    return null;
  }
}

export function calculatePriceRange(currentPrice: number, percentageRange: number = 10): { lower: number; upper: number } {
  const multiplier = percentageRange / 100;
  const lower = currentPrice * (1 - multiplier);
  const upper = currentPrice * (1 + multiplier);
  
  // Ensure we don't get negative or zero prices
  const finalLower = Math.max(lower, 1e-12);
  const finalUpper = Math.max(upper, finalLower * 1.001); // Ensure upper > lower
  
  console.log(`calculatePriceRange: currentPrice=${currentPrice}, percentageRange=${percentageRange}%, lower=${lower}, upper=${upper}, final: ${finalLower}-${finalUpper}`);
  
  return { lower: finalLower, upper: finalUpper };
}

export async function previewAddLiquidity(provider: ethers.Provider, params: Omit<AddLiquidityParams, 'recipient'>): Promise<LiquidityPreview> {
  // Debug input parameters
  console.log(`previewAddLiquidity input:`, {
    tokenASymbol: params.tokenASymbol,
    tokenBSymbol: params.tokenBSymbol,
    amountAText: params.amountAText,
    amountBText: params.amountBText,
    feeBps: params.feeBps,
    priceLower: params.priceLower,
    priceUpper: params.priceUpper
  });
  
  // Resolve tokens
  let tokenAAddr = TOKEN_ADDRESSES[params.tokenASymbol.toLowerCase()];
  let tokenBAddr = TOKEN_ADDRESSES[params.tokenBSymbol.toLowerCase()];
  if (!tokenAAddr || !tokenBAddr) throw new Error('Unknown token symbol(s)');

  // Map native SEI (zero address) to wrapped via PositionManager.WETH9()
  try {
    if (!/^0x0{40}$/i.test(SAILOR_POSITION_MANAGER)) {
      const pmForWrap = new ethers.Contract(SAILOR_POSITION_MANAGER, POSITION_MANAGER_ABI, provider);
      const wrapped: string = await pmForWrap.WETH9();
      if (/^0x0{40}$/i.test(tokenAAddr)) tokenAAddr = wrapped;
      if (/^0x0{40}$/i.test(tokenBAddr)) tokenBAddr = wrapped;
    }
  } catch {}

  let token0 = tokenAAddr.toLowerCase();
  let token1 = tokenBAddr.toLowerCase();
  let amountAText = params.amountAText || '';
  let amountBText = params.amountBText || '';
  let priceLower = parseFloat(params.priceLower);
  let priceUpper = parseFloat(params.priceUpper);
  
  // Auto-detect fee tier from existing pools if possible
  let feeBps = params.feeBps;
  try {
    const factory = new ethers.Contract(SAILOR_FACTORY, FACTORY_ABI, provider);
    const feeCandidates = [3000, 500, 100, 10000];
    for (const f of feeCandidates) {
      try {
        const addr = await factory.getPool(token0, token1, f);
        if (addr && addr !== ethers.ZeroAddress) {
          feeBps = f;
          break;
        }
      } catch {}
    }
  } catch {}

  // Get current price and calculate range if not provided
  let currentPrice: number | null = null;
  
  // For debugging
  console.log(`previewAddLiquidity: tokenA=${params.tokenASymbol}, tokenB=${params.tokenBSymbol}, token0=${token0}, token1=${token1}`);
  
  // Check if user specified a percentage range format (e.g., "+-10%")
  if (typeof params.priceLower === 'string' && params.priceLower.startsWith('+-')) {
    const percentageMatch = params.priceLower.match(/^\+-(\d+(?:\.\d+)?)%?$/);
    if (percentageMatch) {
      const percentage = parseFloat(percentageMatch[1]);
      if (isFinite(percentage) && percentage > 0 && percentage <= 100) {
        // Get current price and calculate ±X% range
        currentPrice = await getCurrentPrice(provider, token0, token1, feeBps);
        if (currentPrice && currentPrice > 0) {
          // Convert price to the correct direction (tokenA per tokenB)
          let adjustedPrice = currentPrice;
          if (tokenAAddr.toLowerCase() !== token0) {
            // If tokens were swapped, invert the price
            adjustedPrice = 1 / currentPrice;
          }
          const range = calculatePriceRange(adjustedPrice, percentage);
          priceLower = range.lower;
          priceUpper = range.upper;
          console.log(`Percentage range ${percentage}%: currentPrice=${currentPrice}, adjustedPrice=${adjustedPrice}, range=${range.lower}-${range.upper}`);
        } else {
          // Fallback to default range if can't get current price
          priceLower = 0.5;
          priceUpper = 2.0;
        }
      }
    }
  } else if (!isFinite(priceLower) || !isFinite(priceUpper) || priceLower <= 0 || priceUpper <= 0) {
    // Ask user for preferred range instead of auto-calculating
    return {
      tokenASymbol: params.tokenASymbol,
      tokenBSymbol: params.tokenBSymbol,
      resolvedAmountAText: params.amountAText || "",
      resolvedAmountBText: "",
      feeBps: feeBps,
      priceLower: "ASK_RANGE",
      priceUpper: "ASK_RANGE",
      poolFound: false
    };
  }
  
  // If we still don't have valid prices, use a reasonable default for SEI/USDC
  if (!isFinite(priceLower) || !isFinite(priceUpper) || priceLower <= 0 || priceUpper <= 0) {
    console.log('No valid prices calculated, using SEI/USDC default range');
    if (params.tokenASymbol.toLowerCase() === 'sei' && params.tokenBSymbol.toLowerCase() === 'usdc') {
      // SEI/USDC typical price range
      priceLower = 0.3;
      priceUpper = 0.4;
      console.log('Using SEI/USDC default range: 0.3-0.4');
    } else {
      priceLower = 0.5;
      priceUpper = 2.0;
      console.log('Using generic fallback range: 0.5-2.0');
    }
  }
  

  
  // Additional validation: ensure prices are valid
  if (!isFinite(priceLower) || !isFinite(priceUpper) || priceLower <= 0 || priceUpper <= 0) {
    console.log('Invalid prices detected, using fallback range');
    priceLower = 0.5;
    priceUpper = 2.0;
  }
  
  // Ensure upper > lower
  if (priceLower >= priceUpper) {
    console.log('Price range invalid (lower >= upper), swapping values');
    [priceLower, priceUpper] = [priceUpper, priceLower];
  }
  
  console.log(`Final calculated prices: lower=${priceLower}, upper=${priceUpper}`);
  
  // Normalize range: fix ordering and expand if equal
  if (priceLower >= priceUpper) {
    const lo = Math.min(priceLower, priceUpper);
    const hi = Math.max(priceLower, priceUpper);
    priceLower = lo;
    priceUpper = hi;
    if (priceLower === priceUpper) {
      priceLower = Math.max(1e-6, priceLower * 0.5);
      priceUpper = priceUpper * 2;
    }
  }

  if (token0 > token1) {
    [token0, token1] = [token1, token0];
    const invLower = 1 / priceUpper;
    const invUpper = 1 / priceLower;
    priceLower = invLower;
    priceUpper = invUpper;
    [amountAText, amountBText] = [amountBText, amountAText];
  }

  const [dec0, dec1] = await Promise.all([
    getTokenDecimals(provider as any, token0, token0 === tokenAAddr.toLowerCase() ? params.tokenASymbol : params.tokenBSymbol),
    getTokenDecimals(provider as any, token1, token1 === tokenBAddr.toLowerCase() ? params.tokenBSymbol : params.tokenASymbol)
  ]);

  // Compute sqrt price
  let poolFound = false;
  let sqrtPriceX96: bigint | null = null;
  try {
    const p = await getPoolAddress(provider, token0, token1, feeBps);
    if (p && p !== ethers.ZeroAddress) {
      poolFound = true;
      const pool = new ethers.Contract(p, POOL_ABI, provider);
      const slot0 = await pool.slot0();
      sqrtPriceX96 = BigInt(slot0[0]);
    }
  } catch {}

  let amount0Desired: bigint;
  let amount1Desired: bigint;
  if (amountAText && amountBText) {
    amount0Desired = ethers.parseUnits(amountAText, dec0);
    amount1Desired = ethers.parseUnits(amountBText, dec1);
  } else if (amountAText && !amountBText) {
    amount0Desired = ethers.parseUnits(amountAText, dec0);
    if (sqrtPriceX96) {
      const sqrt = sqrtPriceX96;
      amount1Desired = (amount0Desired * sqrt * sqrt) >> 192n;
    } else {
      // Fallback: derive from mid-price of provided range
      const mid = Math.sqrt(Math.max(1e-12, priceLower) * Math.max(1e-12, priceUpper));
      const amt1Text = (parseFloat(amountAText) * mid).toString();
      amount1Desired = ethers.parseUnits(amt1Text, dec1);
    }
  } else if (!amountAText && amountBText) {
    amount1Desired = ethers.parseUnits(amountBText, dec1);
    if (sqrtPriceX96) {
      const sqrt = sqrtPriceX96;
      amount0Desired = (amount1Desired << 192n) / (sqrt * sqrt);
    } else {
      const mid = Math.sqrt(Math.max(1e-12, priceLower) * Math.max(1e-12, priceUpper));
      const amt0Text = (parseFloat(amountBText) / mid).toString();
      amount0Desired = ethers.parseUnits(amt0Text, dec0);
    }
  } else {
    throw new Error('At least one token amount is required');
  }


  // Map back to original symbols order and format prices
  let resolved0 = ethers.formatUnits(amount0Desired, dec0);
  let resolved1 = ethers.formatUnits(amount1Desired, dec1);
  
  // Use the prices that were calculated earlier (they should be correct)
  let finalPriceLower = priceLower;
  let finalPriceUpper = priceUpper;
  
  if (tokenAAddr.toLowerCase() !== token0) {
    // swap back amounts and prices
    [resolved0, resolved1] = [resolved1, resolved0];
    // Prices are already in the correct direction from earlier calculation
    // No need to invert them again
  }
  
  // Simple price formatting - just show 4-5 digits after decimal
  const formatPrice = (price: number) => {
    console.log(`formatPrice input: ${price}`);
    
    // Convert to string and limit decimal places
    const priceStr = price.toString();
    
    if (priceStr.includes('e')) {
      // Handle scientific notation
      const num = Math.round(price * 1e12 * 1e6) / 1e6; // Convert and round to 6 decimal places      console.log(`formatPrice scientific: ${price} -> ${num}`);
      return num;
    }
    
    if (priceStr.includes('.')) {
      // Has decimal places
      const parts = priceStr.split('.');
      const integerPart = parts[0];
      const decimalPart = parts[1];
      
      if (decimalPart.length > 5) {
        // Truncate to 5 decimal places
        const truncated = `${integerPart}.${decimalPart.substring(0, 5)}`;
        const result = Number(truncated);
        console.log(`formatPrice truncated: ${price} -> ${result}`);
        return result;
      }
    }
    
    // No decimal or already short enough
    console.log(`formatPrice unchanged: ${price} -> ${price}`);
    return price;
  };
  
  console.log(`Final prices: lower=${finalPriceLower}, upper=${finalPriceUpper}, formatted: ${formatPrice(finalPriceLower)}-${formatPrice(finalPriceUpper)}`);
  
  return {
    tokenASymbol: params.tokenASymbol,
    tokenBSymbol: params.tokenBSymbol,
    resolvedAmountAText: resolved0,
    resolvedAmountBText: resolved1,
    feeBps,
    priceLower: String(formatPrice(finalPriceLower)),
    priceUpper: String(formatPrice(finalPriceUpper)),
    poolFound
  };
}

export async function addLiquidityMint(provider: ethers.BrowserProvider, params: AddLiquidityParams): Promise<{ txHash: string; tokenId?: bigint }> {
  if (/^0x0{40}$/i.test(SAILOR_POSITION_MANAGER)) {
    throw new Error('Position Manager address is not configured');
  }

  const signer = await provider.getSigner();
  const account = await signer.getAddress();

  // Resolve tokens
  let tokenAAddr = TOKEN_ADDRESSES[params.tokenASymbol.toLowerCase()];
  let tokenBAddr = TOKEN_ADDRESSES[params.tokenBSymbol.toLowerCase()];
  if (!tokenAAddr || !tokenBAddr) throw new Error('Unknown token symbol(s)');

  // Map native SEI (zero address) to wrapped via PositionManager.WETH9()
  try {
    const pmForWrap = new ethers.Contract(SAILOR_POSITION_MANAGER, POSITION_MANAGER_ABI, provider);
    const wrapped: string = await pmForWrap.WETH9();
    if (/^0x0{40}$/i.test(tokenAAddr)) tokenAAddr = wrapped;
    if (/^0x0{40}$/i.test(tokenBAddr)) tokenBAddr = wrapped;
  } catch {}

  // Sort tokens to token0 < token1 by address (Uniswap V3 rule)
  let token0 = tokenAAddr.toLowerCase();
  let token1 = tokenBAddr.toLowerCase();
  let amountAText = params.amountAText || '';
  let amountBText = params.amountBText || '';
  let priceLower = parseFloat(params.priceLower);
  let priceUpper = parseFloat(params.priceUpper);
  // Normalize range: fill defaults and fix ordering
  if (!isFinite(priceLower) || priceLower <= 0) priceLower = 0.5;
  if (!isFinite(priceUpper) || priceUpper <= 0) priceUpper = 2.0;
  if (priceLower >= priceUpper) {
    const lo = Math.min(priceLower, priceUpper);
    const hi = Math.max(priceLower, priceUpper);
    priceLower = lo;
    priceUpper = hi;
    if (priceLower === priceUpper) {
      priceLower = Math.max(1e-6, priceLower * 0.5);
      priceUpper = priceUpper * 2;
    }
  }
  // Determine effective fee: prefer existing pool tier if any
  let feeBps = params.feeBps;
  try {
    const factory = new ethers.Contract(SAILOR_FACTORY, FACTORY_ABI, provider);
    const feeCandidates = [3000, 500, 100, 10000];
    for (const f of feeCandidates) {
      try {
        const addr = await factory.getPool(token0, token1, f);
        if (addr && addr !== ethers.ZeroAddress) {
          feeBps = f;
          break;
        }
      } catch {}
    }
  } catch {}

  if (token0 > token1) {
    // swap ordering
    [token0, token1] = [token1, token0];
    // invert price range (price was tokenA in tokenB)
    const invLower = 1 / priceUpper;
    const invUpper = 1 / priceLower;
    priceLower = invLower;
    priceUpper = invUpper;
    // Also swap amounts to keep (tokenA, tokenB) mapping reasonable later
    [amountAText, amountBText] = [amountBText, amountAText];
  }

  // Get decimals
  const [dec0, dec1] = await Promise.all([
    getTokenDecimals(provider, token0, token0 === tokenAAddr.toLowerCase() ? params.tokenASymbol : params.tokenBSymbol),
    getTokenDecimals(provider, token1, token1 === tokenBAddr.toLowerCase() ? params.tokenBSymbol : params.tokenASymbol)
  ]);

  // Fetch pool data to compute price for auto-calculation if one amount is missing
  let poolAddrForPrice: string | null = null;
  let sqrtPriceX96: bigint | null = null;
  try {
    const p = await getPoolAddress(provider, token0, token1, feeBps);
    if (p && p !== ethers.ZeroAddress) {
      poolAddrForPrice = p;
      const pool = new ethers.Contract(p, POOL_ABI, provider);
      const slot0 = await pool.slot0();
      sqrtPriceX96 = BigInt(slot0[0]);
    }
  } catch {}

  let amount0Desired: bigint;
  let amount1Desired: bigint;

  if (amountAText && amountBText) {
    amount0Desired = ethers.parseUnits(amountAText, dec0);
    amount1Desired = ethers.parseUnits(amountBText, dec1);
  } else if (amountAText && !amountBText) {
    if (!sqrtPriceX96) throw new Error('Pool not found to auto-calculate token amounts');
    amount0Desired = ethers.parseUnits(amountAText, dec0);
    const sqrt = sqrtPriceX96;
    const numerator = amount0Desired * sqrt * sqrt;
    // divide by 2^192
    amount1Desired = numerator >> 192n;
  } else if (!amountAText && amountBText) {
    if (!sqrtPriceX96) throw new Error('Pool not found to auto-calculate token amounts');
    amount1Desired = ethers.parseUnits(amountBText, dec1);
    const sqrt = sqrtPriceX96;
    // amount0 = amount1 * 2^192 / (sqrt^2)
    const numerator = amount1Desired << 192n;
    const denom = sqrt * sqrt;
    amount0Desired = numerator / denom;
  } else {
    throw new Error('At least one token amount is required');
  }

  // Compute ticks
  // Fetch tick spacing from any existing pool; if pool not exist, try typical spacing from fee tier
  let tickSpacing = 60; // default typical for 0.3%
  try {
    const poolAddr = poolAddrForPrice || await getPoolAddress(provider, token0, token1, feeBps);
    if (poolAddr && poolAddr !== ethers.ZeroAddress) {
      const pool = new ethers.Contract(poolAddr, POOL_ABI, provider);
      tickSpacing = Math.abs(Number(await pool.tickSpacing()));
    } else {
      // Fee tier heuristic
      tickSpacing = feeBps === 100 ? 1 : feeBps === 500 ? 10 : feeBps === 3000 ? 60 : 200;
    }
  } catch {}

  const tickLRaw = priceToTick(priceLower);
  const tickURaw = priceToTick(priceUpper);
  let tickLower = roundToTickSpacing(Math.min(tickLRaw, tickURaw), tickSpacing, 'down');
  let tickUpper = roundToTickSpacing(Math.max(tickLRaw, tickURaw), tickSpacing, 'up');
  if (tickLower === tickUpper) {
    tickLower -= tickSpacing;
    tickUpper += tickSpacing;
  }

  // Approvals
  const pm = new ethers.Contract(SAILOR_POSITION_MANAGER, POSITION_MANAGER_ABI, signer);
  const erc0 = new ethers.Contract(token0, ERC20_ABI, signer);
  const erc1 = new ethers.Contract(token1, ERC20_ABI, signer);
  const [allow0, allow1] = await Promise.all([
    erc0.allowance(account, SAILOR_POSITION_MANAGER),
    erc1.allowance(account, SAILOR_POSITION_MANAGER)
  ]) as [bigint, bigint];
  if (allow0 < amount0Desired) {
    const tx = await erc0.approve(SAILOR_POSITION_MANAGER, amount0Desired);
    await tx.wait();
  }
  if (allow1 < amount1Desired) {
    const tx = await erc1.approve(SAILOR_POSITION_MANAGER, amount1Desired);
    await tx.wait();
  }

  const slippageBps = BigInt(params.slippageBps ?? 100);
  const amount0Min = (amount0Desired * (10000n - slippageBps)) / 10000n;
  const amount1Min = (amount1Desired * (10000n - slippageBps)) / 10000n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + (params.deadlineSec ?? 20 * 60));

  const mintParams = {
    token0,
    token1,
    fee: feeBps,
    tickLower,
    tickUpper,
    amount0Desired,
    amount1Desired,
    amount0Min,
    amount1Min,
    recipient: params.recipient,
    deadline
  };

  const tx = await pm.mint(mintParams);
  await tx.wait();
  // Some implementations return values via logs; we return only tx hash here.
  return { txHash: tx.hash };
}




