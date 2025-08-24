import React from 'react';

interface Props {
  className?: string;
  isConnected: boolean;
  address?: string | null;
  onConnect: () => void | Promise<void>;
}

const WalletConnectButton: React.FC<Props> = ({ className, isConnected, address, onConnect }) => {
  const short = address ? `${address.slice(0, 6)}...${address.slice(-4)}` : '';
  return (
    <button onClick={onConnect} className={`connect-wallet-button ${isConnected ? 'connected' : ''} ${className || ''}`}>
      <img src="/MetaMask-icon-fox.svg" alt="MetaMask" className="wallet-icon" />
      <span className="wallet-text">{isConnected ? short : 'Connect MetaMask'}</span>
    </button>
  );
};

export default WalletConnectButton;


