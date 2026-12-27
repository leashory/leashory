// A copy of Robinhood Chain on this computer, for rehearsals: real USDG and real state, fake ETH, nothing leaves this machine.
// Limits are the strict ones here: contract size 24,576 bytes and 32M gas for a block. Started by scripts/rehearse.js.
require('@nomicfoundation/hardhat-toolbox');
const base = {
    version: '0.8.28',
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'shanghai' },
  },
  node = process.env.FORK_NODE;
module.exports = {
  solidity: base,
  networks: {
    hardhat: node
      ? {
          chainId: 4663,
          hardfork: 'cancun',
          blockGasLimit: 32_000_000,
          initialBaseFeePerGas: 20_000_000,
          chains: { 4663: { hardforkHistory: { cancun: 0 } } },
          forking: {
            url: 'https://rpc.mainnet.chain.robinhood.com',
            blockNumber: Number(process.env.FORK_BLOCK),
          },
        }
      : {},
    fork: {
      url: 'http://127.0.0.1:8559',
      chainId: 4663,
      accounts: process.env.FORK_KEY ? [process.env.FORK_KEY] : [],
      timeout: 120000,
    },
  },
};
