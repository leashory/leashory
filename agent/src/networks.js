// `factory` and `block` stay null until the contracts are on the chain. Nothing here can pay before that.
export const NETWORKS = {
  mainnet: {
    chainId: 4663,
    name: 'Robinhood Chain',
    rpc: ['https://rpc.mainnet.chain.robinhood.com', 'https://robinhood-rpc.publicnode.com'],
    explorer: 'https://robinhoodchain.blockscout.com',
    factory: '0x484b68261B1D392E73EAF9fC3B928B0490eAbD15',
    block: 147526527,
  },
};
