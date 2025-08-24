import { ethers } from 'ethers';
import { DEFAULT_POOL_FEES, ERC20_ABI, POOL_ABI, QUOTER_V2_ABI, SAILOR_QUOTER_V2, SAILOR_SWAP_ROUTER, SWAP_ROUTER_ABI, TOKEN_ADDRESSES, FACTORY_ABI, SAILOR_FACTORY } from './seiConfig';

export type SwapQuote = {
  amountOut: bigint;
  fee: number;
  pathBytes?: string; // if multihop
};

export async function getTokenDecimals(provider: ethers.Provider, address: string): Promise<number> {
  // Native SEI: zero address
  if (/^0x0{40}$/i.test(address)) return 18;
  const erc20 = new ethers.Contract(address, ERC20_ABI, provider);
  const decimals: number = Number(await erc20.decimals());
  return decimals;
}

// Build v3 path bytes: tokenIn (20) + fee (3) + tokenOut (20) [+ fee + token ...]
function encodePath(tokens: string[], fees: number[]): string {
  if (tokens.length !== fees.length + 1) throw new Error('Invalid path');
  const parts: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i].toLowerCase();
    const feeHex = fees[i].toString(16).padStart(6, '0');
    parts.push(token.replace(/^0x/, ''));
    parts.push(feeHex);
  }
  parts.push(tokens[tokens.length - 1].toLowerCase().replace(/^0x/, ''));
  return '0x' + parts.join('');
}

async function tryQuoteSingle(
  provider: ethers.Provider,
  tokenIn: string,
  tokenOut: string,
  amountIn: bigint,
  feeCandidates: number[]
): Promise<SwapQuote | null> {
  const quoter = new ethers.Contract(SAILOR_QUOTER_V2, QUOTER_V2_ABI, provider);
  for (const fee of feeCandidates) {
    try {
      const res = await quoter.quoteExactInputSingle({ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0n });
      return { amountOut: res[0] as bigint, fee };
    } catch {}
  }
  return null;
}

async function tryQuotePath(
  provider: ethers.Provider,
  tokens: string[],
  fees: number[],
  amountIn: bigint
): Promise<SwapQuote | null> {
  const quoter = new ethers.Contract(SAILOR_QUOTER_V2, QUOTER_V2_ABI, provider);
  const path = encodePath(tokens, fees);
  try {
    const res = await quoter.quoteExactInput(path, amountIn);
    return { amountOut: res[0] as bigint, fee: -1, pathBytes: path };
  } catch {
    return null;
  }
}

export async function quoteBest(
  provider: ethers.Provider,
  tokenIn: string,
  tokenOut: string,
  amountIn: bigint
): Promise<SwapQuote | null> {
  // Try with fee hint from known pool first
  // Removed hardcoded pools pointing to wrapped SEI

  // 1) Direct without hint
  const direct = await tryQuoteSingle(provider, tokenIn, tokenOut, amountIn, DEFAULT_POOL_FEES);
  if (direct) return direct;

  // 1b) Direct with path-based quote across all fee tiers
  for (const fee of DEFAULT_POOL_FEES) {
    const q = await tryQuotePath(provider, [tokenIn, tokenOut], [fee], amountIn);
    if (q) return q;
  }

  // 2) Multihop via wrapped native removed per requirement; rely on direct path

  return null;
}

export async function executeSwap(
  provider: ethers.BrowserProvider,
  account: string,
  amountStr: string,
  tokenInSymRaw: string,
  tokenOutSymRaw: string,
  slippageBps = 100
): Promise<{ txHash: string; blockNumber?: number }> {
  const signer = await provider.getSigner();
  const tokenInSym = tokenInSymRaw.toLowerCase();
  const tokenOutSym = tokenOutSymRaw.toLowerCase();
  const isAddr = (v: string) => /^0x[0-9a-f]{40}$/i.test(v);
  let tokenIn = isAddr(tokenInSym) ? tokenInSym : TOKEN_ADDRESSES[tokenInSym];
  let tokenOut = isAddr(tokenOutSym) ? tokenOutSym : TOKEN_ADDRESSES[tokenOutSym];
  if (!tokenIn || !tokenOut) throw new Error(`Unknown token address for ${!tokenIn ? tokenInSym : tokenOutSym}`);

  const router = new ethers.Contract(SAILOR_SWAP_ROUTER, SWAP_ROUTER_ABI, signer);
  const wasNativeIn = tokenInSym === 'sei' || /^0x0{40}$/i.test(tokenIn);
  if (wasNativeIn) {
    // Map native SEI to router's wrapped native (router will wrap when sending value)
    const wrapped = await router.WETH9();
    tokenIn = wrapped;
  }
  const decimalsIn = await getTokenDecimals(provider, tokenIn);
  const amountIn = ethers.parseUnits(amountStr, decimalsIn);

  // Balance checks before approvals/tx
  try {
    if (wasNativeIn) {
      const nativeBal: bigint = await (provider as any).getBalance(account);
      if (nativeBal < amountIn) {
        throw new Error('Insufficient SEI balance');
      }
    } else {
      const readErc20 = new ethers.Contract(tokenIn, ERC20_ABI, provider);
      const bal: bigint = await readErc20.balanceOf(account);
      if (bal < amountIn) {
        throw new Error('Insufficient token balance');
      }
    }
  } catch (e) {
    throw e;
  }

  // Try symbol-based known pool fee first (restores previous behavior)
  let quote = null as SwapQuote | null;
  const KNOWN_POOLS_SYM: Record<string, string> = {
    'sei-usdc': '0x038aac60e1d17ce2229812eca8ee7800214baffc',
    'usdc-sei': '0x038aac60e1d17ce2229812eca8ee7800214baffc'
  };
  const symKey = `${tokenInSym}-${tokenOutSym}`;
  const symPool = KNOWN_POOLS_SYM[symKey];
  if (symPool) {
    try {
      const pool = new ethers.Contract(symPool, POOL_ABI, provider);
      const poolFee: number = Number(await pool.fee());
      const hinted = await tryQuoteSingle(provider, tokenIn, tokenOut, amountIn, [poolFee]);
      if (hinted) quote = hinted;
    } catch {}
  }

  if (!quote) {
    quote = await quoteBest(provider, tokenIn, tokenOut, amountIn);
  }
  // Fallback: if quoter is unavailable but pool exists, pick best-known fee and proceed with minOut=0 (no price protection)
  let selectedFee: number | null = null;
  if (!quote) {
    try {
      const providerAny: any = provider as any;
      const factory = new ethers.Contract(SAILOR_FACTORY, FACTORY_ABI, providerAny);
      // Prefer typical concentrated fee order
      const feeOrder = [3000, 500, 100, 10000].filter(f => DEFAULT_POOL_FEES.includes(f));
      for (const fee of feeOrder) {
        try {
          const poolAddr = await factory.getPool(tokenIn, tokenOut, fee);
          if (poolAddr && poolAddr !== ethers.ZeroAddress) {
            selectedFee = fee;
            break;
          }
        } catch {}
      }
    } catch {}
  }
  if (!quote && selectedFee === null) throw new Error('No route found');

  const minOut = quote ? (quote.amountOut * BigInt(10000 - slippageBps)) / 10000n : 0n;

  // Approve if needed
  if (!wasNativeIn) {
    const erc20 = new ethers.Contract(tokenIn, ERC20_ABI, signer);
    const allowance: bigint = await erc20.allowance(account, SAILOR_SWAP_ROUTER);
    if (allowance < amountIn) {
      const approveTx = await erc20.approve(SAILOR_SWAP_ROUTER, amountIn);
      await approveTx.wait();
    }
  }

  if (quote && quote.pathBytes) {
    const params = {
      path: quote.pathBytes,
      recipient: account,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 20 * 60),
      amountIn,
      amountOutMinimum: minOut
    };
    const overrides = wasNativeIn ? { value: amountIn } : {};
    const tx = await router.exactInput(params, overrides as any);
    const receipt = await tx.wait();
    return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
  } else {
    // Prefer path-based swap if input is native (wrapped by router)
    if (wasNativeIn) {
      const feeForPath = (quote && quote.fee && quote.fee > 0) ? quote.fee : (selectedFee as number);
      const path = encodePath([tokenIn, tokenOut], [feeForPath]);
      const params = {
        path,
        recipient: account,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 20 * 60),
        amountIn,
        amountOutMinimum: minOut
      };
      const overrides = { value: amountIn } as any;
      const tx = await router.exactInput(params, overrides);
      const receipt = await tx.wait();
      return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
    }

    // If we have no quote but selectedFee was found, prefer exactInput with a direct path
    if (quote == null && selectedFee != null) {
      const path = encodePath([tokenIn, tokenOut], [selectedFee]);
      const params = {
        path,
        recipient: account,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 20 * 60),
        amountIn,
        amountOutMinimum: 0n
      };
      try {
        const tx = await router.exactInput(params);
        const receipt = await tx.wait();
        return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
      } catch (e) {
        // Fallback to exactInputSingle if path-based fails for any router-impl reason
        const single = {
          tokenIn,
          tokenOut,
          fee: selectedFee as number,
          recipient: account,
          deadline: BigInt(Math.floor(Date.now() / 1000) + 20 * 60),
          amountIn,
          amountOutMinimum: 0n,
          sqrtPriceLimitX96: 0n
        };
        const tx = await router.exactInputSingle(single);
        const receipt = await tx.wait();
        return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
      }
    }

    const params = {
      tokenIn,
      tokenOut,
      fee: (quote ? (quote.fee as number) : (selectedFee as number)),
      recipient: account,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 20 * 60),
      amountIn,
      amountOutMinimum: minOut,
      sqrtPriceLimitX96: 0n
    };
    const tx = await router.exactInputSingle(params);
    const receipt = await tx.wait();
    return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
  }
}

export async function diagnoseSwap(
  provider: ethers.BrowserProvider | ethers.Provider,
  tokenInSymRaw: string,
  tokenOutSymRaw: string
): Promise<string> {
  try {
    const tokenInSym = tokenInSymRaw.toLowerCase();
    const tokenOutSym = tokenOutSymRaw.toLowerCase();
    const isAddr = (v: string) => /^0x[0-9a-f]{40}$/i.test(v);
    const resolve = (v: string) => isAddr(v) ? v : TOKEN_ADDRESSES[v];
    let tokenIn = resolve(tokenInSym);
    let tokenOut = resolve(tokenOutSym);
    const signerOrProv: any = provider as any;
    const router = new ethers.Contract(SAILOR_SWAP_ROUTER, SWAP_ROUTER_ABI, signerOrProv);
    const wrapped = await router.WETH9();
    const isNativeIn = tokenInSym === 'sei' || /^0x0{40}$/i.test(String(tokenIn));
    if (isNativeIn) tokenIn = wrapped;
    // balances and allowance (best-effort)
    let account = '';
    try {
      if ('getSigner' in provider) {
        const signer = await (provider as ethers.BrowserProvider).getSigner();
        account = await signer.getAddress();
      }
    } catch {}
    let nativeBal = '';
    let wethBal = '';
    let allowance = '';
    try {
      if (account) {
        if ('getBalance' in provider) {
          const bn = await (provider as any).getBalance(account);
          nativeBal = bn.toString();
        }
        const erc = new ethers.Contract(tokenIn, ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)'], signerOrProv);
        const [b, a] = await Promise.all([erc.balanceOf(account), erc.allowance(account, SAILOR_SWAP_ROUTER)]);
        wethBal = b.toString();
        allowance = a.toString();
      }
    } catch {}
    const factory = new ethers.Contract(SAILOR_FACTORY, FACTORY_ABI, signerOrProv);
    const pools: string[] = [];
    for (const fee of DEFAULT_POOL_FEES) {
      try {
        const p = await factory.getPool(tokenIn, tokenOut, fee);
        pools.push(`${fee}: ${p}`);
      } catch {
        pools.push(`${fee}: error`);
      }
    }
    return [
      `router.WETH9=${wrapped}`,
      `tokenIn=${tokenIn}`,
      `tokenOut=${tokenOut}`,
      (account ? `account=${account}` : ''),
      (nativeBal ? `nativeBal=${nativeBal}` : ''),
      (wethBal ? `wethBal=${wethBal}` : ''),
      (allowance ? `allowance=${allowance}` : ''),
      `pools=${pools.join(', ')}`
    ].join(' | ');
  } catch (e: any) {
    return `diagnose-error=${String(e?.message || e)}`;
  }
}


