export async function ensureSeiNetwork(): Promise<{ ok: boolean; chainId?: string }> {
  try {
    const cid = await (window as any).ethereum?.request?.({ method: 'eth_chainId' });
    if (cid === '0x531') return { ok: true, chainId: cid };
    return { ok: false, chainId: cid };
  } catch {
    return { ok: false };
  }
}



