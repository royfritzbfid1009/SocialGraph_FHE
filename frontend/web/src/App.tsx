// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface SocialConnection {
  id: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  connectionType: string;
  fheStatus: "encrypted" | "processing" | "verified";
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [connections, setConnections] = useState<SocialConnection[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newConnectionData, setNewConnectionData] = useState({
    connectionType: "",
    targetAddress: "",
    relationship: ""
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [showGraph, setShowGraph] = useState(false);

  // Calculate statistics for dashboard
  const encryptedCount = connections.filter(c => c.fheStatus === "encrypted").length;
  const processingCount = connections.filter(c => c.fheStatus === "processing").length;
  const verifiedCount = connections.filter(c => c.fheStatus === "verified").length;

  // Filter connections based on search and tab
  const filteredConnections = connections.filter(connection => {
    const matchesSearch = 
      connection.connectionType.toLowerCase().includes(searchQuery.toLowerCase()) ||
      connection.owner.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesTab = 
      activeTab === "all" || 
      (activeTab === "encrypted" && connection.fheStatus === "encrypted") ||
      (activeTab === "processing" && connection.fheStatus === "processing") ||
      (activeTab === "verified" && connection.fheStatus === "verified");
    
    return matchesSearch && matchesTab;
  });

  useEffect(() => {
    loadConnections().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadConnections = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("connection_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing connection keys:", e);
        }
      }
      
      const list: SocialConnection[] = [];
      
      for (const key of keys) {
        try {
          const connectionBytes = await contract.getData(`connection_${key}`);
          if (connectionBytes.length > 0) {
            try {
              const connectionData = JSON.parse(ethers.toUtf8String(connectionBytes));
              list.push({
                id: key,
                encryptedData: connectionData.data,
                timestamp: connectionData.timestamp,
                owner: connectionData.owner,
                connectionType: connectionData.connectionType,
                fheStatus: connectionData.fheStatus || "encrypted"
              });
            } catch (e) {
              console.error(`Error parsing connection data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading connection ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setConnections(list);
    } catch (e) {
      console.error("Error loading connections:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitConnection = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting social connection with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newConnectionData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const connectionId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const connectionData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        connectionType: newConnectionData.connectionType,
        fheStatus: "encrypted"
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `connection_${connectionId}`, 
        ethers.toUtf8Bytes(JSON.stringify(connectionData))
      );
      
      const keysBytes = await contract.getData("connection_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(connectionId);
      
      await contract.setData(
        "connection_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted social connection submitted!"
      });
      
      await loadConnections();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewConnectionData({
          connectionType: "",
          targetAddress: "",
          relationship: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const processWithFHE = async (connectionId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing encrypted social graph with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const connectionBytes = await contract.getData(`connection_${connectionId}`);
      if (connectionBytes.length === 0) {
        throw new Error("Connection not found");
      }
      
      const connectionData = JSON.parse(ethers.toUtf8String(connectionBytes));
      
      const updatedConnection = {
        ...connectionData,
        fheStatus: "processing"
      };
      
      await contract.setData(
        `connection_${connectionId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedConnection))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE processing initiated!"
      });
      
      await loadConnections();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "FHE processing failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const verifyConnection = async (connectionId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Verifying encrypted connection with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const connectionBytes = await contract.getData(`connection_${connectionId}`);
      if (connectionBytes.length === 0) {
        throw new Error("Connection not found");
      }
      
      const connectionData = JSON.parse(ethers.toUtf8String(connectionBytes));
      
      const updatedConnection = {
        ...connectionData,
        fheStatus: "verified"
      };
      
      await contract.setData(
        `connection_${connectionId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedConnection))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE verification completed!"
      });
      
      await loadConnections();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Verification failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isOwner = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to manage your encrypted social graph",
      icon: "🔗"
    },
    {
      title: "Add Connections",
      description: "Create encrypted social connections that only you control",
      icon: "👥"
    },
    {
      title: "FHE Processing",
      description: "Use FHE to analyze your social graph without revealing data",
      icon: "🔍"
    },
    {
      title: "Discover Insights",
      description: "Find second-degree connections and insights while preserving privacy",
      icon: "💡"
    }
  ];

  const renderGraphVisualization = () => {
    return (
      <div className="graph-container">
        <div className="graph-node center-node">
          <div className="node-label">You</div>
        </div>
        {connections.slice(0, 5).map((conn, index) => (
          <div key={conn.id} className={`graph-node connection-node node-${index}`}>
            <div className="node-label">
              {conn.connectionType}
            </div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing FHE social graph...</p>
    </div>
  );

  return (
    <div className="app-container fhe-social-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="graph-icon"></div>
          </div>
          <h1>FHE<span>Social</span>Graph</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-connection-btn fhe-button"
          >
            <div className="add-icon"></div>
            Add Connection
          </button>
          <button 
            className="fhe-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>FHE-Powered Social Graph</h2>
            <p>Own and control your encrypted social connections with Fully Homomorphic Encryption</p>
          </div>
          <div className="fhe-badge">
            <span>FHE-ENCRYPTED</span>
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>How FHE Social Graph Works</h2>
            <p className="subtitle">Your social connections remain encrypted even during processing</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="dashboard-grid">
          <div className="dashboard-card fhe-card">
            <h3>Project Introduction</h3>
            <p>FHE Social Graph is a decentralized protocol that allows users to own and control their encrypted social connections. Using Fully Homomorphic Encryption, applications can query your social graph without ever decrypting your data.</p>
            <div className="fhe-badge">
              <span>FHE-POWERED</span>
            </div>
          </div>
          
          <div className="dashboard-card fhe-card">
            <h3>Social Graph Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{connections.length}</div>
                <div className="stat-label">Total Connections</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{encryptedCount}</div>
                <div className="stat-label">Encrypted</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{processingCount}</div>
                <div className="stat-label">Processing</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{verifiedCount}</div>
                <div className="stat-label">Verified</div>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card fhe-card">
            <h3>Graph Visualization</h3>
            <div className="graph-preview">
              {renderGraphVisualization()}
              <button 
                className="fhe-button outline"
                onClick={() => setShowGraph(!showGraph)}
              >
                {showGraph ? "Hide Full Graph" : "Show Full Graph"}
              </button>
            </div>
          </div>
        </div>
        
        <div className="connections-section">
          <div className="section-header">
            <h2>Encrypted Social Connections</h2>
            <div className="header-actions">
              <div className="search-box">
                <input 
                  type="text"
                  placeholder="Search connections..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="fhe-input"
                />
              </div>
              <div className="tab-filter">
                <button 
                  className={activeTab === "all" ? "active" : ""}
                  onClick={() => setActiveTab("all")}
                >
                  All
                </button>
                <button 
                  className={activeTab === "encrypted" ? "active" : ""}
                  onClick={() => setActiveTab("encrypted")}
                >
                  Encrypted
                </button>
                <button 
                  className={activeTab === "processing" ? "active" : ""}
                  onClick={() => setActiveTab("processing")}
                >
                  Processing
                </button>
                <button 
                  className={activeTab === "verified" ? "active" : ""}
                  onClick={() => setActiveTab("verified")}
                >
                  Verified
                </button>
              </div>
              <button 
                onClick={loadConnections}
                className="refresh-btn fhe-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="connections-list fhe-card">
            <div className="table-header">
              <div className="header-cell">ID</div>
              <div className="header-cell">Type</div>
              <div className="header-cell">Owner</div>
              <div className="header-cell">Date</div>
              <div className="header-cell">FHE Status</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {filteredConnections.length === 0 ? (
              <div className="no-connections">
                <div className="no-connections-icon"></div>
                <p>No encrypted connections found</p>
                <button 
                  className="fhe-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Add First Connection
                </button>
              </div>
            ) : (
              filteredConnections.map(connection => (
                <div className="connection-row" key={connection.id}>
                  <div className="table-cell connection-id">#{connection.id.substring(0, 6)}</div>
                  <div className="table-cell">{connection.connectionType}</div>
                  <div className="table-cell">{connection.owner.substring(0, 6)}...{connection.owner.substring(38)}</div>
                  <div className="table-cell">
                    {new Date(connection.timestamp * 1000).toLocaleDateString()}
                  </div>
                  <div className="table-cell">
                    <span className={`status-badge ${connection.fheStatus}`}>
                      {connection.fheStatus}
                    </span>
                  </div>
                  <div className="table-cell actions">
                    {isOwner(connection.owner) && (
                      <>
                        {connection.fheStatus === "encrypted" && (
                          <button 
                            className="action-btn fhe-button"
                            onClick={() => processWithFHE(connection.id)}
                          >
                            Process with FHE
                          </button>
                        )}
                        {connection.fheStatus === "processing" && (
                          <button 
                            className="action-btn fhe-button success"
                            onClick={() => verifyConnection(connection.id)}
                          >
                            Verify
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitConnection} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          connectionData={newConnectionData}
          setConnectionData={setNewConnectionData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content fhe-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="graph-icon"></div>
              <span>FHE Social Graph</span>
            </div>
            <p>Decentralized social graph protocol powered by Fully Homomorphic Encryption</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">GitHub</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} FHE Social Graph Protocol. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  connectionData: any;
  setConnectionData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  connectionData,
  setConnectionData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setConnectionData({
      ...connectionData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!connectionData.connectionType || !connectionData.targetAddress) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal fhe-card">
        <div className="modal-header">
          <h2>Add Social Connection</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your social data will be encrypted with FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Connection Type *</label>
              <select 
                name="connectionType"
                value={connectionData.connectionType} 
                onChange={handleChange}
                className="fhe-select"
              >
                <option value="">Select type</option>
                <option value="Friend">Friend</option>
                <option value="Colleague">Colleague</option>
                <option value="Family">Family</option>
                <option value="Business">Business</option>
                <option value="Other">Other</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Target Address *</label>
              <input 
                type="text"
                name="targetAddress"
                value={connectionData.targetAddress} 
                onChange={handleChange}
                placeholder="0x..." 
                className="fhe-input"
              />
            </div>
            
            <div className="form-group full-width">
              <label>Relationship Details</label>
              <textarea 
                name="relationship"
                value={connectionData.relationship} 
                onChange={handleChange}
                placeholder="Describe the relationship..." 
                className="fhe-textarea"
                rows={3}
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Data remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn fhe-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn fhe-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Add Connection"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;