// The practice chain for trying the app with a real wallet (scripts/practice.js). Its own chain id, so a wallet can't mix it up with another
// network, a block every few seconds like a real chain, and the strict limits of Robinhood Chain. Nothing on it has any value.
require('@nomicfoundation/hardhat-toolbox');
module.exports = {
  solidity: {
    version: '0.8.28',
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'shanghai' },
  },
  networks: {
    hardhat: {
      chainId: 46639999,
      hardfork: 'cancun',
      blockGasLimit: 32_000_000,
      initialBaseFeePerGas: 20_000_000,
      mining: { auto: true, interval: 5000 },
    },
    practice: { url: 'http://127.0.0.1:8560', chainId: 46639999, timeout: 120000 },
  },
};
