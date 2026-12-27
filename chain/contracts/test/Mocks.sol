// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockUSDG {
    uint8 public decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool public paused;
    function pause(bool p) external { paused = p; }
    function mint(address to, uint256 a) external { balanceOf[to] += a; }
    function approve(address s, uint256 a) external returns (bool) { allowance[msg.sender][s] = a; return true; }
    function transfer(address to, uint256 a) external returns (bool) { _move(msg.sender, to, a); return true; }
    function transferFrom(address f, address to, uint256 a) external returns (bool) { allowance[f][msg.sender] -= a; _move(f, to, a); return true; }
    function _move(address f, address to, uint256 a) private { require(!paused, "paused"); balanceOf[f] -= a; balanceOf[to] += a; }
}

/// Reports failure with a return value instead of reverting.
contract FalseToken { function transfer(address, uint256) external pure returns (bool) { return false; } }

interface IPay { function pay(uint256 id, address to, uint256 amount, bytes32 memo) external; }

/// An agent that is a contract and works together with a recipient to pay again in the middle of a payment.
contract GreedyAgent {
    address public vault; uint256 public id; address public to; uint256 public amount; uint256 public again; uint256 public wins;
    function arm(address v, uint256 i, address t, uint256 a, uint256 n) external { vault = v; id = i; to = t; amount = a; again = n; wins = 0; }
    function go() public { IPay(vault).pay(id, to, amount, 0); }
    function more() external { if (again > 0) { again--; try this.go() { wins++; } catch {} } }
}
contract GreedyShop { GreedyAgent public agent; constructor(GreedyAgent a) { agent = a; } receive() external payable { agent.more(); } }
contract Refuser { receive() external payable { revert("no"); } }
/// Answers a payment with a very long reply.
contract Bomb { receive() external payable { assembly { return(0, 200000) } } }
/// Pushes ETH in without asking.
contract Pusher { constructor(address payable to) payable { selfdestruct(to); } }
