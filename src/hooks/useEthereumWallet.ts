import { useCallback, useEffect, useState } from 'react';
import { SEI_CHAIN_ID_HEX, SEI_RPC_URL } from '../services/seiConfig';

type EthereumProvider = {
  isMetaMask?: boolean;
  request: (args: { method: string; params?: any[] }) => Promise<any>;
  on?: (event: string, handler: (...args: any[]) => void) => void;
  removeListener?: (event: string, handler: (...args: any[]) => void) => void;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export function useEthereumWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  const ensureSeiNetwork = useCallback(async () => {
    if (!window.ethereum) throw new Error('MetaMask not found');
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: SEI_CHAIN_ID_HEX }]
      });
    } catch (switchError: any) {
      if (switchError?.code === 4902) {
        const seiNetwork = {
          chainId: SEI_CHAIN_ID_HEX,
          chainName: 'Sei Network',
          rpcUrls: [SEI_RPC_URL],
          nativeCurrency: { name: 'Sei', symbol: 'SEI', decimals: 18 },
          blockExplorerUrls: ['https://seitrace.com']
        };
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [seiNetwork]
        });
      } else {
        throw switchError;
      }
    }
  }, []);

  const connect = useCallback(async () => {
    if (!window.ethereum) throw new Error('MetaMask not found');
    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    await ensureSeiNetwork();
    const currentChainId = await window.ethereum.request({ method: 'eth_chainId' });
    setChainId(currentChainId);
    const acc = Array.isArray(accounts) && accounts.length > 0 ? accounts[0] : null;
    setAddress(acc);
    setIsConnected(Boolean(acc));
    return acc || undefined;
  }, [ensureSeiNetwork]);

  useEffect(() => {
    const handlerAccounts = (accs: string[]) => {
      const acc = Array.isArray(accs) && accs.length > 0 ? accs[0] : null;
      setAddress(acc);
      setIsConnected(Boolean(acc));
    };
    const handlerChain = (cid: string) => setChainId(cid);
    if (window.ethereum?.on) {
      window.ethereum.on('accountsChanged', handlerAccounts);
      window.ethereum.on('chainChanged', handlerChain);
    }
    return () => {
      if (window.ethereum?.removeListener) {
        window.ethereum.removeListener('accountsChanged', handlerAccounts);
        window.ethereum.removeListener('chainChanged', handlerChain);
      }
    };
  }, []);

  return { address, chainId, isConnected, connect };
}


