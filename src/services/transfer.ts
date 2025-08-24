import { ethers } from 'ethers';
import { ERC20_ABI, TOKEN_ADDRESSES } from './seiConfig';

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

const isAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);

export type TransferResult = { txHash: string; blockNumber?: number };

function isUserRejected(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || err || '').toLowerCase();
  return code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msg);
}

/**
 * Send native SEI or ERC-20 token to a recipient.
 * token can be a symbol from TOKEN_ADDRESSES (e.g., 'sei', 'usdc') or a direct token address.
 */
export async function sendToken(
  provider: ethers.BrowserProvider,
  account: string,
  amountText: string,
  token: string,
  recipient: string
): Promise<TransferResult> {
  if (!isAddress(recipient)) throw new Error('Invalid recipient address');

  const signer = await provider.getSigner();
  const lower = token.toLowerCase();
  let tokenAddr = isAddress(lower) ? lower : (TOKEN_ADDRESSES[lower] || '');
  const isNative = lower === 'sei' || tokenAddr === '0x0000000000000000000000000000000000000000' || token === '0x0000000000000000000000000000000000000000';

  if (isNative) {
    const value = ethers.parseUnits(amountText, 18);
    // balance check
    const bal = await (provider as any).getBalance(account) as bigint;
    if (bal < value) throw new Error('Insufficient SEI balance');
    try {
      const tx = await signer.sendTransaction({ to: recipient, value });
      const receipt = await tx.wait();
      return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
    } catch (e: any) {
      // Do not retry if user rejected
      if (isUserRejected(e)) {
        throw e;
      }
      // Retry with fixed gas limit to avoid estimateGas issues on some recipients
      const tx = await signer.sendTransaction({ to: recipient, value, gasLimit: 21000n });
      const receipt = await tx.wait();
      return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
    }
  }

  if (!tokenAddr) throw new Error('Unknown token');
  const dec = await getTokenDecimals(provider, tokenAddr, lower);
  const amount = ethers.parseUnits(amountText, dec);
  // erc20 balance check
  const read = new ethers.Contract(tokenAddr, ERC20_ABI, provider);
  const userBal: bigint = await read.balanceOf(account).catch(() => 0n);
  if (userBal < amount) throw new Error('Insufficient token balance');
  const erc20 = new ethers.Contract(tokenAddr, [...ERC20_ABI, 'function transfer(address to, uint256 amount) returns (bool)'], signer);
  try {
    const tx = await erc20.transfer(recipient, amount);
    const receipt = await tx.wait();
    return { txHash: tx.hash, blockNumber: receipt?.blockNumber };
  } catch (e: any) {
    if (isUserRejected(e)) {
      throw e;
    }
    throw e;
  }
}


