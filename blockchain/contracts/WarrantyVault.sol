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
    enum ClaimStatus { None, Pending, Approved, Rejected }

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

    struct Claim {
        uint256 id;
        uint256 tokenId;
        address claimant;
        bytes32 evidenceHash;
        bytes32 detailsHash;
        uint256 filedAt;
        ClaimStatus status;
        uint256 eligibleRepairCost;
        uint256 approvedAmount;
        bytes32 decisionHash;
        address resolvedBy;
        uint256 resolvedAt;
    }

    struct ServiceRecord {
        bytes32 recordHash;
        address arbiter;
        uint256 recordedAt;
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
    error DeviceNotActivated(uint256 tokenId);
    error NotPassportOwner(uint256 tokenId, address caller);
    error WarrantyExpired(uint256 tokenId);
    error ClaimAlreadyPending(uint256 tokenId, uint256 claimId);
    error InvalidEvidenceHash();
    error InvalidClaimDetailsHash();
    error ClaimNotFound(uint256 claimId);
    error ClaimNotPending(uint256 claimId);
    error ClaimantCannotArbitrate(uint256 claimId);
    error NotAssignedArbiter(uint256 claimId, address caller);
    error FallbackNotEligible(uint256 claimId, uint256 eligibleAt);
    error InvalidDecisionHash();
    error InvalidEligibleRepairCost();
    error WarrantyNotExpired(uint256 tokenId, uint256 expiresAt);
    error NoReserveRemaining(uint256 tokenId);
    error PassportCancelled(uint256 tokenId);
    error NotServiceArbiter(uint256 tokenId, address caller);
    error OwnerCannotRecordService(uint256 tokenId);
    error InvalidServiceRecordHash();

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
    event ClaimFiled(
        uint256 indexed claimId,
        uint256 indexed tokenId,
        address indexed claimant,
        bytes32 evidenceHash,
        bytes32 detailsHash,
        uint256 filedAt
    );
    event ClaimResolved(
        uint256 indexed claimId,
        uint256 indexed tokenId,
        address indexed arbiter,
        ClaimStatus status,
        uint256 eligibleRepairCost,
        uint256 approvedAmount,
        bytes32 decisionHash,
        uint256 resolvedAt
    );
    event ServiceRecordAdded(
        uint256 indexed tokenId,
        uint256 indexed recordIndex,
        address indexed arbiter,
        bytes32 recordHash,
        uint256 recordedAt
    );
    event ReserveWithdrawn(uint256 indexed tokenId, address indexed seller, uint256 amount);

    uint256 public constant FALLBACK_DELAY = 7 days;
    IERC20 public immutable paymentToken;
    address public immutable feeRecipient;
    uint256 public fee;
    uint256 public totalReserved;

    mapping(address => bool) public approvedSellers;
    mapping(address => bool) public approvedArbiters;
    mapping(bytes32 => uint256) public tokenOfImei;

    uint256 private _nextTokenId = 1;
    uint256 private _nextClaimId = 1;
    mapping(uint256 => Device) private _devices;
    mapping(uint256 => Claim) private _claims;
    mapping(uint256 => uint256[]) private _claimIdsByToken;
    mapping(uint256 => ServiceRecord[]) private _serviceRecords;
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
        SellerStats storage stats = _debitReserve(device, refund);
        stats.cancelledCount += 1;
        stats.returnedToSeller += refund;

        _burn(tokenId);
        paymentToken.safeTransfer(seller, refund);
        emit RegistrationCancelled(tokenId, seller, refund);
    }

    /// @notice Returns the unused reserve of an expired warranty to its original seller.
    function withdrawReserve(uint256 tokenId) external nonReentrant {
        Device storage device = _requireDevice(tokenId);
        address seller = device.seller;
        if (msg.sender != seller) revert NotRegistrationSeller(tokenId, msg.sender);
        if (device.state != DeviceState.Activated) revert DeviceNotActivated(tokenId);
        if (block.timestamp < device.expiresAt) revert WarrantyNotExpired(tokenId, device.expiresAt);
        if (device.pendingClaimId != 0) revert ClaimAlreadyPending(tokenId, device.pendingClaimId);

        uint256 refund = device.reserveRemaining;
        if (refund == 0) revert NoReserveRemaining(tokenId);

        SellerStats storage stats = _debitReserve(device, refund);
        stats.returnedToSeller += refund;

        paymentToken.safeTransfer(seller, refund);
        emit ReserveWithdrawn(tokenId, seller, refund);
    }

    /// @notice Opens a claim against an activated passport's available reserve.
    function fileClaim(uint256 tokenId, bytes32 evidenceHash, bytes32 detailsHash) external returns (uint256 claimId) {
        Device storage device = _requireDevice(tokenId);
        if (device.state != DeviceState.Activated) revert DeviceNotActivated(tokenId);
        if (_ownerOf(tokenId) != msg.sender) revert NotPassportOwner(tokenId, msg.sender);
        if (block.timestamp >= device.expiresAt) revert WarrantyExpired(tokenId);
        if (device.pendingClaimId != 0) revert ClaimAlreadyPending(tokenId, device.pendingClaimId);
        if (evidenceHash == bytes32(0)) revert InvalidEvidenceHash();
        if (detailsHash == bytes32(0)) revert InvalidClaimDetailsHash();
        if (device.reserveRemaining == 0) revert NoReserveRemaining(tokenId);

        claimId = _nextClaimId;
        _nextClaimId += 1;

        Claim storage claim = _claims[claimId];
        claim.id = claimId;
        claim.tokenId = tokenId;
        claim.claimant = msg.sender;
        claim.evidenceHash = evidenceHash;
        claim.detailsHash = detailsHash;
        claim.filedAt = block.timestamp;
        claim.status = ClaimStatus.Pending;
        device.pendingClaimId = claimId;
        _claimIdsByToken[tokenId].push(claimId);

        emit ClaimFiled(claimId, tokenId, msg.sender, evidenceHash, detailsHash, claim.filedAt);
    }

    /// @notice Pays the recorded claimant the eligible repair cost, capped at this device's remaining reserve.
    function approveDiagnosedClaim(uint256 claimId, uint256 eligibleRepairCost, bytes32 decisionHash) external nonReentrant {
        (Claim storage claim, Device storage device) = _requireResolvableClaim(claimId);
        if (eligibleRepairCost == 0) revert InvalidEligibleRepairCost();
        uint256 reserveRemaining = device.reserveRemaining;
        if (reserveRemaining == 0) revert NoReserveRemaining(claim.tokenId);
        uint256 payout = eligibleRepairCost < reserveRemaining ? eligibleRepairCost : reserveRemaining;

        _recordClaimDecision(claim, device, ClaimStatus.Approved, eligibleRepairCost, payout, decisionHash);
        SellerStats storage stats = _debitReserve(device, payout);
        stats.paidToClaimants += payout;

        paymentToken.safeTransfer(claim.claimant, payout);
    }

    /// @notice Resolves a pending claim without a payout and records its reason hash.
    function rejectClaim(uint256 claimId, bytes32 reasonHash) external {
        (Claim storage claim, Device storage device) = _requireResolvableClaim(claimId);
        _recordClaimDecision(claim, device, ClaimStatus.Rejected, 0, 0, reasonHash);
    }

    /// @notice Appends a repair record authenticated by an assigned arbiter.
    function addServiceRecord(uint256 tokenId, bytes32 recordHash) external {
        Device storage device = _requireDevice(tokenId);
        if (device.state == DeviceState.Cancelled) revert PassportCancelled(tokenId);

        address arbiter = msg.sender;
        if (arbiter != device.primaryArbiter && arbiter != device.fallbackArbiter) {
            revert NotServiceArbiter(tokenId, arbiter);
        }
        if (_ownerOf(tokenId) == arbiter) revert OwnerCannotRecordService(tokenId);
        if (recordHash == bytes32(0)) revert InvalidServiceRecordHash();

        ServiceRecord[] storage records = _serviceRecords[tokenId];
        uint256 recordIndex = records.length;
        uint256 recordedAt = block.timestamp;
        records.push(ServiceRecord({recordHash: recordHash, arbiter: arbiter, recordedAt: recordedAt}));

        emit ServiceRecordAdded(tokenId, recordIndex, arbiter, recordHash, recordedAt);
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

    function getClaim(uint256 claimId) external view returns (Claim memory) {
        return _requireClaim(claimId);
    }

    function getClaims(uint256 tokenId) external view returns (Claim[] memory claims) {
        _requireDevice(tokenId);
        uint256[] storage claimIds = _claimIdsByToken[tokenId];
        claims = new Claim[](claimIds.length);
        for (uint256 i = 0; i < claimIds.length; ++i) {
            claims[i] = _claims[claimIds[i]];
        }
    }

    function getHistory(uint256 tokenId) external view returns (ServiceRecord[] memory) {
        _requireDevice(tokenId);
        return _serviceRecords[tokenId];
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

    function _requireClaim(uint256 claimId) private view returns (Claim storage claim) {
        claim = _claims[claimId];
        if (claim.status == ClaimStatus.None) revert ClaimNotFound(claimId);
    }

    function _requireResolvableClaim(uint256 claimId) private view returns (Claim storage claim, Device storage device) {
        claim = _requireClaim(claimId);
        if (claim.status != ClaimStatus.Pending) revert ClaimNotPending(claimId);
        if (msg.sender == claim.claimant) revert ClaimantCannotArbitrate(claimId);

        device = _devices[claim.tokenId];
        if (msg.sender != device.primaryArbiter) {
            if (msg.sender != device.fallbackArbiter) revert NotAssignedArbiter(claimId, msg.sender);
            uint256 eligibleAt = claim.filedAt + FALLBACK_DELAY;
            if (block.timestamp < eligibleAt) revert FallbackNotEligible(claimId, eligibleAt);
        }
    }

    function _recordClaimDecision(
        Claim storage claim,
        Device storage device,
        ClaimStatus status,
        uint256 eligibleRepairCost,
        uint256 payout,
        bytes32 decisionHash
    ) private {
        if (decisionHash == bytes32(0)) revert InvalidDecisionHash();

        claim.status = status;
        claim.eligibleRepairCost = eligibleRepairCost;
        claim.approvedAmount = payout;
        claim.decisionHash = decisionHash;
        claim.resolvedBy = msg.sender;
        claim.resolvedAt = block.timestamp;
        device.pendingClaimId = 0;

        emit ClaimResolved(claim.id, claim.tokenId, msg.sender, status, eligibleRepairCost, payout, decisionHash, claim.resolvedAt);
    }

    function _debitReserve(Device storage device, uint256 amount) private returns (SellerStats storage stats) {
        device.reserveRemaining -= amount;
        totalReserved -= amount;
        stats = _sellerStats[device.seller];
        stats.reserveLocked -= amount;
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (to != address(0) && _ownerOf(tokenId) != address(0)) {
            Device storage device = _devices[tokenId];
            if (device.state != DeviceState.Activated || device.pendingClaimId != 0) {
                revert PassportTransferLocked(tokenId);
            }
        }
        return super._update(to, tokenId, auth);
    }
}
