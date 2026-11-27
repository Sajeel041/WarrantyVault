// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Issues device passports and holds their funded warranty reserves.
contract WarrantyVault is ERC721, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum DeviceState { Unregistered, Registered, Activated, Cancelled }
    enum CoverageStatus { Funded, Active, Exhausted, Expired, Cancelled }
    enum ConditionGrade { Unspecified, A, B, C }

    struct RegisterDeviceParams {
        bytes32 imeiCommitment;
        string model;
        ConditionGrade grade;
        bytes32 inspectionHash;
        bytes32 termsHash;
        uint64 warrantyDurationSeconds;
        uint256 reserve;
        address primaryArbiter;
        address fallbackArbiter;
        uint256 maxFee;
    }

    struct Device {
        bytes32 imeiCommitment;
        string model;
        ConditionGrade grade;
        bytes32 inspectionHash;
        bytes32 termsHash;
        address seller;
        address primaryArbiter;
        address fallbackArbiter;
        uint256 registeredAt;
        uint64 warrantyDurationSeconds;
        uint256 activatedAt;
        uint256 expiresAt;
        uint256 initialReserve;
        uint256 reserveRemaining;
        uint256 pendingClaimId;
        DeviceState state;
    }

    struct SellerStats {
        uint256 registeredCount;
        uint256 activatedCount;
        uint256 cancelledCount;
        uint256 reserveFunded;
        uint256 reserveLocked;
        uint256 paidToClaimants;
        uint256 returnedToSeller;
    }

    error InvalidPaymentToken(address token);
    error InvalidFeeRecipient(address recipient);
    error InvalidRoleAccount();
    error SellerNotApproved(address seller);
    error ArbiterNotApproved(address arbiter);
    error InvalidArbiterPair();
    error InvalidDeviceDetails();
    error DuplicateCommitment(bytes32 commitment);
    error FeeAboveLimit(uint256 currentFee, uint256 maxFee);
    error InexactDeposit();
    error PassportNotFound(uint256 tokenId);
    error DeviceNotRegistered(uint256 tokenId);
    error NotRegistrationSeller(uint256 tokenId, address caller);
    error InvalidBuyer(address buyer);
    error PassportTransferLocked(uint256 tokenId);

    event SellerApprovalSet(address indexed seller, bool approved);
    event ArbiterApprovalSet(address indexed arbiter, bool approved);
    event FeeUpdated(uint256 previousFee, uint256 newFee);
    event DeviceRegistered(
        uint256 indexed tokenId,
        address indexed seller,
        bytes32 indexed commitment,
        address primaryArbiter,
        address fallbackArbiter,
        uint256 reserve,
        uint256 feePaid
    );
    event WarrantyActivated(uint256 indexed tokenId, address indexed buyer, uint256 activatedAt, uint256 expiresAt);
    event RegistrationCancelled(uint256 indexed tokenId, address indexed seller, uint256 refunded);

    IERC20 public immutable paymentToken;
    address public immutable feeRecipient;
    uint256 public fee;
    uint256 public totalReserved;

    mapping(address => bool) public approvedSellers;
    mapping(address => bool) public approvedArbiters;
    mapping(bytes32 => uint256) public tokenOfImei;

    uint256 private _nextTokenId = 1;
    mapping(uint256 => Device) private _devices;
    mapping(address => SellerStats) private _sellerStats;

    constructor(address initialOwner, IERC20 paymentToken_, address feeRecipient_, uint256 initialFee)
        ERC721("WarrantyVault Passport", "WVP")
        Ownable(initialOwner)
    {
        if (address(paymentToken_).code.length == 0) revert InvalidPaymentToken(address(paymentToken_));
        if (feeRecipient_ == address(0) || feeRecipient_ == address(this)) revert InvalidFeeRecipient(feeRecipient_);

        paymentToken = paymentToken_;
        feeRecipient = feeRecipient_;
        fee = initialFee;
    }

    function setSeller(address seller, bool approved) external onlyOwner {
        if (seller == address(0)) revert InvalidRoleAccount();
        approvedSellers[seller] = approved;
        emit SellerApprovalSet(seller, approved);
    }

    function setArbiter(address arbiter, bool approved) external onlyOwner {
        if (arbiter == address(0)) revert InvalidRoleAccount();
        approvedArbiters[arbiter] = approved;
        emit ArbiterApprovalSet(arbiter, approved);
    }

    function setFee(uint256 newFee) external onlyOwner {
        uint256 previousFee = fee;
        fee = newFee;
        emit FeeUpdated(previousFee, newFee);
    }

    /// @notice Funds a new device reserve and mints its passport to the seller.
    function registerDevice(RegisterDeviceParams calldata params) external nonReentrant returns (uint256 tokenId) {
        address seller = msg.sender;
        if (!approvedSellers[seller]) revert SellerNotApproved(seller);
        if (
            params.imeiCommitment == bytes32(0) ||
            bytes(params.model).length == 0 ||
            params.grade == ConditionGrade.Unspecified ||
            params.inspectionHash == bytes32(0) ||
            params.termsHash == bytes32(0) ||
            params.warrantyDurationSeconds == 0 ||
            params.reserve == 0
        ) revert InvalidDeviceDetails();
        if (tokenOfImei[params.imeiCommitment] != 0) revert DuplicateCommitment(params.imeiCommitment);
        if (
            params.primaryArbiter == params.fallbackArbiter ||
            params.primaryArbiter == seller ||
            params.fallbackArbiter == seller
        ) revert InvalidArbiterPair();
        if (!approvedArbiters[params.primaryArbiter]) revert ArbiterNotApproved(params.primaryArbiter);
        if (!approvedArbiters[params.fallbackArbiter]) revert ArbiterNotApproved(params.fallbackArbiter);

        uint256 registrationFee = fee;
        if (registrationFee > params.maxFee) revert FeeAboveLimit(registrationFee, params.maxFee);

        tokenId = _nextTokenId;
        _nextTokenId += 1;

        Device storage device = _devices[tokenId];
        device.imeiCommitment = params.imeiCommitment;
        device.model = params.model;
        device.grade = params.grade;
        device.inspectionHash = params.inspectionHash;
        device.termsHash = params.termsHash;
        device.seller = seller;
        device.primaryArbiter = params.primaryArbiter;
        device.fallbackArbiter = params.fallbackArbiter;
        device.registeredAt = block.timestamp;
        device.warrantyDurationSeconds = params.warrantyDurationSeconds;
        device.initialReserve = params.reserve;
        device.reserveRemaining = params.reserve;
        device.state = DeviceState.Registered;

        tokenOfImei[params.imeiCommitment] = tokenId;
        totalReserved += params.reserve;
        SellerStats storage stats = _sellerStats[seller];
        stats.registeredCount += 1;
        stats.reserveFunded += params.reserve;
        stats.reserveLocked += params.reserve;

        uint256 amountDue = params.reserve + registrationFee;
        uint256 balanceBefore = paymentToken.balanceOf(address(this));
        paymentToken.safeTransferFrom(seller, address(this), amountDue);
        if (paymentToken.balanceOf(address(this)) != balanceBefore + amountDue) revert InexactDeposit();
        if (registrationFee != 0) paymentToken.safeTransfer(feeRecipient, registrationFee);

        _safeMint(seller, tokenId);
        emit DeviceRegistered(
            tokenId, seller, params.imeiCommitment, params.primaryArbiter, params.fallbackArbiter, params.reserve, registrationFee
        );
    }

    /// @notice Starts the warranty and delivers the passport to the first buyer.
    function startWarranty(uint256 tokenId, address buyer) external nonReentrant {
        Device storage device = _requireSellerRegistration(tokenId);
        address seller = device.seller;
        if (buyer == address(0) || buyer == seller) revert InvalidBuyer(buyer);

        uint256 activatedAt = block.timestamp;
        uint256 expiresAt = activatedAt + device.warrantyDurationSeconds;
        device.activatedAt = activatedAt;
        device.expiresAt = expiresAt;
        device.state = DeviceState.Activated;
        _sellerStats[seller].activatedCount += 1;

        emit WarrantyActivated(tokenId, buyer, activatedAt, expiresAt);
        _safeTransfer(seller, buyer, tokenId);
    }

    /// @notice Cancels an unsold passport and returns its reserve to its seller.
    function cancelRegistration(uint256 tokenId) external nonReentrant {
        Device storage device = _requireSellerRegistration(tokenId);
        address seller = device.seller;
        uint256 refund = device.reserveRemaining;

        device.state = DeviceState.Cancelled;
        device.reserveRemaining = 0;
        totalReserved -= refund;

        SellerStats storage stats = _sellerStats[seller];
        stats.cancelledCount += 1;
        stats.reserveLocked -= refund;
        stats.returnedToSeller += refund;

        _burn(tokenId);
        paymentToken.safeTransfer(seller, refund);
        emit RegistrationCancelled(tokenId, seller, refund);
    }

    function getPassport(uint256 tokenId)
        external
        view
        returns (Device memory device, address currentOwner, CoverageStatus coverageStatus)
    {
        device = _requireDevice(tokenId);
        currentOwner = _ownerOf(tokenId);

        if (device.state == DeviceState.Registered) return (device, currentOwner, CoverageStatus.Funded);
        if (device.state == DeviceState.Cancelled) return (device, currentOwner, CoverageStatus.Cancelled);
        if (block.timestamp >= device.expiresAt) return (device, currentOwner, CoverageStatus.Expired);
        if (device.reserveRemaining == 0) return (device, currentOwner, CoverageStatus.Exhausted);
        return (device, currentOwner, CoverageStatus.Active);
    }

    function sellerStats(address seller) external view returns (SellerStats memory) {
        return _sellerStats[seller];
    }

    function _requireDevice(uint256 tokenId) private view returns (Device storage device) {
        device = _devices[tokenId];
        if (device.state == DeviceState.Unregistered) revert PassportNotFound(tokenId);
    }

    function _requireSellerRegistration(uint256 tokenId) private view returns (Device storage device) {
        device = _requireDevice(tokenId);
        if (device.state != DeviceState.Registered) revert DeviceNotRegistered(tokenId);
        if (device.seller != msg.sender || _ownerOf(tokenId) != msg.sender) {
            revert NotRegistrationSeller(tokenId, msg.sender);
        }
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (to != address(0) && _ownerOf(tokenId) != address(0) && _devices[tokenId].state != DeviceState.Activated) {
            revert PassportTransferLocked(tokenId);
        }
        return super._update(to, tokenId, auth);
    }
}
