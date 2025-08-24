// Centralized Sei EVM configuration, addresses and ABIs

export const SEI_CHAIN_ID_DEC = 1329;
export const SEI_CHAIN_ID_HEX = '0x531';

export const SEI_RPC_URL = process.env.REACT_APP_SEI_RPC_URL || 'https://evm-rpc.sei-apis.com';
export const SEI_EXPLORER_BASE = process.env.REACT_APP_SEI_EXPLORER_BASE || 'https://seitrace.com';

// Contracts & precompiles
export const STAKE_CONTRACT_ADDRESS = (process.env.REACT_APP_STAKE_CONTRACT_ADDRESS || '0x0000000000000000000000000000000000000000').toLowerCase();
export const SEI_STAKING_PRECOMPILE = (process.env.REACT_APP_SEI_STAKING_PRECOMPILE || '0x0000000000000000000000000000000000001005').toLowerCase();
export const DEFAULT_VALIDATOR = process.env.REACT_APP_DEFAULT_VALIDATOR || 'seivaloper1y82m5y3wevjneamzg0pmx87dzanyxzht0kepvn';

// Sailor Finance (Uniswap V3-like)
export const SAILOR_SWAP_ROUTER = (process.env.REACT_APP_SAILOR_SWAP_ROUTER || '0xd1EFe48B71Acd98Db16FcB9E7152B086647Ef544').toLowerCase();
export const SAILOR_QUOTER_V2 = (process.env.REACT_APP_SAILOR_QUOTER_V2 || '0xE40703878aC5d3F76eAc66f8688A8F5652Af85b1').toLowerCase();
export const SAILOR_FACTORY = (process.env.REACT_APP_SAILOR_FACTORY || '0x0000000000000000000000000000000000000000').toLowerCase();
export const SAILOR_POSITION_MANAGER = (process.env.REACT_APP_SAILOR_POSITION_MANAGER || '0x0000000000000000000000000000000000000000').toLowerCase();

export const DEFAULT_POOL_FEES: number[] = [100, 500, 3000, 10000];
export const DEFAULT_LP_FEES: number[] = DEFAULT_POOL_FEES;

// Token addresses by symbol (lowercased keys). Should be moved to a token list soon
export const TOKEN_ADDRESSES: Record<string, string> = {
  // Native SEI coin is represented directly (no wrapped token)
  sei: '0x0000000000000000000000000000000000000000',
  usdc: '0xe15fc38f6d8c56af07bbcbe3baf5708a2bf42392'
};

export function getExplorerTxUrl(txHash: string): string {
  return `${SEI_EXPLORER_BASE}/tx/${txHash}`;
}

export function getExplorerAddressUrl(address: string): string {
  return `${SEI_EXPLORER_BASE}/address/${address}`;
}

export const LIQUID_STAKING_ABI = [
  'function stake() payable',
  'function unstake(uint256 shareAmount)'
];

export const STAKING_PRECOMPILE_ABI = [
  'function delegate(string validator) payable returns (bool)',
  'function undelegate(string validator, uint256 amount) returns (bool)'
];

export const SWAP_ROUTER_ABI = [
  'function WETH9() view returns (address)',
  'function factory() view returns (address)',
  'function exactInput((bytes path,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum) params) payable returns (uint256 amountOut)',
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
  'function exactOutput((bytes path,address recipient,uint256 deadline,uint256 amountOut,uint256 amountInMaximum) params) payable returns (uint256 amountIn)',
  'function exactOutputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountOut,uint256 amountInMaximum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountIn)',
  'function refundETH() payable',
  'function unwrapWETH9(uint256 amountMinimum,address recipient) payable'
];

export const QUOTER_V2_ABI = [
  'function WETH9() view returns (address)',
  'function factory() view returns (address)',
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)'
];

export const ERC20_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function decimals() view returns (uint8)'
];

export const POOL_ABI = [
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function fee() view returns (uint24)',
  'function tickSpacing() view returns (int24)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)'
];

export const FACTORY_ABI = [
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)'
];

// Minimal NonfungiblePositionManager ABI for LP flows
export const POSITION_MANAGER_ABI = [
  'function factory() view returns (address)',
  'function WETH9() view returns (address)',
  'function mint((address token0,address token1,uint24 fee,int24 tickLower,int24 tickUpper,uint256 amount0Desired,uint256 amount1Desired,uint256 amount0Min,uint256 amount1Min,address recipient,uint256 deadline)) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId,uint256 amount0Desired,uint256 amount1Desired,uint256 amount0Min,uint256 amount1Min,uint256 deadline)) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId,uint128 liquidity,uint256 amount0Min,uint256 amount1Min,uint256 deadline)) returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId,address recipient,uint128 amount0Max,uint128 amount1Max)) returns (uint256 amount0, uint256 amount1)',
  'function burn(uint256 tokenId)'
];


