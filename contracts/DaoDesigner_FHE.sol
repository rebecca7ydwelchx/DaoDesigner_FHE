pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract DaoDesigner_FHE is ZamaEthereumConfig {
    
    // Encrypted design asset structure
    struct DesignAsset {
        string assetId;                    
        euint32 encryptedDesign;        
        uint256 version;          
        address designer;               
        uint256 lastModified;             
        bool isPublic; 
    }
    
    // Access control structure
    struct AccessControl {
        address user;
        bool canView;
        bool canEdit;
    }
    
    // Mapping from asset ID to design asset
    mapping(string => DesignAsset) public designAssets;
    
    // Mapping from asset ID to access controls
    mapping(string => AccessControl[]) public assetAccessControls;
    
    // Array to store all asset IDs
    string[] public assetIds;
    
    // Events for asset creation and access modification
    event DesignAssetCreated(string indexed assetId, address indexed designer);
    event AccessModified(string indexed assetId, address indexed user, bool canView, bool canEdit);
    event AssetPublished(string indexed assetId);
    
    constructor() ZamaEthereumConfig() {
    }
    
    // Create a new encrypted design asset
    function createDesignAsset(
        string calldata assetId,
        externalEuint32 encryptedDesign,
        bytes calldata inputProof,
        uint256 version
    ) external {
        require(bytes(designAssets[assetId].assetId).length == 0, "Asset already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedDesign, inputProof)), "Invalid encrypted input");
        
        designAssets[assetId] = DesignAsset({
            assetId: assetId,
            encryptedDesign: FHE.fromExternal(encryptedDesign, inputProof),
            version: version,
            designer: msg.sender,
            lastModified: block.timestamp,
            isPublic: false
        });
        
        FHE.allowThis(designAssets[assetId].encryptedDesign);
        
        assetIds.push(assetId);
        
        emit DesignAssetCreated(assetId, msg.sender);
    }
    
    // Modify access controls for a design asset
    function modifyAccess(
        string calldata assetId,
        address user,
        bool canView,
        bool canEdit
    ) external {
        require(bytes(designAssets[assetId].assetId).length > 0, "Asset does not exist");
        require(msg.sender == designAssets[assetId].designer, "Only designer can modify access");
        
        bool userExists = false;
        for (uint i = 0; i < assetAccessControls[assetId].length; i++) {
            if (assetAccessControls[assetId][i].user == user) {
                assetAccessControls[assetId][i].canView = canView;
                assetAccessControls[assetId][i].canEdit = canEdit;
                userExists = true;
                break;
            }
        }
        
        if (!userExists) {
            assetAccessControls[assetId].push(AccessControl({
                user: user,
                canView: canView,
                canEdit: canEdit
            }));
        }
        
        emit AccessModified(assetId, user, canView, canEdit);
    }
    
    // Publish a design asset, making it publicly viewable
    function publishAsset(string calldata assetId) external {
        require(bytes(designAssets[assetId].assetId).length > 0, "Asset does not exist");
        require(msg.sender == designAssets[assetId].designer, "Only designer can publish");
        
        designAssets[assetId].isPublic = true;
        
        FHE.makePubliclyDecryptable(designAssets[assetId].encryptedDesign);
        
        emit AssetPublished(assetId);
    }
    
    // Get the encrypted design for an asset
    function getEncryptedDesign(string calldata assetId) external view returns (euint32) {
        require(bytes(designAssets[assetId].assetId).length > 0, "Asset does not exist");
        return designAssets[assetId].encryptedDesign;
    }
    
    // Get details for a design asset
    function getDesignAsset(string calldata assetId) external view returns (
        string memory assetId_,
        uint256 version,
        address designer,
        uint256 lastModified,
        bool isPublic
    ) {
        require(bytes(designAssets[assetId].assetId).length > 0, "Asset does not exist");
        DesignAsset storage asset = designAssets[assetId];
        
        return (
            asset.assetId,
            asset.version,
            asset.designer,
            asset.lastModified,
            asset.isPublic
        );
    }
    
    // Get access controls for a design asset
    function getAssetAccessControls(string calldata assetId) external view returns (AccessControl[] memory) {
        require(bytes(designAssets[assetId].assetId).length > 0, "Asset does not exist");
        return assetAccessControls[assetId];
    }
    
    // Get all asset IDs
    function getAllAssetIds() external view returns (string[] memory) {
        return assetIds;
    }
    
    // Check if the contract is available
    function isAvailable() public pure returns (bool) {
        return true;
    }
}