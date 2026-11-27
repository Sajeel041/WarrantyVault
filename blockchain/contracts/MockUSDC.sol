// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Mock payment token for local and testnet demonstrations.
contract MockUSDC is ERC20 {
    uint8 private constant TOKEN_DECIMALS = 6;
    uint256 private constant FAUCET_AMOUNT = 1_000 * 10 ** TOKEN_DECIMALS;

    constructor() ERC20("Mock USD Coin", "mUSDC") {}

    function decimals() public pure override returns (uint8) {
        return TOKEN_DECIMALS;
    }

    /// @notice Mints 1,000 mUSDC to the caller per request.
    function faucet() external {
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
