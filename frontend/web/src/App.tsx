import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useState, useEffect } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface DesignAsset {
  id: string;
  name: string;
  designer: string;
  encryptedValue: number;
  publicVersion: number;
  publicLikes: number;
  description: string;
  timestamp: number;
  creator: string;
  isVerified?: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [designAssets, setDesignAssets] = useState<DesignAsset[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingAsset, setCreatingAsset] = useState(false);
  const [notification, setNotification] = useState<{ visible: boolean; message: string; type: string }>({ visible: false, message: "", type: "info" });
  const [newAssetData, setNewAssetData] = useState({ name: "", description: "", value: "", likes: "" });
  const [selectedAsset, setSelectedAsset] = useState<DesignAsset | null>(null);
  const [decryptedData, setDecryptedData] = useState<{ value: number | null }>({ value: null });
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [operationHistory, setOperationHistory] = useState<string[]>([]);
  const [systemAnnouncement] = useState("System Update: FHE encryption layer upgraded to v2.3. All designs are now protected with enhanced Zama FHE.");
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [stats, setStats] = useState({ totalAssets: 0, verifiedAssets: 0, avgValue: 0, recentDesigns: 0 });
  const { initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();
  const [contractAddress, setContractAddress] = useState("");

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected || isInitialized) return;
      try {
        await initialize();
        addHistory("FHEVM initialized successfully");
      } catch (error) {
        showNotification("FHEVM initialization failed", "error");
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadDesigns();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadDesigns = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setDesignAssets([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const assets: DesignAsset[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          assets.push({
            id: businessId,
            name: businessData.name,
            designer: businessData.creator,
            encryptedValue: 0,
            publicVersion: Number(businessData.publicValue1) || 0,
            publicLikes: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            timestamp: Number(businessData.timestamp),
            creator: businessData.creator,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {}
      }
      setDesignAssets(assets);
      const verifiedAssets = assets.filter(a => a.isVerified).length;
      const totalValue = assets.reduce((sum, a) => sum + a.publicVersion, 0);
      const recent = assets.filter(a => Date.now()/1000 - a.timestamp < 60 * 60 * 24 * 7).length;
      setStats({
        totalAssets: assets.length,
        verifiedAssets,
        avgValue: assets.length ? Math.round(totalValue / assets.length) : 0,
        recentDesigns: recent
      });
      addHistory(`Loaded ${assets.length} design assets`);
    } catch (e) {
      showNotification("Failed to load designs", "error");
    }
  };

  const handleCheckAvailability = async () => {
    if (!isConnected) {
      showNotification("Connect wallet first", "error");
      return;
    }
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      const available = await contract.isAvailable();
      if (available) {
        showNotification("FHE system is available", "success");
        addHistory("Checked FHE system availability");
      }
    } catch (e) {
      showNotification("Availability check failed", "error");
    }
  };

  const createDesignAsset = async () => {
    if (!isConnected || !address) {
      showNotification("Connect wallet first", "error");
      return;
    }
    if (!isInitialized) {
      showNotification("FHEVM not initialized", "error");
      return;
    }
    setCreatingAsset(true);
    showNotification("Encrypting design data with FHE...", "info");
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      const intValue = parseInt(newAssetData.value) || 0;
      const businessId = `design-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, intValue);
      const tx = await contract.createBusinessData(
        businessId,
        newAssetData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newAssetData.likes) || 0,
        0,
        newAssetData.description
      );
      showNotification("Transaction pending...", "info");
      await tx.wait();
      showNotification("Design asset created with FHE encryption!", "success");
      addHistory(`Created design: ${newAssetData.name} with encrypted value ${intValue}`);
      await loadDesigns();
      setShowCreateModal(false);
      setNewAssetData({ name: "", description: "", value: "", likes: "" });
    } catch (e: any) {
      const msg = e.message?.includes("rejected") ? "Transaction rejected" : "Creation failed";
      showNotification(msg, "error");
    } finally {
      setCreatingAsset(false);
    }
  };

  const decryptAsset = async (assetId: string) => {
    if (!isConnected || !address) {
      showNotification("Connect wallet to decrypt", "error");
      return null;
    }
    if (!isInitialized) {
      showNotification("FHEVM not initialized", "error");
      return null;
    }
    setIsDecrypting(true);
    showNotification("Decrypting with FHE...", "info");
    try {
      const contractRead = await getContractReadOnly();
      const contractWrite = await getContractWithSigner();
      if (!contractRead || !contractWrite) return null;
      const assetData = await contractRead.getBusinessData(assetId);
      if (assetData.isVerified) {
        const storedValue = Number(assetData.decryptedValue) || 0;
        showNotification("Data already verified on-chain", "success");
        setDecryptedData({ value: storedValue });
        addHistory(`Decrypted verified value: ${storedValue} for ${assetId}`);
        return storedValue;
      }
      const encryptedValueHandle = await contractRead.getEncryptedValue(assetId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) =>
          contractWrite.verifyDecryption(assetId, abiEncodedClearValues, decryptionProof)
      );
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      showNotification("Decryption verified on-chain!", "success");
      addHistory(`Decrypted and verified value: ${clearValue} for ${assetId}`);
      await loadDesigns();
      setDecryptedData({ value: Number(clearValue) });
      return Number(clearValue);
    } catch (e: any) {
      if (e.message?.includes("already verified")) {
        showNotification("Data already verified", "info");
        await loadDesigns();
        return null;
      }
      showNotification("Decryption failed", "error");
      return null;
    } finally {
      setIsDecrypting(false);
    }
  };

  const addHistory = (message: string) => {
    setOperationHistory(prev => [`[${new Date().toLocaleTimeString()}] ${message}`, ...prev.slice(0, 9)]);
  };

  const showNotification = (message: string, type: string) => {
    setNotification({ visible: true, message, type });
    setTimeout(() => setNotification({ visible: false, message: "", type: "info" }), 3000);
  };

  const filteredAssets = designAssets.filter(asset =>
    asset.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    asset.description.toLowerCase().includes(searchTerm.toLowerCase())
  );
  const totalPages = Math.ceil(filteredAssets.length / itemsPerPage);
  const paginatedAssets = filteredAssets.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted design platform...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <div className="logo-icon">🎨</div>
          <h1>DAO Design Studio</h1>
          <div className="tagline">FHE-Encrypted Collaborative Design</div>
        </div>
        <div className="header-controls">
          <div className="search-bar">
            <input
              type="text"
              placeholder="Search designs..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
            <button className="search-btn">🔍</button>
          </div>
          <div className="header-buttons">
            <button className="header-btn" onClick={handleCheckAvailability}>Check FHE</button>
            <button
              className="header-btn create-btn"
              onClick={() => isConnected ? setShowCreateModal(true) : showNotification("Connect wallet first", "error")}
            >
              + New Design
            </button>
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false} />
          </div>
        </div>
      </header>

      {showAnnouncement && (
        <div className="announcement-bar">
          <div className="announcement-content">
            <span className="announcement-icon">📢</span>
            {systemAnnouncement}
            <button className="announcement-close" onClick={() => setShowAnnouncement(false)}>×</button>
          </div>
        </div>
      )}

      <div className="main-layout">
        <div className="sidebar">
          <div className="stats-panel">
            <h3>Design Stats</h3>
            <div className="stat-item">
              <div className="stat-label">Total Assets</div>
              <div className="stat-value">{stats.totalAssets}</div>
            </div>
            <div className="stat-item">
              <div className="stat-label">FHE Verified</div>
              <div className="stat-value">{stats.verifiedAssets}</div>
            </div>
            <div className="stat-item">
              <div className="stat-label">Avg Version</div>
              <div className="stat-value">{stats.avgValue}</div>
            </div>
            <div className="stat-item">
              <div className="stat-label">This Week</div>
              <div className="stat-value">{stats.recentDesigns}</div>
            </div>
          </div>

          <div className="history-panel">
            <h3>Operation History</h3>
            <div className="history-list">
              {operationHistory.length > 0 ? (
                operationHistory.map((entry, idx) => (
                  <div key={idx} className="history-entry">{entry}</div>
                ))
              ) : (
                <div className="empty-history">No operations yet</div>
              )}
            </div>
          </div>
        </div>

        <div className="content-area">
          <div className="content-header">
            <h2>Encrypted Design Assets</h2>
            <div className="pagination-controls">
              <button
                className="pagination-btn"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >
                ◀
              </button>
              <span className="page-info">Page {currentPage} of {totalPages || 1}</span>
              <button
                className="pagination-btn"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages || totalPages === 0}
              >
                ▶
              </button>
            </div>
          </div>

          <div className="assets-grid">
            {paginatedAssets.length > 0 ? (
              paginatedAssets.map((asset, index) => (
                <div
                  className={`asset-card ${asset.isVerified ? 'verified' : ''}`}
                  key={index}
                  onClick={() => setSelectedAsset(asset)}
                >
                  <div className="card-header">
                    <div className="asset-name">{asset.name}</div>
                    <div className="asset-badge">
                      {asset.isVerified ? '🔐 Verified' : '🔒 Encrypted'}
                    </div>
                  </div>
                  <div className="card-body">
                    <div className="asset-description">{asset.description}</div>
                    <div className="asset-meta">
                      <div className="meta-item">
                        <span className="meta-label">Version:</span>
                        <span className="meta-value">{asset.publicVersion}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Likes:</span>
                        <span className="meta-value">{asset.publicLikes}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Designer:</span>
                        <span className="meta-value">{asset.designer.substring(0, 6)}...{asset.designer.substring(38)}</span>
                      </div>
                    </div>
                    {asset.isVerified && asset.decryptedValue !== undefined && (
                      <div className="decrypted-display">
                        🔓 Decrypted Value: {asset.decryptedValue}
                      </div>
                    )}
                  </div>
                  <div className="card-footer">
                    <button
                      className="card-btn decrypt-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        decryptAsset(asset.id);
                      }}
                      disabled={!isConnected || isDecrypting || fheIsDecrypting}
                    >
                      {asset.isVerified ? '✅ Verified' : '🔓 Decrypt'}
                    </button>
                    <div className="card-date">
                      {new Date(asset.timestamp * 1000).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="no-assets">
                <p>No design assets found</p>
                <button
                  className="create-btn"
                  onClick={() => isConnected ? setShowCreateModal(true) : showNotification("Connect wallet first", "error")}
                >
                  Create First Design
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h3>New Encrypted Design</h3>
              <button className="close-btn" onClick={() => setShowCreateModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <div className="input-group">
                <label>Design Name</label>
                <input
                  type="text"
                  value={newAssetData.name}
                  onChange={(e) => setNewAssetData({...newAssetData, name: e.target.value})}
                  placeholder="Enter design name"
                />
              </div>
              <div className="input-group">
                <label>Encrypted Value (Integer)</label>
                <input
                  type="number"
                  value={newAssetData.value}
                  onChange={(e) => setNewAssetData({...newAssetData, value: e.target.value})}
                  placeholder="FHE encrypted integer value"
                  min="0"
                  step="1"
                />
                <div className="input-hint">FHE Encrypted 🔐</div>
              </div>
              <div className="input-group">
                <label>Public Likes (1-100)</label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={newAssetData.likes}
                  onChange={(e) => setNewAssetData({...newAssetData, likes: e.target.value})}
                  placeholder="Public like count"
                />
                <div className="input-hint">Public Data</div>
              </div>
              <div className="input-group">
                <label>Description</label>
                <textarea
                  value={newAssetData.description}
                  onChange={(e) => setNewAssetData({...newAssetData, description: e.target.value})}
                  placeholder="Design description"
                  rows={3}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="cancel-btn" onClick={() => setShowCreateModal(false)}>Cancel</button>
              <button
                className="submit-btn"
                onClick={createDesignAsset}
                disabled={creatingAsset || isEncrypting || !newAssetData.name || !newAssetData.value}
              >
                {creatingAsset || isEncrypting ? 'Encrypting...' : 'Create with FHE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAsset && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h3>Design Details</h3>
              <button className="close-btn" onClick={() => {
                setSelectedAsset(null);
                setDecryptedData({ value: null });
              }}>×</button>
            </div>
            <div className="modal-body">
              <div className="detail-section">
                <h4>{selectedAsset.name}</h4>
                <p>{selectedAsset.description}</p>
              </div>
              <div className="detail-grid">
                <div className="detail-item">
                  <span className="detail-label">Designer</span>
                  <span className="detail-value">{selectedAsset.designer}</span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Created</span>
                  <span className="detail-value">{new Date(selectedAsset.timestamp * 1000).toLocaleString()}</span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Public Version</span>
                  <span className="detail-value">{selectedAsset.publicVersion}</span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Public Likes</span>
                  <span className="detail-value">{selectedAsset.publicLikes}</span>
                </div>
              </div>
              <div className="encryption-section">
                <h4>FHE Encryption Status</h4>
                <div className="status-indicator">
                  {selectedAsset.isVerified ? (
                    <div className="status-verified">
                      <span className="status-icon">✅</span>
                      <span>On-chain Verified</span>
                      <div className="verified-value">Decrypted Value: {selectedAsset.decryptedValue}</div>
                    </div>
                  ) : decryptedData.value !== null ? (
                    <div className="status-local">
                      <span className="status-icon">🔓</span>
                      <span>Locally Decrypted</span>
                      <div className="decrypted-value">Value: {decryptedData.value}</div>
                    </div>
                  ) : (
                    <div className="status-encrypted">
                      <span className="status-icon">🔐</span>
                      <span>FHE Encrypted Integer</span>
                    </div>
                  )}
                </div>
                <button
                  className="decrypt-action-btn"
                  onClick={() => decryptAsset(selectedAsset.id)}
                  disabled={!isConnected || isDecrypting || fheIsDecrypting}
                >
                  {isDecrypting || fheIsDecrypting ? 'Decrypting...' : selectedAsset.isVerified ? 'Already Verified' : 'Decrypt with FHE'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {notification.visible && (
        <div className={`notification ${notification.type}`}>
          {notification.message}
        </div>
      )}
    </div>
  );
};

export default App;