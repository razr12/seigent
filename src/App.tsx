import React, { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { MessageSquare, ArrowLeftRight, Shield, Banknote, Search } from 'lucide-react';
import './App.css';
import ChatMessages from './components/ChatMessages/ChatMessages';
import ChatInput from './components/ChatInput/ChatInput';
import WalletConnectButton from './components/WalletConnectButton';
import { useEthereumWallet } from './hooks/useEthereumWallet';
// Local intent detectors removed: AI-only flow
import { executeSwap, diagnoseSwap } from './services/swap';
import { addLiquidityMint, previewAddLiquidity } from './services/liquidity';
import { handleMarketQuery } from './services/market';
import { stakeSei, unstakeSei } from './services/staking';
import { getExplorerTxUrl } from './services/seiConfig';
import { ensureSeiNetwork } from './lib/network';
// Dexscreener integration removed
import { aiChat } from './ai/provider';
import { sendToken } from './services/transfer';

// Window.ethereum types are declared in hooks/useEthereumWallet

import { Message, Chat } from './types/chat';

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isChatStarted, setIsChatStarted] = useState(false);
  const wallet = useEthereumWallet();
  const [pendingLp, setPendingLp] = useState<null | {
    tokenA: string;
    tokenB: string;
    amountA: string;
    amountB: string;
    feeBps: number;
    priceLower: string;
    priceUpper: string;
  }>(null);
  
  const [pendingStake, setPendingStake] = useState<null | {
    amount: string;
  }>(null);
  
  const [pendingUnstake, setPendingUnstake] = useState<null | {
    amount: string;
  }>(null);

  async function confirmPendingLp() {
    if (!pendingLp) return;
    try {
      const account = await handleConnectWallet();
      if (!account || !window.ethereum) return;
      const provider = new ethers.BrowserProvider(window.ethereum as any);
      const result = await addLiquidityMint(provider, {
        tokenASymbol: pendingLp.tokenA,
        tokenBSymbol: pendingLp.tokenB,
        amountAText: pendingLp.amountA,
        amountBText: pendingLp.amountB,
        feeBps: pendingLp.feeBps,
        priceLower: pendingLp.priceLower,
        priceUpper: pendingLp.priceUpper,
        recipient: account
      });
      const successMsg: Message = {
        id: (Date.now() + 1).toString(),
        text: `Liquidity added successfully! Transaction: ${getExplorerTxUrl(result.txHash)}`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, successMsg]);
    } catch (err: any) {
      const botMessage: Message = {
        id: (Date.now() + 1).toString(),
        text: /user rejected|denied/i.test(String(err?.message || err)) ? 'Transaction cancelled.' : `Failed to add liquidity: ${err?.message || err}`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, botMessage]);
    } finally {
      setPendingLp(null);
      setIsLoading(false);
    }
  }

  async function confirmPendingStake() {
    if (!pendingStake) return;
    try {
      await handleStakeFlow(pendingStake.amount);
      // If successful, pendingStake will be cleared in handleStakeFlow
    } catch (err: any) {
      const msgStr: string = String(err?.message || err);
      const code = err?.code;
      const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msgStr);
      
      const botMessage: Message = {
        id: (Date.now() + 1).toString(),
        text: userRejected ? 'Staking cancelled by user.' : `Failed to stake: ${msgStr}`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, botMessage]);
      
      // Always clear pending state on error
      setPendingStake(null);
      setIsLoading(false);
    }
  }

  async function confirmPendingUnstake() {
    if (!pendingUnstake) return;
    try {
      await handleUnstakeFlow(pendingUnstake.amount);
      // If successful, pendingUnstake will be cleared in handleUnstakeFlow
    } catch (err: any) {
      const msgStr: string = String(err?.message || err);
      const code = err?.code;
      const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msgStr);
      
      const botMessage: Message = {
        id: (Date.now() + 1).toString(),
        text: userRejected ? 'Unstaking cancelled by user.' : `Failed to unstake: ${msgStr}`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, botMessage]);
      
      // Always clear pending state on error
      setPendingUnstake(null);
      setIsLoading(false);
    }
  }

  function cancelPendingLp() {
    if (!pendingLp) return;
    const msg: Message = {
      id: (Date.now() + 1).toString(),
      text: 'Liquidity provision cancelled.',
      sender: 'Seigent AI',
      timestamp: new Date(),
      isOwn: false
    };
    setMessages(prev => [...prev, msg]);
    setPendingLp(null);
    setIsLoading(false);
  }
  function formatTitleFromText(text: string): string {
    const words = text.trim().split(/\s+/).slice(0, 3);
    if (words.length === 0) return 'New Chat';
    const joined = words.join(' ');
    return joined.charAt(0).toUpperCase() + joined.slice(1);
  }

  function parsePriceRange(rangeText: string): { lower: string; upper: string } | null {
    // Parse formats like "+-10%", "+-20%", "±15%", "10% range", "10%", etc.
    const match = rangeText.match(/(\d+(?:\.\d+)?)%?/);
    if (match) {
      const percentage = parseFloat(match[1]);
      if (isFinite(percentage) && percentage > 0 && percentage <= 100) {
        // Return special format that liquidity service will recognize
        return { lower: `+-${percentage}%`, upper: `+-${percentage}%` };
      }
    }
    return null;
  }


  // Load chats from localStorage and migrate legacy single-thread storage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('seigent_chats');
      if (saved) {
        const parsed = JSON.parse(saved) as Chat[];
        const normalized = parsed.map(c => ({
          ...c,
          messages: (c.messages || []).map(m => ({ ...m, timestamp: new Date(m.timestamp as any) }))
        }));
        setChats(normalized);
        if (normalized.length > 0) setCurrentChatId(normalized[0].id);
      } else {
        // migrate old storage if present
        const legacy = localStorage.getItem('seigent_messages');
        if (legacy) {
          const parsed = JSON.parse(legacy) as any[];
          const restored: Message[] = parsed.map(m => ({ ...m, timestamp: new Date(m.timestamp) }));
          const id = 'chat-' + Date.now();
          const nowIso = new Date().toISOString();
          const title = restored.find(m => m.isOwn)?.text?.slice(0, 40) || 'New Chat';
          const firstChat: Chat = { id, title, messages: restored, createdAt: nowIso, updatedAt: nowIso };
          setChats([firstChat]);
          setCurrentChatId(id);
        } else {
          // create an empty chat
          const id = 'chat-' + Date.now();
          const nowIso = new Date().toISOString();
          setChats([{ id, title: 'New Chat', messages: [], createdAt: nowIso, updatedAt: nowIso }]);
          setCurrentChatId(id);
        }
      }
    } catch {}
  }, []);

  // Sync messages view with current chat
  useEffect(() => {
    const current = chats.find(c => c.id === currentChatId);
    if (current) {
      setMessages(current.messages);
      setIsChatStarted((current.messages?.length || 0) > 0);
    }
  }, [currentChatId]);

  // Persist chats when messages change for current chat
  useEffect(() => {
    if (!currentChatId) return;
    setChats(prev => {
      const firstOwn = messages.find(m => m.isOwn)?.text || '';
      const formattedTitle = firstOwn ? formatTitleFromText(firstOwn) : 'New Chat';
      const nowIso = new Date().toISOString();
      const updated = prev.map(c => c.id === currentChatId ? ({
        ...c,
        title: c.title === 'New Chat' && formattedTitle ? formattedTitle : c.title,
        messages,
        updatedAt: nowIso
      }) : c);
      // persist
      const serializable = updated.map(c => ({
        ...c,
        messages: c.messages.map(m => ({ ...m, timestamp: m.timestamp.toISOString() }))
      }));
      localStorage.setItem('seigent_chats', JSON.stringify(serializable));
      return updated;
    });
  }, [messages, currentChatId]);

  function createNewChat(): string {
    const id = 'chat-' + Date.now();
    const nowIso = new Date().toISOString();
    const newChat: Chat = { id, title: 'New Chat', messages: [], createdAt: nowIso, updatedAt: nowIso };
    setChats(prev => [newChat, ...prev]);
    setCurrentChatId(id);
    setMessages([]);
    setIsChatStarted(false);
    return id;
  }

  function persistChats(next: Chat[]) {
    const serializable = next.map(c => ({
      ...c,
      messages: c.messages.map(m => ({ ...m, timestamp: m.timestamp.toISOString() }))
    }));
    localStorage.setItem('seigent_chats', JSON.stringify(serializable));
  }



  function deleteChat(chatId: string) {
    const updated = chats.filter(c => c.id !== chatId);
    persistChats(updated);
    setChats(updated);
    if (updated.length === 0) {
      setCurrentChatId(null);
      setMessages([]);
      setIsChatStarted(false);
      return;
    }
    const nextId = (currentChatId && updated.some(c => c.id === currentChatId)) ? currentChatId : updated[0].id;
    setCurrentChatId(nextId);
    const cm = updated.find(c => c.id === nextId)?.messages || [];
    setMessages(cm);
    setIsChatStarted(cm.length > 0);
  }

  // moved all config/abi to services/seiConfig and logic to services

  

  const handleConnectWallet = async (): Promise<string | undefined> => {
    try {
      const acc = await wallet.connect();
      return acc;
    } catch (e: any) {
      return undefined;
    }
  };

  // Blockchain flows are delegated to services (swap, staking, liquidity)

  async function handleStakeFlow(amount: string) {
    const account = await handleConnectWallet();
    if (!account || !window.ethereum) return;
    let provider: ethers.BrowserProvider;
    try {
      provider = new ethers.BrowserProvider(window.ethereum as any);
      const net = await ensureSeiNetwork();
      if (!net.ok) {
        const msg: Message = {
          id: (Date.now() + 2).toString(),
          text: `Wrong network${net.chainId ? ` (chainId=${net.chainId})` : ''}. Please switch to Sei (0x531) and try again.`,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, msg]);
        // Clear pending state on network error
        setPendingStake(null);
        setIsLoading(false);
        return;
      }
      const res = await stakeSei(provider, account, amount);
      const confirmation: Message = {
        id: (Date.now() + 2).toString(),
        text: `Stake transaction sent. Tx: ${getExplorerTxUrl(res.txHash)}.`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, confirmation]);
      // Clear pending state on success
      setPendingStake(null);
      setIsLoading(false);
    } catch (err: any) {
      const msgStr: string = String(err?.message || err);
      const code = err?.code;
      const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msgStr);
      const fail: Message = {
        id: (Date.now() + 2).toString(),
        text: userRejected ? 'Transaction cancelled.' : `Failed to send stake: ${msgStr}`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, fail]);
      // Clear pending state on error
      setPendingStake(null);
      setIsLoading(false);
    }
  }

  async function handleUnstakeFlow(amount: string) {
    const account = await handleConnectWallet();
    if (!account || !window.ethereum) return;
    let provider: ethers.BrowserProvider;
    try {
      provider = new ethers.BrowserProvider(window.ethereum as any);
      const net = await ensureSeiNetwork();
      if (!net.ok) {
        const msg: Message = {
          id: (Date.now() + 2).toString(),
          text: `Wrong network${net.chainId ? ` (chainId=${net.chainId})` : ''}. Please switch to Sei (0x531) and try again.`,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, msg]);
        // Clear pending state on network error
        setPendingUnstake(null);
        setIsLoading(false);
        return;
      }
      const res = await unstakeSei(provider, account, amount);
      const confirmation: Message = {
        id: (Date.now() + 2).toString(),
        text: `Unstake transaction sent. Tx: ${getExplorerTxUrl(res.txHash)}.`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, confirmation]);
      // Clear pending state on success
      setPendingUnstake(null);
      setIsLoading(false);
    } catch (err: any) {
      const msgStr: string = String(err?.message || err);
      const code = err?.code;
      const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msgStr);
      const fail: Message = {
        id: (Date.now() + 2).toString(),
        text: userRejected ? 'Transaction cancelled.' : `Failed to send unstake: ${msgStr}`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, fail]);
      // Clear pending state on error
      setPendingUnstake(null);
      setIsLoading(false);
    }
  }

  const handleSendMessage = (overrideText?: string) => {
    const current = (overrideText ?? input).trim();
    if (!current) return;
    
    // If user is trying to send a message and there's a pending operation,
    // allow them to send new messages (they might want to cancel or ask something else)
    if (isLoading && !(pendingLp || pendingStake || pendingUnstake)) return;

    // Start chat if this is the first message
    if (!isChatStarted) {
      setIsChatStarted(true);
    }

    // Ensure a chat exists and capture its id synchronously for this send
    let chatId = currentChatId;
    if (!chatId) {
      chatId = createNewChat();
    }

    const newMessage: Message = {
      id: Date.now().toString(),
      text: current,
      sender: 'You',
      timestamp: new Date(),
      isOwn: true
    };

    // Update chats store immediately (title from first message) and persist
    setChats(prev => {
      const nowIso = new Date().toISOString();
      const next = prev.map(c => {
        if (c.id !== chatId) return c;
        const newTitle = c.title === 'New Chat' ? formatTitleFromText(newMessage.text) : c.title;
        return { ...c, title: newTitle, messages: [...c.messages, newMessage], updatedAt: nowIso };
      });
      // persist
      const serializable = next.map(c => ({ ...c, messages: c.messages.map(m => ({ ...m, timestamp: m.timestamp.toISOString() })) }));
      localStorage.setItem('seigent_chats', JSON.stringify(serializable));
      return next;
    });

    // Reflect in current view and ensure chat is open
    setCurrentChatId(chatId);
    setMessages(prev => [...prev, newMessage]);
    const currentText = current;
    setInput('');
    setIsLoading(true);

            // Immediate confirmations for pending liquidity preview, staking, or unstaking (bypass AI)
        console.log('Checking confirmations:', { pendingLp, pendingStake, pendingUnstake, currentText });
        if ((pendingLp || pendingStake || pendingUnstake) && /^(confirm|ok|okay|yes|y|proceed|go ahead|sure|do it|looks good|lgtm|approve)$/i.test(currentText)) {
      (async () => {
        try {
          // Handle staking confirmation
          if (pendingStake) {
            await confirmPendingStake();
            return;
          }
          
          // Handle unstaking confirmation
          if (pendingUnstake) {
            await confirmPendingUnstake();
            return;
          }
          
          // Handle liquidity confirmation
          if (pendingLp) {
            const account = await handleConnectWallet();
            if (!account || !window.ethereum) {
              const botMessage: Message = {
                id: (Date.now() + 1).toString(),
                text: 'Please connect your MetaMask wallet to proceed with liquidity provision.',
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, botMessage]);
              setPendingLp(null);
              setIsLoading(false);
              return;
            }
            const provider = new ethers.BrowserProvider(window.ethereum as any);
            const result = await addLiquidityMint(provider, {
              tokenASymbol: pendingLp.tokenA,
              tokenBSymbol: pendingLp.tokenB,
              amountAText: pendingLp.amountA,
              amountBText: pendingLp.amountB,
              feeBps: pendingLp.feeBps,
              priceLower: pendingLp.priceLower,
              priceUpper: pendingLp.priceUpper,
              recipient: account
            });
            const successMsg: Message = {
              id: (Date.now() + 1).toString(),
              text: `Liquidity added successfully! Transaction: ${getExplorerTxUrl(result.txHash)}`,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, successMsg]);
          }
        } catch (err: any) {
          const botMessage: Message = {
            id: (Date.now() + 1).toString(),
            text: /user rejected|denied/i.test(String(err?.message || err)) ? 'Transaction cancelled.' : `Failed to add liquidity: ${err?.message || err}`,
            sender: 'Seigent AI',
            timestamp: new Date(),
            isOwn: false
          };
          setMessages(prev => [...prev, botMessage]);
        } finally {
          // Ensure pending states are cleared
          if (pendingLp) setPendingLp(null);
          if (pendingStake) setPendingStake(null);
          if (pendingUnstake) setPendingUnstake(null);
          setIsLoading(false);
        }
      })();
      return;
    }

    if ((pendingLp || pendingStake || pendingUnstake) && /^(cancel|no|stop|abort|decline|reject)$/i.test(currentText)) {
      if (pendingLp) cancelPendingLp();
      if (pendingStake) {
        setPendingStake(null);
        setIsLoading(false);
        const cancelMsg: Message = {
          id: (Date.now() + 1).toString(),
          text: 'Staking cancelled.',
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, cancelMsg]);
      }
      if (pendingUnstake) {
        setPendingUnstake(null);
        setIsLoading(false);
        const cancelMsg: Message = {
          id: (Date.now() + 1).toString(),
          text: 'Unstaking cancelled.',
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, cancelMsg]);
      }
      return;
    }










        // AI router (Groq/OpenRouter): use LLM to understand user intent for free-form text
        (async () => {
      try {
        const history = [
          ...messages.map(m => ({ role: m.isOwn ? 'user' as const : 'assistant' as const, content: m.text })),
          { role: 'user' as const, content: currentText }
        ];
        const ai = await aiChat(history);
        console.log('=== AI RESPONSE DEBUG ===');
        console.log('AI response:', ai);
        console.log('AI intent:', ai.intent);
        console.log('AI args:', ai.args);
        console.log('AI clarify:', ai.clarify);
        console.log('AI question:', ai.question);
        console.log('AI reply:', ai.reply);
        console.log('Current text that was sent to AI:', currentText);
        console.log('=== END AI DEBUG ===');
        
        // Additional debug logging for transfer detection
        if (currentText.toLowerCase().includes('send') && currentText.toLowerCase().includes('to') && currentText.match(/0x[a-fA-F0-9]{40}/)) {
          console.log('=== TRANSFER DETECTION DEBUG ===');
          console.log('Text contains "send" and "to" and address pattern');
          console.log('AI intent should be "transfer" but got:', ai.intent);
          console.log('=== END TRANSFER DEBUG ===');
        }
        
                // Fix AI mistakes: if AI thinks it's a swap but tokenOut is an address, it's actually a transfer
        let correctedAi = { ...ai };
        if (ai.intent === 'swap' && ai.args?.tokenOut && ai.args.tokenOut.startsWith('0x') && ai.args.tokenOut.length === 42) {
          console.log('AI made a mistake: detected swap but tokenOut is an address, correcting to transfer');
          correctedAi = {
            ...ai,
            intent: 'transfer',
            args: {
              amount: ai.args.amount,
              to: ai.args.tokenOut,
              token: ai.args.tokenIn
            }
          };
          console.log('Corrected AI response:', correctedAi);
          console.log('Corrected AI args:', correctedAi.args);
        }
        
        // Fix AI mistakes: if AI doesn't detect transfer intent but text clearly indicates transfer
        if (ai.intent !== 'transfer' && currentText.toLowerCase().includes('send') && currentText.toLowerCase().includes('to') && currentText.match(/0x[a-fA-F0-9]{40}/)) {
          console.log('AI made a mistake: did not detect transfer intent, correcting manually');
          
          // Extract amount and token from the text
          const amountMatch = currentText.match(/(\d+(?:\.\d+)?)\s*(sei|usdc|eth)/i);
          const addressMatch = currentText.match(/0x[a-fA-F0-9]{40}/);
          
          if (amountMatch && addressMatch) {
            const amount = amountMatch[1];
            const token = amountMatch[2].toLowerCase();
            const address = addressMatch[0];
            
            correctedAi = {
              ...ai,
              intent: 'transfer',
              args: {
                amount: amount,
                token: token,
                to: address
              },
              reply: `I can help you send ${amount} ${token.toUpperCase()} to the address ${address}.`,
              clarify: false,
              question: ''
            };
            console.log('Corrected AI response to transfer:', correctedAi);
          }
        }
        
        // Fix AI mistakes: if AI thinks it's smalltalk but user is asking about price, it's actually market_query
        if (ai.intent === 'smalltalk' && currentText.toLowerCase().includes('price') && (currentText.toLowerCase().includes('sei') || currentText.toLowerCase().includes('usdc') || currentText.toLowerCase().includes('eth'))) {
          console.log('AI made a mistake: detected smalltalk but user is asking about price, correcting to market_query');
          correctedAi = {
            ...ai,
            intent: 'market_query',
            args: {
              query: 'price',
              token: currentText.toLowerCase().includes('sei') ? 'sei' : currentText.toLowerCase().includes('usdc') ? 'usdc' : 'eth'
            }
          };
          console.log('Corrected AI response:', correctedAi);
          console.log('Corrected AI args:', correctedAi.args);
        }
        // If LLM detects stake intent and needs clarification
        if (correctedAi.intent === 'stake' && correctedAi.clarify && correctedAi.question) {
          const ask: Message = {
            id: (Date.now() + 1).toString(),
            text: ai.question,
            sender: 'Seigent AI',
            timestamp: new Date(),
            isOwn: false
          };
          setMessages(prev => [...prev, ask]);
          return;
        }
        if (correctedAi.intent === 'stake' && typeof correctedAi.args?.amount === 'string') {
          const amt = correctedAi.args.amount;
                  const preMsg: Message = {
          id: (Date.now() + 1).toString(),
          text: `Preparing to stake ${amt} SEI. Ready to proceed?`,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
          setMessages(prev => [...prev, preMsg]);
          setPendingStake({ amount: amt });
          setIsLoading(false);
          return;
        }
        
        if (correctedAi.intent === 'unstake' && typeof correctedAi.args?.amount === 'string') {
          const amt = correctedAi.args.amount;
                  const preMsg: Message = {
          id: (Date.now() + 1).toString(),
          text: `Preparing to unstake ${amt} SEI. Ready to proceed?`,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
          setMessages(prev => [...prev, preMsg]);
          setPendingUnstake({ amount: amt });
          setIsLoading(false);
          return;
        }
        if (correctedAi.intent === 'swap' && correctedAi.clarify && correctedAi.question) {
          const ask: Message = {
            id: (Date.now() + 1).toString(),
            text: ai.question,
            sender: 'Seigent AI',
            timestamp: new Date(),
            isOwn: false
          };
          setMessages(prev => [...prev, ask]);
          return;
        }
        if (correctedAi.intent === 'swap' && typeof correctedAi.args?.amount === 'string' && correctedAi.args?.tokenIn && correctedAi.args?.tokenOut) {
          // Check if this is actually a transfer request (address as tokenOut)
          if (ai.args.tokenOut.startsWith('0x') && ai.args.tokenOut.length === 42) {
            // This is a transfer request, not a swap
            const transferMsg: Message = {
              id: (Date.now() + 1).toString(),
              text: `I understand you want to send ${ai.args.amount} ${ai.args.tokenIn.toUpperCase()} to address ${ai.args.tokenOut}. This is a transfer request, not a swap. Transfer functionality will be available soon.`,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, transferMsg]);
            setIsLoading(false);
            return;
          }
          
          try {
            await handleSwapFlow(String(ai.args.amount), String(ai.args.tokenIn), String(ai.args.tokenOut));
          } catch (err: any) {
            const code = err?.code;
            const msgStr: string = String(err?.message || '');
            const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msgStr);
            const insufficient = /insufficient token balance|insufficient sei balance/i.test(msgStr);
            const botMessage: Message = {
              id: (Date.now() + 1).toString(),
              text: userRejected
                ? 'Transaction cancelled.'
                : insufficient
                  ? 'You do not have enough balance for this swap.'
                  : 'Swap failed. Please try again or adjust the amount.',
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, botMessage]);
          } finally {
            setIsLoading(false);
          }
          return;
        }
        if (correctedAi.intent === 'add_liquidity' && correctedAi.clarify && correctedAi.question) {
          const ask: Message = {
            id: (Date.now() + 1).toString(),
            text: ai.question,
            sender: 'Seigent AI',
            timestamp: new Date(),
            isOwn: false
          };
          setMessages(prev => [...prev, ask]);
          return;
        }
        // Fallback: if tokens and at least one amount are present, fill defaults for fee/range and show preview
        console.log('Checking add_liquidity intent:', { intent: correctedAi.intent, args: correctedAi.args });
        console.log('Checking transfer intent:', { intent: correctedAi.intent, args: correctedAi.args });
        if (correctedAi.intent === 'transfer' && correctedAi.args?.amount && correctedAi.args?.to) {
          console.log('Transfer intent detected:', { intent: correctedAi.intent, args: correctedAi.args });
          try {
            const account = await handleConnectWallet();
            if (!account || !window.ethereum) {
              const botMessage: Message = {
                id: (Date.now() + 1).toString(),
                text: 'Please connect your MetaMask wallet to proceed with the transfer.',
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, botMessage]);
              setIsLoading(false);
              return;
            }
            
            const provider = new ethers.BrowserProvider(window.ethereum as any);
            const net = await ensureSeiNetwork();
            if (!net.ok) {
              const msg: Message = {
                id: (Date.now() + 2).toString(),
                text: `Wrong network${net.chainId ? ` (chainId=${net.chainId})` : ''}. Please switch to Sei (0x531) and try again.`,
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, msg]);
              setIsLoading(false);
              return;
            }
            
            // Show message to confirm in MetaMask
            const confirmMsg: Message = {
              id: (Date.now() + 2).toString(),
              text: `Please confirm the transfer of ${correctedAi.args.amount} ${correctedAi.args.token.toUpperCase()} to address ${correctedAi.args.to} in MetaMask`,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, confirmMsg]);
            
            // Execute the transfer using the existing sendToken function
            try {
              const res = await sendToken(provider, account, correctedAi.args.amount, correctedAi.args.token, correctedAi.args.to);
              const successMsg: Message = {
                id: (Date.now() + 2).toString(),
                text: `Transfer sent successfully! Transaction hash: ${res.txHash}`,
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, successMsg]);
            } catch (err: any) {
              const code = err?.code;
              const msgStr = String(err?.message || err || '').toLowerCase();
              const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/.test(msgStr);
              const errorMsg: Message = {
                id: (Date.now() + 2).toString(),
                text: userRejected 
                  ? 'Transaction was cancelled in MetaMask.' 
                  : `Transfer failed: ${err?.message || err}`,
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, errorMsg]);
            } finally {
              setIsLoading(false);
            }
            return;
          } catch (err: any) {
            const botMessage: Message = {
              id: (Date.now() + 1).toString(),
              text: `Failed to process transfer: ${err?.message || err}`,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, botMessage]);
            setIsLoading(false);
            return;
          }
        }
        
        if (correctedAi.intent === 'add_liquidity' && correctedAi.args?.tokenA && correctedAi.args?.tokenB && (correctedAi.args?.amountA || correctedAi.args?.amountB)) {
          try {
            const account = await handleConnectWallet();
            if (!account) {
              const botMessage: Message = {
                id: (Date.now() + 1).toString(),
                text: 'Please connect your MetaMask wallet to proceed with liquidity provision.',
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, botMessage]);
              setIsLoading(false);
              return;
            }
            
            const provider = new ethers.BrowserProvider(window.ethereum as any);
            // Use provided or default fee/range
            const feeBpsDefaulted = Number(correctedAi.args.feeBps ?? 3000);
            
            // Check if user specified a percentage range (e.g., "+-10%")
            let priceLowerDefaulted = '';
            let priceUpperDefaulted = '';
            
            console.log('Checking price range:', { priceLower: correctedAi.args.priceLower, parseResult: correctedAi.args.priceLower ? parsePriceRange(correctedAi.args.priceLower) : null });
            
            // If user specified a percentage range, use it
            if (correctedAi.args.priceLower && parsePriceRange(correctedAi.args.priceLower)) {
              const range = parsePriceRange(correctedAi.args.priceLower);
              if (range) {
                priceLowerDefaulted = range.lower;
                priceUpperDefaulted = range.upper;
                console.log('Price range parsed:', { lower: priceLowerDefaulted, upper: priceUpperDefaulted });
              }
            }
            // Show preview first
            const preview = await previewAddLiquidity(provider, {
              tokenASymbol: String(correctedAi.args.tokenA),
              tokenBSymbol: String(correctedAi.args.tokenB),
              amountAText: correctedAi.args.amountA ? String(correctedAi.args.amountA) : '',
              amountBText: correctedAi.args.amountB ? String(correctedAi.args.amountB) : '',
              feeBps: feeBpsDefaulted,
              priceLower: priceLowerDefaulted,
              priceUpper: priceUpperDefaulted
            });
            
            // Check if user needs to specify price range
            if (preview.priceLower === 'ASK_RANGE' && preview.priceUpper === 'ASK_RANGE') {
              const askRangeMsg: Message = {
                id: (Date.now() + 1).toString(),
                text: `What price range would you like for ${preview.tokenASymbol.toUpperCase()}/${preview.tokenBSymbol.toUpperCase()}? You can specify it as a percentage of current price (e.g., "10%" for ±10%, "5%" for ±5%, etc.)`,
                sender: 'Seigent AI',
                timestamp: new Date(),
                isOwn: false
              };
              setMessages(prev => [...prev, askRangeMsg]);
              setIsLoading(false);
              return;
            }
            const pendingLpData = {
              tokenA: preview.tokenASymbol,
              tokenB: preview.tokenBSymbol,
              amountA: preview.resolvedAmountAText,
              amountB: preview.resolvedAmountBText,
              feeBps: preview.feeBps,
              priceLower: preview.priceLower,
              priceUpper: preview.priceUpper
            };
            console.log('Setting pendingLp:', pendingLpData);
            setPendingLp(pendingLpData);
            const symA = preview.tokenASymbol.toUpperCase();
            const symB = preview.tokenBSymbol.toUpperCase();
            const feePctStr = `${(preview.feeBps/10000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}%`;
            const confirmMsg: Message = {
              id: (Date.now() + 1).toString(),
              text: `Preview:

Pool: ${symA}/${symB}

Amount A: ${preview.resolvedAmountAText} ${symA}
Amount B: ${preview.resolvedAmountBText} ${symB}

Fee: ${feePctStr}
Range: ${preview.priceLower} - ${preview.priceUpper}

${preview.poolFound ? 'Current price detected from existing pool.' : 'Note: pool not found; both amounts may be required.'}

Type "Confirm" to proceed or anything else to cancel.`,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, confirmMsg]);
            setIsLoading(false);
            return;
          } catch (err: any) {
            const botMessage: Message = {
              id: (Date.now() + 1).toString(),
              text: `Failed to prepare liquidity preview: ${err?.message || err}`,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, botMessage]);
            setIsLoading(false);
            return;
          }
        }

        if (ai.intent === 'market_query') {
          console.log('DEBUG: market_query intent detected', ai);
          
          try {
            let provider = null;
            
            // Try to use connected wallet provider if available
            if (window.ethereum && wallet.isConnected) {
              try {
                provider = new ethers.BrowserProvider(window.ethereum as any);
              } catch (error: any) {
                console.log('Failed to create wallet provider, using public RPC');
              }
            }
            
            // Handle market query using the new service
            const response = await handleMarketQuery(correctedAi.args as any, provider || undefined);
            
            const marketMessage: Message = {
              id: (Date.now() + 1).toString(),
              text: response,
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
            };
            setMessages(prev => [...prev, marketMessage]);
          } catch (error: any) {
            const errorMessage: Message = {
              id: (Date.now() + 1).toString(),
              text: 'Error fetching market information. Please try again later.',
              sender: 'Seigent AI',
              timestamp: new Date(),
              isOwn: false
          };
            setMessages(prev => [...prev, errorMessage]);
          }
          return;
        }
        // default smalltalk
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: ai.reply || 'Here is the information you requested.',
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, botMessage]);
      } catch (e: any) {
        const msg = String(e?.message || '');
        const human = /402|credits|OpenRouter|insufficient/i.test(msg)
          ? 'AI is temporarily unavailable (insufficient credits). Please try again shortly.'
          : 'AI is temporarily unavailable.';
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: human,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, botMessage]);
      } finally {
        setIsLoading(false);
      }
    })();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };



  // intent detection moved to lib/intent

  async function handleSwapFlow(amountStr: string, tokenInSymRaw: string, tokenOutSymRaw: string) {
    const account = await handleConnectWallet();
    if (!account || !window.ethereum) return;
    let provider: ethers.BrowserProvider | null = null;
    try {
      provider = new ethers.BrowserProvider(window.ethereum as any);
      // Ensure Sei network (0x531)
      const net = await ensureSeiNetwork();
      if (!net.ok) {
        const msg: Message = {
          id: (Date.now() + 2).toString(),
          text: `Wrong network${net.chainId ? ` (chainId=${net.chainId})` : ''}. Please switch to Sei (0x531) and try again.`,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, msg]);
        return;
      }
      
      // Show message to confirm in MetaMask
      const confirmMsg: Message = {
        id: (Date.now() + 2).toString(),
        text: `Please confirm the swap of ${amountStr} ${tokenInSymRaw.toUpperCase()} to ${tokenOutSymRaw.toUpperCase()} in MetaMask`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, confirmMsg]);
      
      const result = await executeSwap(provider, account, amountStr, tokenInSymRaw, tokenOutSymRaw);
      const sentMsg: Message = {
        id: (Date.now() + 3).toString(),
        text: `Swap sent. Tx: ${getExplorerTxUrl(result.txHash)}${result.blockNumber ? ` (block ${result.blockNumber})` : ''}.`,
        sender: 'Seigent AI',
        timestamp: new Date(),
        isOwn: false
      };
      setMessages(prev => [...prev, sentMsg]);
    } catch (err: any) {
      const msgStr: string = String(err?.message || '');
      const code = err?.code;
      const userRejected = code === 4001 || code === 'ACTION_REJECTED' || /user rejected|denied/i.test(msgStr);
      const insufficient = /insufficient token balance|insufficient sei balance/i.test(msgStr);
      if (userRejected) {
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: 'Transaction cancelled.',
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, botMessage]);
      } else if (insufficient) {
        const symbol = String(tokenInSymRaw).toUpperCase();
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: `You do not have enough ${symbol} to complete this swap. Please reduce the amount or add more funds.`,
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, botMessage]);
      } else {
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: 'Swap failed. Please try again later or adjust the amount.',
          sender: 'Seigent AI',
          timestamp: new Date(),
          isOwn: false
        };
        setMessages(prev => [...prev, botMessage]);
      }
    }
  }

  // Legacy staking flow replaced by handleStakeFlow using services

  const sidebarItems = [
    { icon: MessageSquare, label: 'Chats', active: true },
    // { icon: TrendingUp, label: 'Trading' },
    // { icon: BarChart3, label: 'Market' },
    // { icon: Users, label: 'Social' },
    // { icon: Coins, label: 'Liquidity' },
    // { icon: TrendingUp, label: 'Staking' },
    // { icon: BookOpen, label: 'Knowledge' },
    // { icon: Coins, label: 'Token' },
    // { icon: Wallet, label: 'Wallet' },
  ];

  

  return (
      <div className="app light-theme">
      {/* Sidebar */}
      <div className="sidebar">
        {/* Header */}
        <div className="sidebar-header">
          <h1 className="sidebar-title">Seigent</h1>
          <img src="/logo.png" alt="Seigent Logo" className="logo-image" />
        </div>
        
        {/* Navigation */}
        <div className="sidebar-content">
          {sidebarItems.map((item, index) => (
            <div key={index} className={`sidebar-item ${item.active ? 'active' : ''}`}>
              <item.icon className="sidebar-icon" />
              <span className="sidebar-label">{item.label}</span>
            </div>
          ))}
          <button className="new-chat-button" onClick={createNewChat}>
            <span className="new-chat-plus">+</span>
            <span>New Chat</span>
          </button>
          <div className="chat-list">
            {chats.map(c => (
              <div
                key={c.id}
                className={`chat-list-item ${c.id === currentChatId ? 'active' : ''}`}
                onClick={() => setCurrentChatId(c.id)}
              >
                <span className="chat-list-title">{c.title || 'New Chat'}</span>
                <span className="chat-list-time">{new Date(c.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <button className="chat-list-delete" onClick={(e) => { e.stopPropagation(); deleteChat(c.id); }} aria-label="Delete chat">×</button>
              </div>
            ))}
          </div>
        </div>
        
        {/* Footer */}
            <div className="sidebar-footer">
          <WalletConnectButton
            isConnected={wallet.isConnected}
            address={wallet.address}
            onConnect={async () => { await handleConnectWallet(); }}
          />
          <a className="sidebar-footer-link" href="https://x.com/seigentxyz" target="_blank" rel="noreferrer">
            <img src="/x.png" alt="X" className="sidebar-footer-icon" />
            <span>Follow Twitter</span>
          </a>
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="chat-container">
        {!isChatStarted ? (
          /* Welcome Screen */
          <div className="welcome-screen">
            <div className="welcome-content">
              <div className="welcome-header">
                <div className="welcome-logo">
                  <img src="/logo.png" alt="Seigent Logo" className="welcome-logo-image" />
                </div>
                <h1 className="welcome-title">Welcome to Seigent!</h1>
                <p className="welcome-subtitle">
                  Your intelligent AI assistants for everything you need on the Sei blockchain.                </p>
              </div>

              

              <div className="welcome-chat-input">
                <div className="input-wrapper">
                  <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Ask Seigent anything..."
                    className="message-input"
                    rows={1}
                    disabled={isLoading}
                  />
                  <button
                    onClick={() => handleSendMessage()}
                    disabled={!input.trim() || isLoading}
                    className="send-button"
                  >
                    <svg className="send-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="m22 2-7 20-4-9-9-4 20-7z" />
                    </svg>
                  </button>
                </div>
                <p className="input-hint">
                  Press Enter to send, Shift+Enter for new line
                </p>
                <div className="info-grid">
                  <div className="info-card" onClick={() => handleSendMessage('I want to swap')}>
                    <div className="info-header">
                      <ArrowLeftRight className="info-icon" />
                      <h4 className="info-title">Trade</h4>
                    </div>
                    <p className="info-description">Swap on Sailor.</p>
                  </div>
                  <div className="info-card" onClick={() => handleSendMessage('I want to stake Sei')}>
                    <div className="info-header">
                      <Shield className="info-icon" />
                      <h4 className="info-title">Stake</h4>
                    </div>
                    <p className="info-description">Stake native Sei.</p>
                  </div>
                  <div className="info-card" onClick={() => handleSendMessage('I want to provide liquidity to a pool')}>
                    <div className="info-header">
                      <Banknote className="info-icon" />
                      <h4 className="info-title">Earn</h4>
                    </div>
                    <p className="info-description">Provide liquidity.</p>
                  </div>
                  <div className="info-card" onClick={() => handleSendMessage('Tell me about Sei')}>
                    <div className="info-header">
                      <Search className="info-icon" />
                      <h4 className="info-title">Research</h4>
                    </div>
                    <p className="info-description">About Sei ecosystem.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Chat Interface */
          <>
            {/* Chat Header */}
            <div className="chat-header">
              <h2 className="chat-title">Chat</h2>
            </div>

            {/* Messages */}
            <ChatMessages messages={messages} isLoading={isLoading} />

            {/* Input */}
            <div className="input-container">
              <ChatInput
                onSendMessage={(msg) => {
                  handleSendMessage(msg);
                }}
                disabled={isLoading}
                                 placeholder="Ask Seigent anything..."
              />
            </div>
          </>
        )}
      </div>
      </div>
  );
}

export default App;
