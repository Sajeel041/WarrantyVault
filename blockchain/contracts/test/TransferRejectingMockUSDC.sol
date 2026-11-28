// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MockUSDC} from "../MockUSDC.sol";

/// @notice Local test fixture for an ERC-20 transfer that reports failure.
contract TransferRejectingMockUSDC is MockUSDC {
    bool private _transfersRejected;

    function setTransfersRejected(bool rejected) external {
        _transfersRejected = rejected;
    }

    function transfer(address to, uint256 amount) public override returns (bool) {
        if (_transfersRejected) return false;
        return super.transfer(to, amount);
    }
}
