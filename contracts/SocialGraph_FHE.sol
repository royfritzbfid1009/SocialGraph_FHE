// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract SocialGraph_FHE is SepoliaConfig {
    struct EncryptedConnection {
        uint256 userId;
        euint32 encryptedTargetUser;   // Encrypted connected user ID
        euint32 encryptedConnectionType; // Encrypted connection type
        uint256 timestamp;
    }
    
    struct DecryptedConnection {
        uint256 targetUserId;
        uint256 connectionType;
        bool isRevealed;
    }

    uint256 public connectionCount;
    mapping(uint256 => EncryptedConnection) public encryptedConnections;
    mapping(uint256 => DecryptedConnection) public decryptedConnections;
    
    mapping(uint256 => euint32[]) private encryptedUserConnections;
    mapping(uint256 => uint256[]) private decryptedUserConnections;
    
    mapping(uint256 => uint256) private requestToConnectionId;
    
    event ConnectionAdded(uint256 indexed userId, uint256 indexed connectionId);
    event DecryptionRequested(uint256 indexed connectionId);
    event ConnectionDecrypted(uint256 indexed connectionId);
    event SecondDegreeConnectionFound(uint256 indexed userId1, uint256 indexed userId2);
    
    modifier onlyUserOwner(uint256 userId) {
        _;
    }
    
    function addEncryptedConnection(
        uint256 userId,
        euint32 encryptedTargetUser,
        euint32 encryptedConnectionType
    ) public onlyUserOwner(userId) {
        connectionCount += 1;
        uint256 newId = connectionCount;
        
        encryptedConnections[newId] = EncryptedConnection({
            userId: userId,
            encryptedTargetUser: encryptedTargetUser,
            encryptedConnectionType: encryptedConnectionType,
            timestamp: block.timestamp
        });
        
        decryptedConnections[newId] = DecryptedConnection({
            targetUserId: 0,
            connectionType: 0,
            isRevealed: false
        });
        
        encryptedUserConnections[userId].push(FHE.asEuint32(uint32(newId)));
        
        emit ConnectionAdded(userId, newId);
    }
    
    function requestConnectionDecryption(uint256 connectionId) public onlyUserOwner(encryptedConnections[connectionId].userId) {
        EncryptedConnection storage conn = encryptedConnections[connectionId];
        require(!decryptedConnections[connectionId].isRevealed, "Already decrypted");
        
        bytes32[] memory ciphertexts = new bytes32[](2);
        ciphertexts[0] = FHE.toBytes32(conn.encryptedTargetUser);
        ciphertexts[1] = FHE.toBytes32(conn.encryptedConnectionType);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptConnection.selector);
        requestToConnectionId[reqId] = connectionId;
        
        emit DecryptionRequested(connectionId);
    }
    
    function decryptConnection(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 connectionId = requestToConnectionId[requestId];
        require(connectionId != 0, "Invalid request");
        
        EncryptedConnection storage eConn = encryptedConnections[connectionId];
        DecryptedConnection storage dConn = decryptedConnections[connectionId];
        require(!dConn.isRevealed, "Already decrypted");
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32[] memory results = abi.decode(cleartexts, (uint32[]));
        
        dConn.targetUserId = results[0];
        dConn.connectionType = results[1];
        dConn.isRevealed = true;
        
        decryptedUserConnections[eConn.userId].push(connectionId);
        
        emit ConnectionDecrypted(connectionId);
    }
    
    function findSecondDegreeConnections(
        uint256 userId1, 
        uint256 userId2
    ) public returns (ebool) {
        euint32[] memory user1Connections = encryptedUserConnections[userId1];
        euint32[] memory user2Connections = encryptedUserConnections[userId2];
        
        ebool hasCommonConnection = FHE.asEbool(false);
        
        for (uint i = 0; i < user1Connections.length; i++) {
            for (uint j = 0; j < user2Connections.length; j++) {
                ebool connectionMatch = FHE.eq(user1Connections[i], user2Connections[j]);
                hasCommonConnection = FHE.or(hasCommonConnection, connectionMatch);
            }
        }
        
        if (FHE.isInitialized(hasCommonConnection)) {
            emit SecondDegreeConnectionFound(userId1, userId2);
        }
        
        return hasCommonConnection;
    }
    
    function getDecryptedConnections(uint256 userId) public view returns (
        uint256[] memory connectionIds
    ) {
        return decryptedUserConnections[userId];
    }
    
    function getEncryptedConnections(uint256 userId) public view returns (
        euint32[] memory connectionIds
    ) {
        return encryptedUserConnections[userId];
    }
    
    function checkConnectionExists(
        uint256 userId,
        euint32 targetUser
    ) public view returns (ebool) {
        euint32[] memory connections = encryptedUserConnections[userId];
        ebool exists = FHE.asEbool(false);
        
        for (uint i = 0; i < connections.length; i++) {
            ebool match = FHE.eq(connections[i], targetUser);
            exists = FHE.or(exists, match);
        }
        
        return exists;
    }
    
    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }
    
    function calculateSocialProximity(
        uint256 userId1,
        uint256 userId2
    ) public view returns (euint32) {
        euint32[] memory connections1 = encryptedUserConnections[userId1];
        euint32[] memory connections2 = encryptedUserConnections[userId2];
        
        euint32 commonCount = FHE.asEuint32(0);
        
        for (uint i = 0; i < connections1.length; i++) {
            for (uint j = 0; j < connections2.length; j++) {
                ebool match = FHE.eq(connections1[i], connections2[j]);
                commonCount = FHE.add(commonCount, FHE.cast(match));
            }
        }
        
        return commonCount;
    }
}