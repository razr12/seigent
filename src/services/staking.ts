import { ethers } from 'ethers';
import { DEFAULT_VALIDATOR, LIQUID_STAKING_ABI, SEI_STAKING_PRECOMPILE, STAKE_CONTRACT_ADDRESS } from './seiConfig';

export async function stakeSei(
  provider: ethers.BrowserProvider,
  account: string,
  amountEth: string
): Promise<{ txHash: string }> {
  const signer = await provider.getSigner();

  if (/^0x0{40}$/i.test(STAKE_CONTRACT_ADDRESS)) {
    const staking = new ethers.Contract(SEI_STAKING_PRECOMPILE, ['function delegate(string validator) payable returns (bool)'], signer);
    try {
      const tx = await staking.delegate(DEFAULT_VALIDATOR, { value: ethers.parseEther(amountEth) });
      return { txHash: tx.hash };
    } catch (err: any) {
      // If user rejected the transaction, re-throw the error
      if (err?.code === 4001 || err?.code === 'ACTION_REJECTED' || /user rejected|denied/i.test(String(err?.message || err))) {
        throw err;
      }
      
      // fallback raw send
      try {
        const data = staking.interface.encodeFunctionData('delegate', [DEFAULT_VALIDATOR]);
        const valueHex = '0x' + ethers.parseEther(amountEth).toString(16);
        const txHash = await (window.ethereum as any).request({
          method: 'eth_sendTransaction',
          params: [{
            from: account,
            to: SEI_STAKING_PRECOMPILE,
            data,
            value: valueHex,
          }]
        });
        return { txHash };
      } catch (fallbackErr: any) {
        // If fallback also fails, throw the original error
        throw err;
      }
    }
  } else {
    const contract = new ethers.Contract(STAKE_CONTRACT_ADDRESS, LIQUID_STAKING_ABI, signer);
    const tx = await contract.stake({ value: ethers.parseEther(amountEth) });
    return { txHash: tx.hash };
  }
}

export async function unstakeSei(
  provider: ethers.BrowserProvider,
  account: string,
  amountEth: string
): Promise<{ txHash: string }> {
  const signer = await provider.getSigner();

  if (/^0x0{40}$/i.test(STAKE_CONTRACT_ADDRESS)) {
    // For native staking precompile, we need to use undelegate
    const staking = new ethers.Contract(SEI_STAKING_PRECOMPILE, ['function undelegate(string validator, uint256 amount) returns (bool)'], signer);
    try {
      const tx = await staking.undelegate(DEFAULT_VALIDATOR, ethers.parseEther(amountEth));
      return { txHash: tx.hash };
    } catch (err: any) {
      // If user rejected the transaction, re-throw the error
      if (err?.code === 4001 || err?.code === 'ACTION_REJECTED' || /user rejected|denied/i.test(String(err?.message || err))) {
        throw err;
      }
      throw err;
    }
  } else {
    // For liquid staking contracts
    const contract = new ethers.Contract(STAKE_CONTRACT_ADDRESS, LIQUID_STAKING_ABI, signer);
    const tx = await contract.unstake(ethers.parseEther(amountEth));
    return { txHash: tx.hash };
  }
}


