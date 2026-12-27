require('@nomicfoundation/hardhat-toolbox');
const fs = require('fs');
const path = require('path');
// Tiny .env loader (no extra dependency). Never commit .env.
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const accounts = process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [];
module.exports = {
  solidity: {
    version: '0.8.28',
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'shanghai' },
  },
  networks: {
    testnet: {
      url: process.env.TESTNET_RPC_URL || 'https://rpc.testnet.chain.robinhood.com',
      chainId: 46630,
      accounts,
    },
    mainnet: {
      url: process.env.MAINNET_RPC_URL || 'https://rpc.mainnet.chain.robinhood.com',
      chainId: 4663,
      accounts,
    },
    localhost: { url: 'http://127.0.0.1:8555', chainId: 31337 },
    hardhat: {
      hardfork: 'cancun',
      blockGasLimit: 500_000_000,
      gas: 400_000_000,
      allowUnlimitedContractSize: true,
    },
  },
  mocha: {
    timeout: 900000,
    ...(process.env.TEST_JSON
      ? { reporter: 'json', reporterOptions: { output: process.env.TEST_JSON } }
      : {}),
  },
  etherscan: {
    apiKey: { testnet: 'blockscout', mainnet: 'blockscout' },
    customChains: [
      {
        network: 'testnet',
        chainId: 46630,
        urls: {
          apiURL: 'https://explorer.testnet.chain.robinhood.com/api',
          browserURL: 'https://explorer.testnet.chain.robinhood.com',
        },
      },
      {
        network: 'mainnet',
        chainId: 4663,
        urls: {
          apiURL: 'https://robinhoodchain.blockscout.com/api',
          browserURL: 'https://robinhoodchain.blockscout.com',
        },
      },
    ],
  },
  sourcify: { enabled: false },
};
