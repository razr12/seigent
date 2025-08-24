# The Seigent - Intelligent DeFi Assistant

<div align="center">

![The Seigent Logo](public/logo.png)

**A modular network of interoperable DeFi agents for the Sei blockchain**

[![React](https://img.shields.io/badge/React-19.1.0-blue.svg)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue.svg)](https://www.typescriptlang.org/)
[![Ethers.js](https://img.shields.io/badge/Ethers.js-6.15.0-orange.svg)](https://docs.ethers.io/)
[![Sei Blockchain](https://img.shields.io/badge/Sei-Blockchain-green.svg)](https://sei.io/)

</div>

---

## Description

**The Seigent** is a revolutionary platform that makes DeFi accessible to everyone through natural language communication. Imagine having a personal crypto assistant that can perform complex blockchain operations simply by understanding your commands in plain language.

### Core Concept

> *"DeFi is powerful, but painfully complex. What if instead of wrestling with a dozen different protocols, you could just ask your crypto team to manage your assets?"*

We're building **The Seigent** — the first modular AI network for DeFi. It's a network of interoperable AI agents that execute complex on-chain operations through natural language chat.

---

## Key Features

### **Network of Specialized Agents**
- **Trading agent** - automatic swaps and arbitrage
- **Staking agent** - validator management and rewards
- **Liquidity agent** - LP position provision and management
- **Analytics agent** - market analysis and sentiment

### **Interoperable Ecosystem**
- Agents work together to create complex strategies
- Modular architecture for easy expansion
- Standardized framework for developers

### **Natural Language**
- Communicate with DeFi as if talking to a real person
- Complex operations through simple commands
- Interactive visual elements

### **Automation**
- Event-triggered actions
- Autonomous task execution
- Long-term adaptability and learning

---

## Tech Stack

| Component | Technology | Version |
|-----------|------------|---------|
| **Frontend** | React + TypeScript | 19.1.0 |
| **Backend** | Node.js + Express | Latest |
| **Web3** | Ethers.js | 6.15.0 |
| **Blockchain** | Sei EVM | Chain ID: 1329 |
| **AI** | Open Router + Groq | Latest |
| **Styling** | CSS3 + Lucide Icons | - |
| **Build** | Create React App | 5.0.1 |

---

## Quick Start

### Prerequisites
- Node.js 18+ 
- MetaMask
- Connection to Sei network

### Installation

```bash
# Clone repository
git clone https://github.com/razr12/seigent.git
cd seigent

# Install dependencies
npm install

# Start development mode
npm start

# Start server (in separate terminal)
npm run start:server
```

### Environment Variables

Create `.env.local` file in project root:

```env
REACT_APP_SEI_RPC_URL=https://evm-rpc.sei-apis.com
REACT_APP_SEI_EXPLORER_BASE=https://seitrace.com
REACT_APP_STAKE_CONTRACT_ADDRESS=0x0000000000000000000000000000000000000000
REACT_APP_SEI_STAKING_PRECOMPILE=0x0000000000000000000000000000000000001005
REACT_APP_DEFAULT_VALIDATOR=seivaloper1y82m5y3wevjneamzg0pmx87dzanyxzht0kepvn
```

---

## Usage Examples

### Token Swaps
```
"Swap 100 SEI for USDC"
"Swap 50 USDC for SEI with minimum output of 45 SEI"
```

### Staking
```
"Stake 1000 SEI with Sei validator"
"Show my staking rewards"
```

### Liquidity
```
"Add liquidity to SEI/USDC pool with price range 0.8-1.2"
"Show my LP positions"
```

### Analytics
```
"What's the trend for SEI/USDC?"
"Show top 5 pools by APY"
```

---

## Architecture

```
src/                    # Frontend source code
├── components/         # React components
│   ├── ChatHeader/    # Chat header
│   ├── ChatInput/     # Input field
│   ├── ChatMessages/  # Chat messages
│   └── WalletConnectButton/ # Wallet connection button
├── services/          # Business logic
│   ├── swap.ts       # Swap operations
│   ├── staking.ts    # Staking
│   ├── liquidity.ts  # Liquidity management
│   └── transfer.ts   # Token transfers
├── ai/               # AI provider (Open Router + Groq)
├── hooks/            # React hooks
└── types/            # TypeScript types

server/                # Backend server
├── index.js          # Express server entry point
└── package.json      # Server dependencies
```

---

## Development

### Available Scripts

```bash
npm start          # Start development mode
npm run build      # Build for production
npm test           # Run tests
npm run start:server # Start backend server
```

### Project Structure

- **Frontend**: React application with TypeScript
- **Backend**: Node.js server for AI integration
- **Smart Contracts**: Integration with Sei protocols
- **AI Layer**: Natural language processing

---

## Features

### **Modern UI/UX**
- Responsive design for all devices
- Intuitive interface
- Beautiful animations and transitions

### **Security**
- Transaction verification before execution
- MetaMask integration
- Secure private key management



---

## Contributing

We welcome community contributions! Here's how you can help:

1. **Fork** the repository
2. Create a **feature branch** (`git checkout -b feature/AmazingFeature`)
3. **Commit** your changes (`git commit -m 'Add some AmazingFeature'`)
4. **Push** to the branch (`git push origin feature/AmazingFeature`)
5. Open a **Pull Request**

### Reporting Bugs

If you found a bug, please create an issue with detailed description:
- Steps to reproduce
- Expected behavior
- Actual behavior
- Screenshots (if applicable)

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## Useful Links

- [Official Website](https://seigent.xyz)
- [Twitter](https://x.com/seigentxyz)

---



---

<div align="center">

**Made with ❤️ by The Seigent Team**

*Simplifying DeFi for everyone*

[![GitHub stars](https://img.shields.io/github/stars/razr12/seigent?style=social)](https://github.com/razr12/seigent)
[![GitHub forks](https://img.shields.io/github/forks/razr12/seigent?style=social)](https://github.com/razr12/seigent)
[![GitHub issues](https://img.shields.io/github/issues/razr12/seigent)](https://github.com/razr12/seigent/issues)

</div>
