import { ethers } from 'ethers';
import { POOL_ABI, ERC20_ABI } from './seiConfig';

// Known pool addresses for price queries
const SEI_USDC_POOL = '0x038aac60e1d17ce2229812eca8ee7800214baffc';

export interface MarketQuery {
  query: 'price' | 'volume' | 'address' | 'info';
  token: string;
}

export interface PriceData {
  price: number;
  token: string;
  quote: string;
  source: string;
  timestamp: number;
}

export interface MarketInfo {
  token: string;
  price?: number;
  volume24h?: number;
  address?: string;
  description?: string;
}

/**
 * Format price to remove scientific notation and unnecessary trailing zeros
 * @param price - Raw price number
 * @param maxDecimals - Maximum number of decimal places (default: 6)
 * @returns Formatted price string
 */
function formatPrice(price: number, maxDecimals: number = 6): string {
  // Handle very small numbers
  if (price < 0.000001) {
    return price.toExponential(6);
  }
  
  // Convert to fixed string first
  const fixedPrice = price.toFixed(maxDecimals);
  
  // Remove trailing zeros after decimal point
  const trimmedPrice = fixedPrice.replace(/\.?0+$/, '');
  
  // If we removed the decimal point entirely, add it back for consistency
  if (!trimmedPrice.includes('.')) {
    return trimmedPrice + '.0';
  }
  
  return trimmedPrice;
}

/**
 * Get real-time SEI price from the SEI/USDC pool on Sailor Finance
 * @param provider - Optional ethers provider (uses public RPC if not provided)
 * @returns Price data or null if failed
 */
export async function getSeiPrice(provider?: ethers.Provider): Promise<PriceData | null> {
  try {
    let workingProvider = provider;
    
    // If no provider provided, create a public one
    if (!workingProvider) {
      try {
        workingProvider = new ethers.JsonRpcProvider('https://evm-rpc.sei-apis.com');
      } catch (error) {
        return null;
      }
    }
    
          try {
        const pool = new ethers.Contract(SEI_USDC_POOL, POOL_ABI, workingProvider);
        
        // Get pool info for proper price calculation
        const token0 = await pool.token0();
        const token1 = await pool.token1();
      
      // Get decimals for both tokens with fallbacks
      const erc20 = (addr: string) => new ethers.Contract(addr, ERC20_ABI, workingProvider);
      let decimals0: number;
      let decimals1: number;
      
      try {
        const decimals0Raw = await erc20(token0).decimals();
        if (decimals0Raw === undefined || decimals0Raw === null) {
          decimals0 = 18; // Default for most tokens
        } else {
          decimals0 = Number(decimals0Raw); // Ensure it's a number
        }
      } catch (error) {
        decimals0 = 18;
      }
      
      try {
        const decimals1Raw = await erc20(token1).decimals();
        if (decimals1Raw === undefined || decimals1Raw === null) {
          decimals1 = 6; // Default for USDC
        } else {
          decimals1 = Number(decimals1Raw); // Ensure it's a number
        }
      } catch (error) {
        decimals1 = 6;
      }
      
      // Get price from slot0
      const slot0 = await pool.slot0();
      const sqrtPriceX96 = BigInt(slot0[0]);
      console.log('getSeiPrice: sqrtPriceX96:', sqrtPriceX96.toString());
      
      // Check if sqrtPriceX96 is valid
      if (sqrtPriceX96 === 0n) {
        return null;
      }
      
      // Calculate price using proper BigInt arithmetic for sqrtPriceX96
      // sqrtPriceX96 represents sqrt(price) * 2^96
      // To get price: (sqrtPriceX96 / 2^96)^2
      
      // Use a more precise calculation method
      // For very large numbers, we'll use a different approach
      const sqrtPriceFloat = Number(sqrtPriceX96) / (2 ** 96);
      const actualPrice = sqrtPriceFloat * sqrtPriceFloat;
      
      // For SEI/USDC pool, we need to determine the correct price direction
      let seiPrice: number;
      if (token0.toLowerCase() === '0x0000000000000000000000000000000000000000') {
        // SEI is token0, price represents 1 SEI = X USDC
        seiPrice = actualPrice;
      } else {
        // SEI is token1, price represents 1 USDC = X SEI, so invert
        seiPrice = 1 / actualPrice;
      }
      
      // Check if price is valid
      if (seiPrice > 0 && isFinite(seiPrice)) {
        // Convert very small numbers to readable format (e.g., 3.138971e-13 -> 0.313)
        let formattedPriceString: string;
        if (seiPrice < 0.000001) {
          // For very small numbers, we want to show price in a readable USD format
          // If seiPrice is 3.168250e-13, we want to show 0.313
          // So we multiply by 10^12 to get 0.316825
          const readablePrice = seiPrice * 1e12;
          
          formattedPriceString = readablePrice.toFixed(6);
        } else if (seiPrice < 1) {
          formattedPriceString = seiPrice.toFixed(6);
        } else {
          formattedPriceString = seiPrice.toFixed(2);
        }
        
        return {
          price: seiPrice,
          token: 'SEI',
          quote: 'USDC',
          source: 'Sailor Finance Pool',
          timestamp: Date.now()
        };
      } else {
        return null;
      }
    } catch (error) {
      return null;
    }
    
    return null;
  } catch (error) {
    return null;
  }
}

/**
 * Get real-time token price from a specific pool
 * @param poolAddress - Pool contract address
 * @param provider - Optional ethers provider (uses public RPC if not provided)
 * @returns Price data or null if failed
 */
export async function getTokenPriceFromPool(
  poolAddress: string, 
  provider?: ethers.Provider
): Promise<PriceData | null> {
  try {
    let workingProvider = provider;
    
    // If no provider provided, create a public one
    if (!workingProvider) {
      try {
        workingProvider = new ethers.JsonRpcProvider('https://evm-rpc.sei-apis.com');
      } catch (error) {
        console.error('Failed to create public provider:', error);
        return null;
      }
    }
    
    const pool = new ethers.Contract(poolAddress, POOL_ABI, workingProvider);
    
    // Get pool info
    const token0 = await pool.token0();
    const token1 = await pool.token1();
    
    // Get decimals for both tokens with fallbacks
    const erc20 = (addr: string) => new ethers.Contract(addr, ERC20_ABI, workingProvider);
    let decimals0: number;
    let decimals1: number;
    
    try {
      const decimals0Raw = await erc20(token0).decimals();
      if (decimals0Raw === undefined || decimals0Raw === null) {
        decimals0 = 18; // Default for most tokens
      } else {
        decimals0 = Number(decimals0Raw); // Ensure it's a number
      }
    } catch (error) {
      decimals0 = 18;
    }
    
    try {
      const decimals1Raw = await erc20(token1).decimals();
      if (decimals1Raw === undefined || decimals1Raw === null) {
        decimals1 = 6; // Default for USDC
      } else {
        decimals1 = Number(decimals1Raw); // Ensure it's a number
      }
    } catch (error) {
      decimals1 = 6;
    }
    
    // Get price from slot0
    const slot0 = await pool.slot0();
    const sqrtPriceX96 = BigInt(slot0[0]);
    
    // Check if sqrtPriceX96 is valid
    if (sqrtPriceX96 === 0n) {
      return null;
    }
    
    // Calculate price using proper BigInt arithmetic for sqrtPriceX96
    // sqrtPriceX96 represents sqrt(price) * 2^96
    // To get price: (sqrtPriceX96 / 2^96)^2
    
    // Use a more precise calculation method
    // For very large numbers, we'll use a different approach
    const sqrtPriceFloat = Number(sqrtPriceX96) / (2 ** 96);
    const actualPrice = sqrtPriceFloat * sqrtPriceFloat;
    
    // Normalize price with decimals
    const decimalsDiff = decimals0 - decimals1;
    
    // Ensure decimalsDiff is a number
    if (typeof decimalsDiff !== 'number' || !isFinite(decimalsDiff)) {
      decimals0 = 18;
      decimals1 = 6;
    }
    
    let normalizedPrice: number;
    
    if (decimalsDiff === 0) {
      // Same decimals, no scaling needed
      normalizedPrice = actualPrice;
    } else {
      const absDecimalsDiff = Math.abs(decimalsDiff);
      const scale = 10n ** BigInt(absDecimalsDiff);
      
      if (decimalsDiff > 0) {
        normalizedPrice = actualPrice * Number(scale);
      } else {
        normalizedPrice = actualPrice / Number(scale);
      }
    }
    
    // Check if normalizedPrice is valid
    if (!isFinite(normalizedPrice) || normalizedPrice <= 0) {
      return null;
    }
    
    // Determine which token price we're getting
    // For token0/token1 pair, price represents 1 token0 = X token1
    const price = normalizedPrice;
    
    if (price > 0 && isFinite(price)) {
      return {
        price,
        token: token0,
        quote: token1,
        source: 'Pool Contract',
        timestamp: Date.now()
      };
    }
    
    return null;
  } catch (error) {
    console.error('Error getting token price from pool:', error);
    return null;
  }
}

/**
 * Get market information for a specific token
 * @param token - Token symbol (e.g., 'sei', 'usdc')
 * @param provider - Optional ethers provider
 * @returns Market information
 */
export async function getMarketInfo(token: string, provider?: ethers.Provider): Promise<MarketInfo> {
  const lowerToken = token.toLowerCase();
  
  // Handle SEI token specifically
  if (lowerToken === 'sei') {
    const priceData = await getSeiPrice(provider);
    return {
      token: 'SEI',
      price: priceData?.price,
      description: 'Native token of the Sei blockchain',
      address: '0x0000000000000000000000000000000000000000' // Native token
    };
  }
  
  // Handle USDC token
  if (lowerToken === 'usdc') {
    return {
      token: 'USDC',
      price: 1.00, // Stablecoin
      description: 'USD Coin - stablecoin pegged to USD',
      address: '0xe15fc38f6d8c56af07bbcbe3baf5708a2bf42392'
    };
  }
  
  // Try to get price from known pools for other tokens
  // You can add more pools as needed
  const knownPools: Record<string, string> = {
    // Add more pools as needed
    // 'weth': '0x...', // WETH/USDC pool
  };
  
  if (knownPools[lowerToken]) {
    const priceData = await getTokenPriceFromPool(knownPools[lowerToken], provider);
    if (priceData) {
      return {
        token: priceData.token,
        price: priceData.price,
        description: `Price from ${priceData.source}`,
        address: priceData.token
      };
    }
  }
  
  // Default response for unknown tokens
  return {
    token: token.toUpperCase(),
    description: 'Token information not available. Check price aggregators like CoinGecko or CoinMarketCap.'
  };
}

/**
 * Handle market query intent from AI
 * @param query - Market query object
 * @param provider - Optional ethers provider
 * @returns Formatted response message
 */
export async function handleMarketQuery(query: MarketQuery, provider?: ethers.Provider): Promise<string> {
  try {
    if (query.query === 'price') {
      if (query.token === 'sei') {
        const priceData = await getSeiPrice(provider);
        if (priceData) {
          // Convert very small numbers to readable format (e.g., 3.138971e-13 -> 0.313)
          let formattedPrice: string;
          if (priceData.price < 0.000001) {
            // For very small numbers, we want to show price in a readable USD format
            // If price is 3.168250e-13, we want to show 0.313
            // So we multiply by 10^12 to get 0.316825
            const readablePrice = priceData.price * 1e12;
            
            formattedPrice = readablePrice.toFixed(6);
          } else {
            formattedPrice = formatPrice(priceData.price);
          }
          
          return `Current SEI price: $${formattedPrice} USD\n\nThis price is fetched directly from the SEI/USDC pool on Sailor Finance.`;
        } else {
          return 'Unable to fetch current SEI price from the pool. Please try again later.';
        }
      } else {
        const marketInfo = await getMarketInfo(query.token, provider);
        if (marketInfo.price) {
          // Format price to remove scientific notation and show proper decimals
          const formattedPrice = formatPrice(marketInfo.price);
          return `Current ${marketInfo.token} price: $${formattedPrice} USD`;
        } else {
          return marketInfo.description || `Price information for ${marketInfo.token} is not available.`;
        }
      }
    }
    
    if (query.query === 'info') {
      const marketInfo = await getMarketInfo(query.token, provider);
      return marketInfo.description || `Information for ${marketInfo.token} is not available.`;
    }
    
    if (query.query === 'address') {
      const marketInfo = await getMarketInfo(query.token, provider);
      if (marketInfo.address) {
        return `${marketInfo.token} contract address: ${marketInfo.address}`;
      } else {
        return `Contract address for ${marketInfo.token} is not available.`;
      }
    }
    
    return 'Market query not supported. Please ask about price, info, or address.';
  } catch (error) {
    return 'Error fetching market information. Please try again later.';
  }
}
